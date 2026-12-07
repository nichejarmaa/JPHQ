// Progress over time, reconstructed from the review log. Every learning dimension is reported on
// its own (a word's meaning and its reading are separate skills); nothing is merged into a score.
// Also: manual rescheduling and resetting of single cards.
import { DefaultScheduler } from "ts-fsrs";
import { json, tx, type DB } from "./core/db.ts";
import { getConvo } from "./convo.ts";
import { DIMENSIONS, MATURE_STABILITY_DAYS, type Dimension, type ItemKind } from "../shared/model.ts";
import { dayStart, HttpError, type CardRow } from "./srs.ts";
import { getSettings } from "./settings.ts";
import { studyStats } from "./study.ts";
import { wordSummaries } from "./dict.ts";

const DAY = 86_400_000;
const LEARNING_MAX_MS = 12 * 3_600_000; // a scheduled interval shorter than this means the card is still in (re)learning steps

export type Maturity = "learning" | "young" | "mature" | "known";
export const MATURITIES: Maturity[] = ["mature", "young", "learning", "known"];

// Local study days (starting at the rollover hour) ending with today.
function dayGrid(now: number, days: number, rolloverHour: number) {
  const today = dayStart(now, rolloverHour);
  const starts: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    starts.push(d.getTime());
  }
  const end = new Date(today);
  end.setDate(end.getDate() + 1);
  const ends = [...starts.slice(1), end.getTime()];
  // First day whose end is after t (0 for anything before the window, days for anything after it).
  const index = (t: number) => {
    let lo = 0, hi = ends.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid] > t) hi = mid; else lo = mid + 1; }
    return lo;
  };
  return { starts, ends, index, from: starts[0] };
}

interface LogRow { card_id: number; reviewed_at: number; state_before: number | null; stability_after: number | null; due_after: number | null; rating: number }
interface CardLite { id: number; dimension: Dimension; status: CardRow["status"]; state: number; updated_at: number }

// Each card's maturity over time: a list of [from, category] steps (null = new/not counted).
// The state after a review is the next review's state_before; for the last review it is the card's
// current state, or inferred from the scheduled interval if the card was reset since.
export function cardTimelines(db: DB) {
  const cards = db.prepare(`SELECT id, dimension, status, state, updated_at FROM cards`).all() as unknown as CardLite[];
  const logs = db.prepare(
    `SELECT card_id, reviewed_at, state_before, stability_after, due_after, rating FROM review_logs WHERE mode = 'scheduled' ORDER BY card_id, reviewed_at, created_at`,
  ).all() as unknown as LogRow[];
  const resets = new Map<number, number[]>();
  for (const r of db.prepare(`SELECT at, payload FROM audit_log WHERE action = 'card.reset'`).all() as { at: number; payload: string }[]) {
    const id = json<{ cardId: number }>(r.payload).cardId;
    resets.set(id, [...(resets.get(id) ?? []), r.at]);
  }
  const byCard = new Map<number, LogRow[]>();
  for (const l of logs) {
    const list = byCard.get(l.card_id);
    if (list) list.push(l); else byCard.set(l.card_id, [l]);
  }

  const out = new Map<number, { card: CardLite; steps: [number, Maturity | null][]; graduatedAt: number | null }>();
  for (const card of cards) {
    const events: ({ t: number; log: LogRow } | { t: number; log: null })[] = [
      ...(byCard.get(card.id) ?? []).map((log) => ({ t: log.reviewed_at, log })),
      ...(resets.get(card.id) ?? []).map((t) => ({ t, log: null })),
    ].sort((a, b) => a.t - b.t);
    const steps: [number, Maturity | null][] = [];
    let graduatedAt: number | null = null;
    events.forEach((e, i) => {
      if (!e.log) { steps.push([e.t, null]); return; }
      const next = events[i + 1];
      let state: number;
      if (next?.log) state = next.log.state_before ?? 2;
      else if (!next && card.state !== 0) state = card.state;
      else state = (e.log.due_after ?? 0) - e.log.reviewed_at >= LEARNING_MAX_MS ? 2 : 1;
      const cat: Maturity | null = state === 2
        ? ((e.log.stability_after ?? 0) >= MATURE_STABILITY_DAYS ? "mature" : "young")
        : state === 1 || state === 3 ? "learning" : null;
      if (graduatedAt == null && (cat === "young" || cat === "mature")) graduatedAt = e.t;
      steps.push([e.t, cat]);
    });
    if (card.status === "known") {
      // Marked known: counted as known from when it was marked (updated_at, the best record we have).
      const kept = steps.filter(([t]) => t < card.updated_at);
      kept.push([card.updated_at, "known"]);
      steps.splice(0, steps.length, ...kept);
      graduatedAt ??= card.updated_at;
    }
    out.set(card.id, { card, steps, graduatedAt });
  }
  return out;
}

function rate(n: number, passed: number) {
  return { n, passed, rate: n ? passed / n : null };
}

export function progress(db: DB, days = 90, now = Date.now()) {
  days = Math.max(7, Math.min(365, Math.round(days)));
  const { rolloverHour } = getSettings(db);
  const grid = dayGrid(now, days, rolloverHour);
  const timelines = cardTimelines(db);

  // ----- Maturity per dimension per day (suspended cards are left out, as on the dashboard) -----
  const diff = new Map<Dimension, Record<Maturity, Int32Array>>();
  for (const { card, steps } of timelines.values()) {
    if (card.status === "suspended" || !steps.length) continue;
    let d = diff.get(card.dimension);
    if (!d) {
      d = { learning: new Int32Array(days + 1), young: new Int32Array(days + 1), mature: new Int32Array(days + 1), known: new Int32Array(days + 1) };
      diff.set(card.dimension, d);
    }
    steps.forEach(([t, cat], i) => {
      if (!cat) return;
      const a = grid.index(t);
      const b = i + 1 < steps.length ? grid.index(steps[i + 1][0]) : days;
      if (a < b) { d[cat][a]++; d[cat][b]--; }
    });
  }
  const order = Object.keys(DIMENSIONS) as Dimension[];
  const maturity = [...diff.entries()]
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([dimension, d]) => {
      const run = Object.fromEntries(MATURITIES.map((m) => [m, 0])) as Record<Maturity, number>;
      const series = grid.starts.map((day, i) => {
        for (const m of MATURITIES) run[m] += d[m][i];
        return { day, ...run };
      });
      return { dimension, kind: DIMENSIONS[dimension].kind as ItemKind, label: DIMENSIONS[dimension].label, series };
    });

  // ----- True retention per dimension: non-Again share of reviews of cards in review state -----
  const since90 = Math.min(grid.from, now - 90 * DAY);
  const reviewLogs = db.prepare(
    `SELECT c.dimension, r.reviewed_at, r.rating FROM review_logs r JOIN cards c ON c.id = r.card_id
     WHERE r.mode = 'scheduled' AND r.state_before = 2 AND r.reviewed_at >= ?`,
  ).all(since90) as { dimension: Dimension; reviewed_at: number; rating: number }[];
  const weeks = Math.ceil(days / 7);
  const weekStart = (w: number) => grid.starts[Math.max(0, days - 7 * (weeks - w))];
  const retentionBy = new Map<Dimension, { last7: [number, number]; last30: [number, number]; last90: [number, number]; weekly: [number, number][] }>();
  for (const r of reviewLogs) {
    let x = retentionBy.get(r.dimension);
    if (!x) { x = { last7: [0, 0], last30: [0, 0], last90: [0, 0], weekly: Array.from({ length: weeks }, () => [0, 0] as [number, number]) }; retentionBy.set(r.dimension, x); }
    const pass = r.rating > 1 ? 1 : 0;
    const age = now - r.reviewed_at;
    for (const [k, span] of [["last7", 7], ["last30", 30], ["last90", 90]] as const) if (age <= span * DAY) { x[k][0]++; x[k][1] += pass; }
    if (r.reviewed_at >= grid.from) {
      const w = weeks - 1 - Math.floor((days - 1 - Math.min(days - 1, grid.index(r.reviewed_at))) / 7);
      if (w >= 0) { x.weekly[w][0]++; x.weekly[w][1] += pass; }
    }
  }
  const retention = [...retentionBy.entries()]
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([dimension, x]) => ({
      dimension, kind: DIMENSIONS[dimension].kind as ItemKind, label: DIMENSIONS[dimension].label,
      last7: rate(...x.last7), last30: rate(...x.last30), last90: rate(...x.last90),
      weekly: x.weekly.map(([n, passed], w) => ({ weekStart: weekStart(w), ...rate(n, passed) })),
    }));

  // ----- Activity per day: reviews and review minutes (time spent, not learning) -----
  const activityRows = db.prepare(
    `SELECT reviewed_at, mode, duration_ms, state_before FROM review_logs WHERE reviewed_at >= ?`,
  ).all(grid.from) as { reviewed_at: number; mode: string; duration_ms: number | null; state_before: number | null }[];
  const activity = grid.starts.map((day) => ({ day, reviews: 0, practice: 0, started: 0, ms: 0 }));
  for (const r of activityRows) {
    const a = activity[grid.index(r.reviewed_at)];
    if (!a) continue;
    if (r.mode === "practice") a.practice++; else a.reviews++;
    if (r.mode === "scheduled" && r.state_before === 0) a.started++;
    a.ms += r.duration_ms ?? 0;
  }

  // ----- JLPT word coverage over time: a word counts from the day its meaning card first graduated -----
  const totals = db.prepare(`SELECT jlpt level, count(*) total FROM dict_entries WHERE jlpt IS NOT NULL GROUP BY jlpt ORDER BY jlpt DESC`).all() as { level: number; total: number }[];
  const vocabMeaning = db.prepare(
    `SELECT c.id, e.jlpt level FROM cards c JOIN items i ON i.id = c.item_id JOIN dict_entries e ON e.id = CAST(i.ref AS INTEGER)
     WHERE i.kind = 'vocab' AND c.dimension = 'vocab_meaning' AND e.jlpt IS NOT NULL`,
  ).all() as { id: number; level: number }[];
  const covDiff = new Map<number, Int32Array>(totals.map((t) => [t.level, new Int32Array(days + 1)]));
  for (const v of vocabMeaning) {
    const g = timelines.get(v.id)?.graduatedAt;
    const d = covDiff.get(v.level);
    if (g != null && d) d[grid.index(g)]++;
  }
  const coverage = totals.map((t) => {
    let run = 0;
    const d = covDiff.get(t.level)!;
    return { level: t.level, total: t.total, series: grid.starts.map((day, i) => ({ day, learned: (run += d[i]) })) };
  });

  return {
    days, from: grid.from, today: grid.starts[days - 1], matureDays: MATURE_STABILITY_DAYS,
    maturity, retention, activity: activity.map(({ ms, ...a }) => ({ ...a, minutes: Math.round(ms / 60000) })),
    study: studyStats(db, days, now), coverage, leeches: leeches(db), drills: drills(db, grid, now),
  };
}

// ----- Struggling items: most lapses / highest Again share, per dimension -----
export function leeches(db: DB, perDimension = 5) {
  const rows = db.prepare(
    `SELECT c.id, c.dimension, c.status, i.kind, i.ref, count(*) reviews, sum(r.rating = 1) agains,
            sum(r.rating = 1 AND r.state_before = 2) lapses, max(r.reviewed_at) last
     FROM review_logs r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id
     WHERE r.mode = 'scheduled' GROUP BY c.id HAVING agains >= 2`,
  ).all() as { id: number; dimension: Dimension; status: string; kind: ItemKind; ref: string; reviews: number; agains: number; lapses: number; last: number }[];
  const byDim = new Map<Dimension, typeof rows>();
  for (const r of rows.sort((a, b) => b.lapses - a.lapses || b.agains / b.reviews - a.agains / a.reviews || b.agains - a.agains)) {
    const list = byDim.get(r.dimension) ?? [];
    if (list.length < perDimension) byDim.set(r.dimension, [...list, r]);
  }
  const picked = [...byDim.values()].flat();
  const words = new Map(wordSummaries(db, picked.filter((r) => r.kind === "vocab").map((r) => Number(r.ref))).map((w) => [String(w.id), w]));
  const label = (r: (typeof rows)[number]) => {
    if (r.kind === "vocab") { const w = words.get(r.ref); return { text: w?.text ?? r.ref, reading: w?.reading ?? null, gloss: w?.gloss ?? "", href: `/word/${r.ref}` }; }
    if (r.kind === "kanji") {
      const k = db.prepare(`SELECT data FROM kanji WHERE literal = ?`).get(r.ref) as { data: string } | undefined;
      return { text: r.ref, reading: null, gloss: k ? json<{ meanings: string[] }>(k.data).meanings.slice(0, 3).join(", ") : "", href: `/kanji/${encodeURIComponent(r.ref)}` };
    }
    if (r.kind === "grammar") {
      const g = db.prepare(`SELECT data FROM grammar_points WHERE id = ?`).get(r.ref) as { data: string } | undefined;
      const d = g ? json<{ pattern: string; meaning: string }>(g.data) : null;
      return { text: d?.pattern ?? r.ref, reading: null, gloss: d?.meaning ?? "", href: `/grammar/${encodeURIComponent(r.ref)}` };
    }
    if (r.kind === "convo") {
      const q = getConvo(db, r.ref);
      return { text: q?.jp ?? r.ref, reading: null, gloss: q?.en ?? "", href: `/convo?q=${encodeURIComponent(r.ref)}` };
    }
    return { text: r.ref, reading: null, gloss: "", href: "/kana" };
  };
  const order = Object.keys(DIMENSIONS) as Dimension[];
  return [...byDim.entries()].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)).map(([dimension, list]) => ({
    dimension, kind: DIMENSIONS[dimension].kind as ItemKind, label: DIMENSIONS[dimension].label,
    items: list.map((r) => ({ cardId: r.id, status: r.status, reviews: r.reviews, agains: r.agains, lapses: r.lapses, last: r.last, ...label(r) })),
  }));
}

// ----- Drill accuracy (practice_log: generated drills, no FSRS) -----
function drills(db: DB, grid: ReturnType<typeof dayGrid>, now: number) {
  const rows = db.prepare(`SELECT drill, key, correct, at FROM practice_log WHERE at >= ? ORDER BY at`).all(grid.from) as { drill: string; key: string; correct: number; at: number }[];
  const days = grid.starts.length;
  const weeks = Math.ceil(days / 7);
  const out = new Map<string, { n: number; correct: number; weekly: [number, number][]; keys: Map<string, { n: number; correct: number; recentN: number; recentCorrect: number }> }>();
  for (const r of rows) {
    let d = out.get(r.drill);
    if (!d) { d = { n: 0, correct: 0, weekly: Array.from({ length: weeks }, () => [0, 0] as [number, number]), keys: new Map() }; out.set(r.drill, d); }
    const ok = r.correct ? 1 : 0;
    d.n++; d.correct += ok;
    const w = weeks - 1 - Math.floor((days - 1 - Math.min(days - 1, grid.index(r.at))) / 7);
    if (w >= 0) { d.weekly[w][0]++; d.weekly[w][1] += ok; }
    const k = d.keys.get(r.key) ?? { n: 0, correct: 0, recentN: 0, recentCorrect: 0 };
    k.n++; k.correct += ok;
    if (now - r.at <= 7 * DAY) { k.recentN++; k.recentCorrect += ok; }
    d.keys.set(r.key, k);
  }
  return [...out.entries()].sort((a, b) => b[1].n - a[1].n).map(([drill, d]) => ({
    drill, ...rate(d.n, d.correct),
    weekly: d.weekly.map(([n, c], w) => ({ weekStart: grid.starts[Math.max(0, days - 7 * (weeks - w))], ...rate(n, c) })),
    keys: [...d.keys.entries()].map(([key, k]) => ({ key, ...rate(k.n, k.correct), recent: rate(k.recentN, k.recentCorrect) }))
      .sort((a, b) => (a.rate ?? 1) - (b.rate ?? 1) || b.n - a.n),
  }));
}

// ---------- Manual changes to one card ----------

export const MAX_RESCHEDULE_MS = 10 * 365 * DAY;

function loadCard(db: DB, id: number) {
  const row = db.prepare(`SELECT * FROM cards WHERE id = ?`).get(id) as unknown as CardRow | undefined;
  if (!row) throw new HttpError(404, `No card ${id}`);
  return row;
}

// Moves a card's due date without touching its memory state (stability, difficulty): only
// cards.due_at and the FSRS card's dueAt change. A date in the past means "due now".
export function rescheduleCard(db: DB, id: number, dueAt: number, now = Date.now()) {
  if (!Number.isFinite(dueAt)) throw new HttpError(400, "dueAt must be a timestamp");
  return tx(db, () => {
    const row = loadCard(db, id);
    if (row.state === 0) throw new HttpError(400, "This card hasn't been studied yet, so it has no schedule to move; it will come up with your new cards.");
    if (row.status === "known") throw new HttpError(400, "This card is marked known and isn't reviewed. Resume it first.");
    if (dueAt > now + MAX_RESCHEDULE_MS) throw new HttpError(400, "That's more than 10 years away. Suspend the card instead if you don't want to see it.");
    if (dueAt < now - 2 * DAY) throw new HttpError(400, "That date is in the past. Pick today or later.");
    const at = Math.max(dueAt, now);
    const fsrs = json<Record<string, unknown>>(row.fsrs);
    fsrs.dueAt = new Date(at).toISOString();
    db.prepare(`UPDATE cards SET fsrs = ?, due_at = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(fsrs), at, now, id);
    db.prepare(`INSERT INTO audit_log (at, actor, action, payload) VALUES (?,?,?,?)`)
      .run(now, "app", "card.reschedule", JSON.stringify({ cardId: id, from: row.due_at, to: at }));
    return { id, dueAt: at, stability: fsrs.stability as number, difficulty: fsrs.difficulty as number };
  });
}

// newCard() doesn't depend on the weights, so the defaults are fine here.
const fresh = await DefaultScheduler({ version: "FSRS-6" });

// "Forget": back to a new card (introduced again like any new card). Review history is kept.
export function resetCard(db: DB, id: number, now = Date.now()) {
  return tx(db, () => {
    const row = loadCard(db, id);
    if (row.state === 0) throw new HttpError(400, "This card is already new.");
    const card = fresh.newCard({ now: new Date(now) });
    db.prepare(`UPDATE cards SET fsrs = ?, state = 0, due_at = ?, status = CASE WHEN status = 'known' THEN 'active' ELSE status END, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(card), now, now, id);
    db.prepare(`INSERT INTO audit_log (at, actor, action, payload) VALUES (?,?,?,?)`)
      .run(now, "app", "card.reset", JSON.stringify({ cardId: id, state: row.state, stability: json<{ stability: number }>(row.fsrs).stability }));
    return { id, state: 0, dueAt: now };
  });
}
