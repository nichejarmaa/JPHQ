// Study manager: time blocks, weekday templates, per-day plans and a server-side session timer.
// A flexible planner, not a quest system: no streaks, no penalties. Every function takes the db so
// the HTTP routes and (later) MCP tools share one implementation.
//
// Session timing is derived from timestamps (a block's accumulated seconds plus the running segment
// since `runningSince`), so the timer survives page reloads and device switches. A block that
// reaches its planned time is completed at exactly that time and the session waits for the learner
// to start the next one, so walking away never inflates "actual" time.
import { tx, json, type DB } from "./core/db.ts";
import { dayStart, HttpError } from "./srs.ts";
import { getSettings } from "./settings.ts";

export const SUBJECTS = ["kanji", "vocabulary", "grammar", "listening", "reading", "immersion", "jlpt", "review", "custom"] as const;
export type Subject = (typeof SUBJECTS)[number];
export type PlanOrigin = "app" | "mcp";

export interface Block {
  id: string;
  subject: Subject;
  minutes: number;
  label?: string;   // name of a custom block (e.g. "Shadowing")
  note?: string;
}

export interface Template {
  id: number;
  name: string;
  weekdays: number[];   // 0 = Sunday … 6 = Saturday; a weekday belongs to at most one template
  blocks: Block[];
  updatedAt: number;
}

export interface Plan {
  day: string;
  blocks: Block[];
  source: "plan" | "template" | "empty";   // the day's own plan, its weekday template, or nothing
  origin?: PlanOrigin;
  template?: { id: number; name: string };
  totalMinutes: number;
}

export const EXAMPLE_BLOCKS: Omit<Block, "id">[] = [
  { subject: "kanji", minutes: 25 },
  { subject: "vocabulary", minutes: 20 },
  { subject: "grammar", minutes: 30 },
  { subject: "listening", minutes: 20 },
  { subject: "immersion", minutes: 60 },
];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");
export const localDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** The learner's "today" (respects the review rollover hour, so 1 a.m. still counts as yesterday). */
export const today = (db: DB, now = Date.now()) => localDay(dayStart(now, getSettings(db).rolloverHour));
export const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function checkDay(day: string) {
  if (!DAY_RE.test(day) || Number.isNaN(new Date(`${day}T12:00:00Z`).getTime())) throw new HttpError(400, `Invalid day ${day} (use YYYY-MM-DD)`);
  return day;
}

// Fills in ids, clamps minutes and drops labels that only make sense on custom blocks.
export function normalizeBlocks(blocks: (Omit<Block, "id"> & { id?: string })[]): Block[] {
  return blocks.map((b) => {
    if (!SUBJECTS.includes(b.subject)) throw new HttpError(400, `Unknown subject ${b.subject}`);
    const out: Block = { id: b.id || crypto.randomUUID(), subject: b.subject, minutes: Math.max(1, Math.min(600, Math.round(b.minutes))) };
    if (b.subject === "custom") out.label = b.label?.trim() || "Custom";
    if (b.note?.trim()) out.note = b.note.trim();
    return out;
  });
}
const total = (blocks: { minutes: number }[]) => blocks.reduce((s, b) => s + b.minutes, 0);

// ---------- Templates ----------

interface TemplateRow { id: number; name: string; weekdays: string; blocks: string; updated_at: number }
const toTemplate = (r: TemplateRow): Template => ({ id: r.id, name: r.name, weekdays: json(r.weekdays), blocks: json(r.blocks), updatedAt: r.updated_at });

export function listTemplates(db: DB): Template[] {
  return (db.prepare(`SELECT * FROM study_templates ORDER BY id`).all() as unknown as TemplateRow[]).map(toTemplate);
}

export function getTemplate(db: DB, id: number) {
  const r = db.prepare(`SELECT * FROM study_templates WHERE id = ?`).get(id) as unknown as TemplateRow | undefined;
  return r ? toTemplate(r) : null;
}

/** Creates (no id) or updates a template. Its weekdays are taken away from any other template. */
export function saveTemplate(db: DB, t: { id?: number; name: string; weekdays: number[]; blocks: (Omit<Block, "id"> & { id?: string })[] }, now = Date.now()): Template {
  const weekdays = [...new Set(t.weekdays)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  const blocks = normalizeBlocks(t.blocks);
  const name = t.name.trim() || "Untitled";
  return tx(db, () => {
    let id = t.id;
    if (id != null) {
      const r = db.prepare(`UPDATE study_templates SET name = ?, weekdays = ?, blocks = ?, updated_at = ? WHERE id = ?`)
        .run(name, JSON.stringify(weekdays), JSON.stringify(blocks), now, id);
      if (!r.changes) throw new HttpError(404, `No template ${id}`);
    } else {
      id = Number(db.prepare(`INSERT INTO study_templates (name, weekdays, blocks, updated_at) VALUES (?,?,?,?)`)
        .run(name, JSON.stringify(weekdays), JSON.stringify(blocks), now).lastInsertRowid);
    }
    for (const other of listTemplates(db)) {
      if (other.id === id || !other.weekdays.some((d) => weekdays.includes(d))) continue;
      db.prepare(`UPDATE study_templates SET weekdays = ? WHERE id = ?`)
        .run(JSON.stringify(other.weekdays.filter((d) => !weekdays.includes(d))), other.id);
    }
    return getTemplate(db, id)!;
  });
}

export function deleteTemplate(db: DB, id: number) {
  if (!db.prepare(`DELETE FROM study_templates WHERE id = ?`).run(id).changes) throw new HttpError(404, `No template ${id}`);
}

/** First run only: an editable example template for every day. Never re-created after the learner deletes it. */
export function ensureExampleTemplate(db: DB) {
  const KEY = "study.exampleTemplateCreated";
  if (db.prepare(`SELECT 1 FROM settings WHERE key = ?`).get(KEY)) return;
  tx(db, () => {
    if (!listTemplates(db).length) saveTemplate(db, { name: "Default", weekdays: [0, 1, 2, 3, 4, 5, 6], blocks: EXAMPLE_BLOCKS });
    db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'true')`).run(KEY);
  });
}

// ---------- Plans ----------

/** The day's own plan if set, else the template for its weekday, else an empty plan. */
export function getPlan(db: DB, day: string): Plan {
  checkDay(day);
  const own = db.prepare(`SELECT blocks, origin FROM study_plans WHERE day = ?`).get(day) as { blocks: string; origin: PlanOrigin } | undefined;
  if (own) {
    const blocks = json<Block[]>(own.blocks);
    return { day, blocks, source: "plan", origin: own.origin, totalMinutes: total(blocks) };
  }
  const wd = weekday(day);
  const t = listTemplates(db).find((x) => x.weekdays.includes(wd));
  if (t) {
    // Fresh ids per day so a day plan derived from the template never shares ids across days.
    const blocks = t.blocks.map((b, i) => ({ ...b, id: `${day}-${i}-${b.id}` }));
    return { day, blocks, source: "template", template: { id: t.id, name: t.name }, totalMinutes: total(blocks) };
  }
  return { day, blocks: [], source: "empty", totalMinutes: 0 };
}

export function setPlan(db: DB, day: string, blocks: (Omit<Block, "id"> & { id?: string })[], origin: PlanOrigin = "app", now = Date.now()): Plan {
  checkDay(day);
  db.prepare(`INSERT INTO study_plans (day, blocks, origin, updated_at) VALUES (?,?,?,?)
              ON CONFLICT(day) DO UPDATE SET blocks = excluded.blocks, origin = excluded.origin, updated_at = excluded.updated_at`)
    .run(day, JSON.stringify(normalizeBlocks(blocks)), origin, now);
  return getPlan(db, day);
}

/** Drops the day's own plan so it follows its weekday template again. */
export function clearPlan(db: DB, day: string): Plan {
  checkDay(day);
  db.prepare(`DELETE FROM study_plans WHERE day = ?`).run(day);
  return getPlan(db, day);
}

// Splits `units` across weights by the largest-remainder method, so the parts sum exactly.
function apportion(weights: number[], units: number): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!sum) return weights.map(() => 0);
  const raw = weights.map((w) => (w / sum) * units);
  const out = raw.map(Math.floor);
  let left = units - out.reduce((s, x) => s + x, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (left <= 0) break; out[i]++; left--; }
  return out;
}

/**
 * Resizes a day to `totalMinutes`. Shrinking trims non-prioritized blocks proportionally first and
 * keeps prioritized ones whole; if the priorities alone exceed the target they are scaled down and the
 * rest dropped. Growing adds the time to prioritized blocks (or all blocks when none are named).
 * Minutes are rounded to 5 when the target is a multiple of 5; the result always sums exactly.
 * Saves the result as the day's own plan.
 */
export function scalePlan(db: DB, day: string, totalMinutes: number, prioritize: Subject[] = [], origin: PlanOrigin = "app") {
  const plan = getPlan(db, day);
  const target = Math.max(0, Math.round(totalMinutes));
  const blocks = plan.blocks;
  const isP = (b: Block) => prioritize.includes(b.subject);
  const cur = total(blocks);
  const sumP = total(blocks.filter(isP));
  let weights: number[];
  if (target >= cur) {
    const growers = blocks.some(isP) ? isP : () => true;
    const growTotal = total(blocks.filter(growers));
    weights = blocks.map((b) => b.minutes + (growers(b) && growTotal ? ((target - cur) * b.minutes) / growTotal : 0));
  } else if (target >= sumP) {
    const others = cur - sumP;
    weights = blocks.map((b) => (isP(b) ? b.minutes : others ? ((target - sumP) * b.minutes) / others : 0));
  } else {
    weights = blocks.map((b) => (isP(b) && sumP ? (target * b.minutes) / sumP : 0));
  }
  const step = target % 5 === 0 ? 5 : 1;
  const units = apportion(weights, target / step);
  const scaled = blocks.map((b, i) => ({ ...b, minutes: units[i] * step })).filter((b) => b.minutes > 0);
  const missing = prioritize.filter((s) => !blocks.some((b) => b.subject === s));
  return { ...setPlan(db, day, scaled, origin), missing };
}

// ---------- Sessions ----------

export interface SessionBlock {
  id: string;
  subject: Subject;
  label?: string;
  note?: string;
  plannedSeconds: number;
  actualSeconds: number;          // accumulated, excluding the running segment
  runningSince: number | null;    // epoch ms when the current segment started; null when not running
  status: "pending" | "done" | "skipped";
}

export interface SessionView {
  id: number;
  day: string;
  startedAt: number;
  endedAt: number | null;
  status: "running" | "paused" | "ended";
  current: number | null;          // index of the block being worked on (first pending block)
  blocks: (SessionBlock & { elapsedSeconds: number })[];
  now: number;                     // server clock, for the client's countdown
}

interface SessionRow { id: number; day: string; started_at: number; ended_at: number | null; blocks: string }

const elapsed = (b: SessionBlock, now: number) => b.actualSeconds + (b.runningSince ? Math.max(0, now - b.runningSince) / 1000 : 0);
const currentIndex = (blocks: SessionBlock[]) => { const i = blocks.findIndex((b) => b.status === "pending"); return i < 0 ? null : i; };

function stopSegment(b: SessionBlock, at: number) {
  if (b.runningSince == null) return;
  b.actualSeconds = Math.round(elapsed(b, at));
  b.runningSince = null;
}

// Completes a running block whose planned time has passed, at exactly that moment; ends the session after the last block.
function settle(row: SessionRow, blocks: SessionBlock[], now: number) {
  if (row.ended_at != null) return false;
  let changed = false;
  for (const b of blocks) {
    if (b.status !== "pending" || b.runningSince == null) continue;
    if (elapsed(b, now) >= b.plannedSeconds) {
      const finishedAt = b.runningSince + Math.max(0, b.plannedSeconds - b.actualSeconds) * 1000;
      b.actualSeconds = Math.max(b.actualSeconds, b.plannedSeconds);
      b.runningSince = null;
      b.status = "done";
      changed = true;
      if (currentIndex(blocks) == null) row.ended_at = Math.round(finishedAt);
    }
  }
  return changed;
}

function view(row: SessionRow, blocks: SessionBlock[], now: number): SessionView {
  return {
    id: row.id, day: row.day, startedAt: row.started_at, endedAt: row.ended_at, now,
    status: row.ended_at != null ? "ended" : blocks.some((b) => b.runningSince != null) ? "running" : "paused",
    current: row.ended_at != null ? null : currentIndex(blocks),
    blocks: blocks.map((b) => ({ ...b, elapsedSeconds: Math.round(elapsed(b, now)) })),
  };
}

function activeRow(db: DB) {
  return db.prepare(`SELECT * FROM study_sessions WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1`).get() as unknown as SessionRow | undefined;
}

function save(db: DB, row: SessionRow, blocks: SessionBlock[]) {
  db.prepare(`UPDATE study_sessions SET blocks = ?, ended_at = ? WHERE id = ?`).run(JSON.stringify(blocks), row.ended_at, row.id);
}

/** The unfinished session, if any (completing a block whose time ran out; null once its last block is done). */
export function currentSession(db: DB, now = Date.now()): SessionView | null {
  return tx(db, () => {
    const row = activeRow(db);
    if (!row) return null;
    const blocks = json<SessionBlock[]>(row.blocks);
    if (settle(row, blocks, now)) save(db, row, blocks);
    return row.ended_at == null ? view(row, blocks, now) : null;
  });
}

export function getSession(db: DB, id: number, now = Date.now()) {
  const row = db.prepare(`SELECT * FROM study_sessions WHERE id = ?`).get(id) as unknown as SessionRow | undefined;
  return row ? view(row, json(row.blocks), now) : null;
}

/** Starts a session from the day's plan; the first block starts running immediately. */
export function startSession(db: DB, day: string, now = Date.now()): SessionView {
  return tx(db, () => {
    if (currentSession(db, now)) throw new HttpError(409, "A session is already in progress");
    const plan = getPlan(db, day);
    if (!plan.blocks.length) throw new HttpError(400, "This day's plan has no blocks");
    const blocks: SessionBlock[] = plan.blocks.map((b, i) => ({
      id: b.id, subject: b.subject, ...(b.label ? { label: b.label } : {}), ...(b.note ? { note: b.note } : {}),
      plannedSeconds: b.minutes * 60, actualSeconds: 0, runningSince: i === 0 ? now : null, status: "pending",
    }));
    const id = Number(db.prepare(`INSERT INTO study_sessions (day, started_at, blocks) VALUES (?,?,?)`).run(day, now, JSON.stringify(blocks)).lastInsertRowid);
    return getSession(db, id, now)!;
  });
}

// Runs one change against the active session (settled first), saves it and returns the new view.
function mutate(db: DB, now: number, fn: (blocks: SessionBlock[], row: SessionRow) => void): SessionView {
  return tx(db, () => {
    const row = activeRow(db);
    if (!row) throw new HttpError(404, "No session in progress");
    const blocks = json<SessionBlock[]>(row.blocks);
    settle(row, blocks, now);
    if (row.ended_at == null) fn(blocks, row);
    save(db, row, blocks);
    return view(row, blocks, now);
  });
}

const currentBlock = (blocks: SessionBlock[]) => { const i = currentIndex(blocks); return i == null ? null : blocks[i]; };

export const pauseSession = (db: DB, now = Date.now()) => mutate(db, now, (blocks) => blocks.forEach((b) => stopSegment(b, now)));

export const resumeSession = (db: DB, now = Date.now()) => mutate(db, now, (blocks) => {
  const b = currentBlock(blocks);
  if (b && b.runningSince == null) b.runningSince = now;
});

// Leaves the current block (skipped, or done early); the next one starts if the session was running.
function leaveBlock(status: "done" | "skipped") {
  return (db: DB, now = Date.now()) => mutate(db, now, (blocks, row) => {
    const b = currentBlock(blocks);
    if (!b) return;
    const wasRunning = b.runningSince != null;
    stopSegment(b, now);
    b.status = status;
    const next = currentBlock(blocks);
    if (!next) row.ended_at = now;
    else if (wasRunning) next.runningSince = now;
  });
}
export const skipBlock = leaveBlock("skipped");
export const finishBlock = leaveBlock("done");

/** Lengthens or shortens a pending block (the current one by default) by whole minutes. */
export function adjustBlock(db: DB, deltaMinutes: number, blockId?: string, now = Date.now()) {
  return mutate(db, now, (blocks) => {
    const b = blockId ? blocks.find((x) => x.id === blockId && x.status === "pending") : currentBlock(blocks);
    if (!b) throw new HttpError(404, "No such pending block");
    b.plannedSeconds = Math.max(60, b.plannedSeconds + Math.round(deltaMinutes) * 60);
  });
}

/**
 * Replaces the upcoming part of the session (the current block and everything after it): reorder,
 * add, remove or resize. Finished blocks stay as they were. A removed block that already has time on
 * it is kept as skipped so its minutes still count. If the session was running, the new first block runs.
 */
export function editSessionBlocks(db: DB, upcoming: (Omit<Block, "id"> & { id?: string })[], now = Date.now()) {
  const wanted = normalizeBlocks(upcoming);
  return mutate(db, now, (blocks) => {
    const wasRunning = blocks.some((b) => b.runningSince != null);
    blocks.forEach((b) => stopSegment(b, now));
    const finished = blocks.filter((b) => b.status !== "pending");
    const pending = new Map(blocks.filter((b) => b.status === "pending").map((b) => [b.id, b]));
    const keep = new Set(wanted.map((w) => w.id));
    for (const b of pending.values()) if (!keep.has(b.id) && b.actualSeconds > 0) finished.push({ ...b, status: "skipped" });
    const next: SessionBlock[] = wanted.map((w) => {
      const old = pending.get(w.id);
      return {
        id: w.id, subject: w.subject, ...(w.label ? { label: w.label } : {}), ...(w.note ? { note: w.note } : {}),
        plannedSeconds: w.minutes * 60, actualSeconds: old?.actualSeconds ?? 0, runningSince: null, status: "pending",
      };
    });
    blocks.splice(0, blocks.length, ...finished, ...next);
    if (wasRunning && next.length) next[0].runningSince = now;
  });
}

export const endSession = (db: DB, now = Date.now()) => mutate(db, now, (blocks, row) => {
  blocks.forEach((b) => stopSegment(b, now));
  row.ended_at = now;
});

// ---------- Stats ----------

type Pair = { planned: number; actual: number };
const addTo = (m: Record<string, Pair>, k: string, planned: number, actual: number) => {
  const p = (m[k] ??= { planned: 0, actual: 0 });
  p.planned += planned;
  p.actual += actual;
};
const roundPairs = (m: Record<string, Pair>) =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { planned: Math.round(v.planned), actual: Math.round(v.actual) }]));

/**
 * Planned vs actual minutes per subject for each of the last `days` days (oldest first), plus totals
 * for the last 7 days. A day with a session uses what the session planned; other past days count only
 * a plan made for that day (not their template), so days you simply didn't use the planner show nothing.
 */
export function studyStats(db: DB, days = 14, now = Date.now()) {
  const end = today(db, now);
  const first = addDays(end, -(days - 1));
  const sessions = db.prepare(`SELECT * FROM study_sessions WHERE day >= ? AND day <= ? ORDER BY id`).all(first, end) as unknown as SessionRow[];
  const byDay = new Map<string, SessionRow[]>();
  for (const s of sessions) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s]);
  const week: Record<string, Pair> = {};
  const list = Array.from({ length: days }, (_, i) => {
    const day = addDays(first, i);
    const subjects: Record<string, Pair> = {};
    const ss = byDay.get(day);
    if (ss) {
      for (const s of ss) {
        for (const b of json<SessionBlock[]>(s.blocks)) {
          const actual = (s.ended_at == null ? elapsed(b, now) : b.actualSeconds) / 60;
          addTo(subjects, b.subject, b.plannedSeconds / 60, actual);
        }
      }
    } else {
      // A template is an intention for days to come: untouched past days don't count as "planned".
      const plan = getPlan(db, day);
      if (plan.source === "plan" || day >= end) for (const b of plan.blocks) addTo(subjects, b.subject, b.minutes, 0);
    }
    if (i >= days - 7) for (const [k, v] of Object.entries(subjects)) addTo(week, k, v.planned, v.actual);
    const t = Object.values(subjects).reduce((a, v) => ({ planned: a.planned + v.planned, actual: a.actual + v.actual }), { planned: 0, actual: 0 });
    return { day, planned: Math.round(t.planned), actual: Math.round(t.actual), sessions: ss?.length ?? 0, subjects: roundPairs(subjects) };
  });
  return { today: end, days: list, week: roundPairs(week) };
}
