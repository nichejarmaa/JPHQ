// Kansai-ben: its own track, kept apart from everything else you study.
//
// Nothing here is an item, a card or a review of the normal course. The only record is practice_log
// (which already syncs between devices), under drills that start with "kansai"; the normal progress
// views leave those out. The schedule is worked out from that log: each phrase's answers are played
// through FSRS in order, so every device that has the same log has the same schedule.
//
// Rows with drill "kansai": key = "u:<card>" (understand it) or "s:<card>" (say it); answer = the
// rating "1".."4", or "known", "forget" or "undo" (takes back that key's previous row).
import { DefaultScheduler, type Grade } from "ts-fsrs";
import type { DB } from "../core/db.ts";
import { getSettings } from "../settings.ts";
import { dayStart, HttpError, SCHEDULER_OPTIONS } from "../srs.ts";
import { KANSAI_TALKS, KANSAI_UNITS, type KansaiCard } from "../../shared/kansai.ts";
import { MATURE_STABILITY_DAYS, type Mastery } from "../../shared/model.ts";

export const SRS = "kansai", CONVERT = "kansai-convert", TALK = "kansai-talk";
export type Skill = "u" | "s";
const DAY = 86_400_000;

// FSRS defaults without the random spread, so replaying the log always gives the same dates. The
// learner's fitted weights come from normal reviews and aren't used here.
const scheduler = await DefaultScheduler({ ...SCHEDULER_OPTIONS, enableFuzz: false });
type Card = ReturnType<typeof scheduler.newCard>;

const CARDS = new Map<string, KansaiCard & { unit: string }>();
for (const u of KANSAI_UNITS) for (const c of u.cards) CARDS.set(c.id, { ...c, unit: u.id });
export const kansaiCard = (id: string) => CARDS.get(id);
/** Every key there is, in teaching order. */
const KEYS = (skill: Skill) => [...CARDS.values()].filter((c) => skill === "u" || c.use === "say").map((c) => `${skill}:${c.id}`);

interface Row { id: number; key: string; answer: string | null; at: number }
interface State { rows: Row[]; card: Card | null; known: boolean; first: number | null }
interface Cache { lastId: number; count: number; states: Map<string, State> }
const caches = new WeakMap<DB, Cache>();

function replay(rows: Row[]): State {
  const events: Row[] = [];
  for (const r of rows) if (r.answer === "undo") events.pop(); else events.push(r);
  let card: Card | null = null, known = false, first: number | null = null;
  for (const e of events) {
    if (e.answer === "known") { known = true; first ??= e.at; continue; }
    if (e.answer === "forget") { card = null; known = false; first = null; continue; }
    const grade = Number(e.answer);
    if (!(grade >= 1 && grade <= 4)) continue;
    known = false;
    first ??= e.at;
    const before: Card = card ?? scheduler.newCard({ now: new Date(e.at) });
    card = scheduler.review({ card: before, grade: grade as Grade, now: new Date(Math.max(e.at, before.lastReviewAt?.getTime() ?? 0)) }).card;
  }
  return { rows, card, known, first };
}

// Only the phrases with new log rows are worked out again.
function states(db: DB): Map<string, State> {
  const now = db.prepare(`SELECT coalesce(max(id), 0) lastId, count(*) count FROM practice_log WHERE drill = ?`).get(SRS) as { lastId: number; count: number };
  let c = caches.get(db);
  if (c && c.lastId === now.lastId && c.count === now.count) return c.states;
  if (!c || now.lastId < c.lastId) c = { lastId: 0, count: 0, states: new Map() };
  const fresh = db.prepare(`SELECT id, key, answer, at FROM practice_log WHERE drill = ? AND id > ?`).all(SRS, c.lastId) as unknown as Row[];
  if (c.count + fresh.length !== now.count) { // rows went away: start over
    caches.delete(db);
    c = { lastId: 0, count: 0, states: new Map() };
    fresh.splice(0, fresh.length, ...db.prepare(`SELECT id, key, answer, at FROM practice_log WHERE drill = ?`).all(SRS) as unknown as Row[]);
  }
  const byKey = new Map<string, Row[]>();
  for (const r of fresh) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
  for (const [key, rows] of byKey) {
    const all = [...(c.states.get(key)?.rows ?? []), ...rows].sort((a, b) => a.at - b.at || a.id - b.id);
    c.states.set(key, replay(all));
  }
  caches.set(db, { ...now, states: c.states });
  return c.states;
}

function mastery(s: State | undefined): Mastery {
  if (!s || (!s.card && !s.known)) return "none";
  if (s.known) return "known";
  if (s.card!.state === 1 || s.card!.state === 3) return "learning";
  return s.card!.stability >= MATURE_STABILITY_DAYS ? "mature" : "young";
}
const settled = (s: State | undefined) => !!s && (s.known || s.card?.state === 2);

// ---- Its own setting: new phrases a day ----

export const NEW_CHOICES = [0, 3, 5, 8, 12, 20];
const NEW_KEY = "kansai.newPerDay";
export function newPerDay(db: DB): number {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(NEW_KEY) as { value: string } | undefined;
  const n = row ? Number(row.value) : 5;
  return NEW_CHOICES.includes(n) ? n : 5;
}
export function setNewPerDay(db: DB, n: number) {
  if (!NEW_CHOICES.includes(n)) throw new HttpError(400, `Choose one of ${NEW_CHOICES.join(", ")}`);
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(NEW_KEY, JSON.stringify(n));
}

// ---- What to study now ----

export interface KansaiPrompt { key: string; skill: Skill; isNew: boolean; card: KansaiCard; unit: { id: string; title: string } }

/** Due phrases first, then new ones: each phrase is met as "understand it", and once that has
 *  settled it also comes up as "say it". Each skill has its own daily allowance of new phrases.
 *  unit: only that unit. more: another helping of new phrases today. */
export function session(db: DB, o: { unit?: string; more?: boolean; now?: number } = {}) {
  const now = o.now ?? Date.now();
  if (o.unit && !KANSAI_UNITS.some((u) => u.id === o.unit)) throw new HttpError(404, "No such unit");
  const st = states(db);
  const today = dayStart(now, getSettings(db).rolloverHour), tomorrow = today + DAY;
  const inUnit = (key: string) => !o.unit || CARDS.get(key.slice(2))?.unit === o.unit;
  const due: { key: string; at: number; learning: boolean }[] = [];
  for (const [key, s] of st) {
    if (!s.card || s.known || !CARDS.has(key.slice(2)) || !inUnit(key)) continue;
    const at = s.card.dueAt.getTime(), learning = s.card.state !== 2;
    if (at < (learning ? now + 20 * 60_000 : tomorrow)) due.push({ key, at, learning });
  }
  due.sort((a, b) => Number(b.learning) - Number(a.learning) || a.at - b.at);

  const limit = newPerDay(db);
  const fresh: string[] = [];
  let waiting = 0;
  for (const skill of ["u", "s"] as const) {
    const startedToday = [...st].filter(([k, s]) => k.startsWith(`${skill}:`) && s.first !== null && s.first >= today && !s.known).length;
    const open = KEYS(skill).filter((k) => inUnit(k) && mastery(st.get(k)) === "none" && (skill === "u" || settled(st.get(`u:${k.slice(2)}`))));
    const room = o.more ? Math.max(limit, 5) : Math.max(0, limit - startedToday);
    fresh.push(...open.slice(0, room));
    waiting += Math.max(0, open.length - room);
  }
  const prompt = (key: string, isNew: boolean): KansaiPrompt => {
    const { unit, ...card } = CARDS.get(key.slice(2))!;
    return { key, skill: key[0] as Skill, isNew, card, unit: { id: unit, title: KANSAI_UNITS.find((u) => u.id === unit)!.title } };
  };
  return { due: due.length, fresh: fresh.length, waiting, queue: [...due.map((d) => prompt(d.key, false)), ...fresh.map((k) => prompt(k, true))] };
}

export function dueCount(db: DB, now = Date.now()) {
  const s = session(db, { now });
  return { due: s.due, fresh: s.fresh };
}

export type Action = "known" | "forget" | "undo";
export function answer(db: DB, b: { key: string; rating?: 1 | 2 | 3 | 4; action?: Action; ms?: number; now?: number }) {
  const skill = b.key[0], card = CARDS.get(b.key.slice(2));
  if (!card || b.key[1] !== ":" || (skill !== "u" && skill !== "s") || (skill === "s" && card.use !== "say")) throw new HttpError(404, "No such phrase");
  if (!b.rating === !b.action) throw new HttpError(400, "Send a rating or an action");
  const last = states(db).get(b.key)?.rows.at(-1);
  if (b.action === "undo" && !last) throw new HttpError(400, "Nothing to undo");
  // Strictly after the row before it, so the order survives syncing.
  const now = Math.max(b.now ?? Date.now(), (last?.at ?? 0) + 1);
  db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES (?,?,?,?,NULL,?,?)`)
    .run(SRS, b.key, b.action ? 1 : b.rating! > 1 ? 1 : 0, b.action ?? String(b.rating), b.ms == null ? null : Math.min(Math.round(b.ms), 600_000), now);
  const s = states(db).get(b.key);
  return { key: b.key, mastery: mastery(s), dueAt: s?.card && !s.known ? s.card.dueAt.getTime() : null };
}

export function finishTalk(db: DB, id: string, now = Date.now()) {
  if (!KANSAI_TALKS.some((t) => t.id === id)) throw new HttpError(404, "No such conversation");
  db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES (?,?,1,NULL,NULL,NULL,?)`).run(TALK, id, now);
}

// ---- Progress, for the Kansai-ben pages only ----

export interface SkillCounts { total: number; started: number; learned: number }
export function overview(db: DB, now = Date.now()) {
  const st = states(db);
  const count = (keys: string[]): SkillCounts => ({
    total: keys.length,
    started: keys.filter((k) => mastery(st.get(k)) !== "none").length,
    learned: keys.filter((k) => settled(st.get(k))).length,
  });
  const today = dayStart(now, getSettings(db).rolloverHour);
  const s = session(db, { now });
  const conv = db.prepare(`SELECT count(*) n, coalesce(sum(correct), 0) correct FROM practice_log WHERE drill = ? AND at >= ?`).get(CONVERT, now - 30 * DAY) as { n: number; correct: number };
  const days = (db.prepare(`SELECT at FROM practice_log WHERE drill LIKE 'kansai%' AND at >= ?`).all(today - 29 * DAY) as { at: number }[])
    .map((r) => dayStart(r.at, getSettings(db).rolloverHour));
  const done = db.prepare(`SELECT key, count(*) n, max(at) last FROM practice_log WHERE drill = ? GROUP BY key`).all(TALK) as { key: string; n: number; last: number }[];
  return {
    due: s.due, fresh: s.fresh, waiting: s.waiting, newPerDay: newPerDay(db), newChoices: NEW_CHOICES,
    understand: count(KEYS("u")), say: count(KEYS("s")),
    daysStudied: new Set(days).size,
    convert: conv,
    units: KANSAI_UNITS.map((u) => ({
      id: u.id, title: u.title, jp: u.jp,
      understand: count(u.cards.map((c) => `u:${c.id}`)),
      say: count(u.cards.filter((c) => c.use === "say").map((c) => `s:${c.id}`)),
    })),
    talks: KANSAI_TALKS.map((t) => ({ id: t.id, title: t.title, scene: t.scene, lines: t.lines.length, done: done.find((d) => d.key === t.id)?.n ?? 0 })),
  };
}

export function unitDetail(db: DB, id: string) {
  const i = KANSAI_UNITS.findIndex((u) => u.id === id);
  if (i < 0) throw new HttpError(404, "No such unit");
  const st = states(db);
  const u = KANSAI_UNITS[i];
  const link = (x?: { id: string; title: string }) => (x ? { id: x.id, title: x.title } : null);
  return {
    ...u, n: i + 1, prev: link(KANSAI_UNITS[i - 1]), next: link(KANSAI_UNITS[i + 1]),
    cards: u.cards.map((c) => ({ ...c, understand: mastery(st.get(`u:${c.id}`)), say: c.use === "say" ? mastery(st.get(`s:${c.id}`)) : null })),
  };
}
