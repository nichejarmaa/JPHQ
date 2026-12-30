// Spaced repetition: items, cards (one per learning dimension), reviews and the daily queue.
import { DefaultScheduler, type Grade } from "ts-fsrs";
import { tx, json, type DB } from "./core/db.ts";
import {
  AFTER_MEANING, DEFAULT_RETENTION, DIMENSIONS, MEANING_DIMENSIONS, MATURE_STABILITY_DAYS, dimensionsFor,
  type Dimension, type ItemKind, type Mastery, type ReviewSubmission, type Section,
} from "../shared/model.ts";
import { NO_LISTENING, SOUNDS_LIKE } from "../shared/kana.ts";
import { askedSql } from "./kanaAsked.ts";
import { getSettings } from "./settings.ts";

// FSRS-6 keeps short learning steps for new and lapsed cards (FSRS-7 in ts-fsrs v6 ignores them).
export const SCHEDULER_OPTIONS = {
  version: "FSRS-6",
  enableShortTerm: true,
  learningSteps: ["1m", "10m"],
  relearningSteps: ["10m"],
  enableFuzz: true,
  desiredRetention: 0.9,
  maximumInterval: 36500,
} as const;
const defaultScheduler = await DefaultScheduler(SCHEDULER_OPTIONS);
// The scheduler in use: FSRS-6 defaults, or the learner's own fitted weights (newest active
// fsrs_params row), aiming at the learner's target retention. Building one is async in ts-fsrs, so
// it is cached and swapped by refreshScheduler(); cards keep their memory state, only later
// reviews use the new weights or retention.
let scheduler = defaultScheduler;
let schedulerKey = `${DEFAULT_RETENTION}|default`; // what the cached scheduler was built from
let refreshing: Promise<void> | null = null;
type FsrsCard = ReturnType<typeof scheduler.newCard>;

function activeKey(db: DB) {
  const row = db.prepare(`SELECT weights FROM fsrs_params WHERE active = 1 ORDER BY id DESC LIMIT 1`).get() as { weights: string } | undefined;
  return `${getSettings(db).desiredRetention}|${row?.weights ?? "default"}`;
}

// Makes the cached scheduler match the database's active weights and target retention. Called at
// server start, after an optimisation or reset and after the retention changes; invalid stored
// weights fall back to the defaults.
export async function refreshScheduler(db: DB) {
  const key = activeKey(db);
  if (key === schedulerKey) return;
  const cut = key.indexOf("|");
  const desiredRetention = Number(key.slice(0, cut)), weights = key.slice(cut + 1);
  let next = await DefaultScheduler({ ...SCHEDULER_OPTIONS, desiredRetention });
  if (weights !== "default") {
    try {
      next = await DefaultScheduler({ ...SCHEDULER_OPTIONS, desiredRetention, weights: json<number[]>(weights) });
    } catch (e) {
      console.error(`Ignoring invalid FSRS weights: ${(e as Error).message}`);
    }
  }
  if (activeKey(db) !== key) return; // changed again meanwhile; that refresh wins
  scheduler = next;
  schedulerKey = key;
}

// Weights the scheduler is using right now (for display and tests).
export function schedulerWeights(): number[] {
  return [...scheduler.config.weights];
}
export function schedulerRetention(): number {
  return Number(schedulerKey.slice(0, schedulerKey.indexOf("|")));
}

// Cheap check on the hot paths: if another process (or a reset) changed the active weights,
// start rebuilding in the background so the following reviews use them.
function checkScheduler(db: DB) {
  if (refreshing || activeKey(db) === schedulerKey) return;
  refreshing = refreshScheduler(db).catch((e) => console.error(e)).finally(() => { refreshing = null; });
}

function hydrate(text: string): FsrsCard {
  const c = json<FsrsCard & { dueAt: string; lastReviewAt: string | null }>(text);
  return { ...c, dueAt: new Date(c.dueAt), lastReviewAt: c.lastReviewAt ? new Date(c.lastReviewAt) : null };
}

export interface CardRow {
  id: number;
  item_id: number;
  dimension: Dimension;
  status: "active" | "suspended" | "known";
  state: number;
  due_at: number;
  fsrs: string;
  buried_until: number | null;
}

export function mastery(card: Pick<CardRow, "status" | "state" | "fsrs"> | undefined): Mastery {
  if (!card) return "none";
  if (card.status === "known") return "known";
  if (card.status === "suspended") return "suspended";
  if (card.state === 0) return "new";
  if (card.state === 1 || card.state === 3) return "learning";
  return json<{ stability: number }>(card.fsrs).stability >= MATURE_STABILITY_DAYS ? "mature" : "young";
}

// ---------- Items ----------

export function addItem(
  db: DB,
  kind: ItemKind,
  ref: string,
  opts: { dimensions?: Dimension[]; origin?: string; now?: number; skip?: Dimension[] } = {},
) {
  const now = opts.now ?? Date.now();
  const readingOnly = kind === "kana" && NO_LISTENING.includes(ref);
  if (readingOnly && opts.dimensions?.includes("kana_listening")) throw new HttpError(400, `${ref} has no listening card: it sounds the same as ${SOUNDS_LIKE[ref]}.`);
  const dims = (opts.dimensions ?? dimensionsFor(kind).filter((d) => DIMENSIONS[d].defaultOn))
    .filter((d) => DIMENSIONS[d].kind === kind && !opts.skip?.includes(d) && !(readingOnly && d === "kana_listening"));
  return tx(db, () => {
    db.prepare(`INSERT OR IGNORE INTO items (kind, ref, origin, created_at) VALUES (?,?,?,?)`)
      .run(kind, ref, opts.origin ?? "app", now);
    const { id } = db.prepare(`SELECT id FROM items WHERE kind = ? AND ref = ?`).get(kind, ref) as { id: number };
    const ins = db.prepare(
      `INSERT OR IGNORE INTO cards (item_id, dimension, state, due_at, fsrs, created_at, updated_at) VALUES (?,?,0,?,?,?,?)`,
    );
    for (const d of dims) {
      ins.run(id, d, now, JSON.stringify(scheduler.newCard({ now: new Date(now) })), now, now);
    }
    return id;
  });
}

export function itemCards(db: DB, kind: ItemKind, ref: string): CardRow[] {
  return db.prepare(
    `SELECT c.* FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = ? AND i.ref = ?`,
  ).all(kind, ref) as unknown as CardRow[];
}

export function masteryMap(db: DB, kind: ItemKind, refs: string[]): Map<string, Partial<Record<Dimension, Mastery>>> {
  const out = new Map<string, Partial<Record<Dimension, Mastery>>>();
  if (!refs.length) return out;
  // Chunk to stay under SQLite's parameter limit.
  for (let i = 0; i < refs.length; i += 500) {
    const chunk = refs.slice(i, i + 500);
    const rows = db.prepare(
      `SELECT i.ref, c.dimension, c.status, c.state, c.fsrs FROM cards c JOIN items i ON i.id = c.item_id
       WHERE i.kind = ? AND i.ref IN (${chunk.map(() => "?").join(",")})`,
    ).all(kind, ...chunk) as unknown as (CardRow & { ref: string })[];
    for (const r of rows) {
      const m = out.get(r.ref) ?? {};
      m[r.dimension] = mastery(r);
      out.set(r.ref, m);
    }
  }
  return out;
}

export function setCardStatus(db: DB, cardId: number, status: CardRow["status"]) {
  const r = db.prepare(`UPDATE cards SET status = ?, updated_at = ? WHERE id = ?`).run(status, Date.now(), cardId);
  if (r.changes === 0) throw new HttpError(404, `No card ${cardId}`);
}

export function removeItem(db: DB, kind: ItemKind, ref: string) {
  db.prepare(`DELETE FROM items WHERE kind = ? AND ref = ?`).run(kind, ref);
}

// ---------- Reviews ----------

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Applies one review. Idempotent on submission id, so an offline device can resend its outbox safely.
// 'practice' reviews are logged but never change the FSRS schedule (extra drilling of weak items).
export function submitReview(db: DB, s: ReviewSubmission, origin = "app") {
  if (![1, 2, 3, 4].includes(s.rating)) throw new HttpError(400, "rating must be 1-4");
  checkScheduler(db);
  return tx(db, () => {
    if (db.prepare(`SELECT 1 FROM review_logs WHERE id = ?`).get(s.id)) return { duplicate: true as const };
    const row = db.prepare(`SELECT * FROM cards WHERE id = ?`).get(s.cardId) as unknown as CardRow | undefined;
    if (!row) throw new HttpError(404, `No card ${s.cardId}`);
    const card = hydrate(row.fsrs);
    const mode = s.mode ?? "scheduled";
    // Two devices reviewing offline can arrive out of order; never schedule from before the last review.
    const at = Math.max(s.reviewedAt, card.lastReviewAt?.getTime() ?? 0);
    let after = card;
    if (mode === "scheduled") {
      after = scheduler.review({ card, grade: s.rating as Grade, now: new Date(at) }).card;
      db.prepare(`UPDATE cards SET fsrs = ?, state = ?, due_at = ?, buried_until = NULL, updated_at = ? WHERE id = ?`)
        .run(JSON.stringify(after), after.state, after.dueAt.getTime(), Date.now(), row.id);
    }
    const retention = schedulerRetention();
    db.prepare(
      `INSERT INTO review_logs (id, card_id, rating, reviewed_at, mode, duration_ms, state_before, stability_before,
                                stability_after, due_after, origin, created_at, retention) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(s.id, row.id, s.rating, s.reviewedAt, mode, s.durationMs ?? null, card.state, card.stability,
      after.stability, after.dueAt.getTime(), origin, Date.now(), mode === "scheduled" && retention !== DEFAULT_RETENTION ? retention : null);
    // What undoReview() needs to put the card back; kept for a day.
    db.prepare(`DELETE FROM review_undo WHERE at < ?`).run(Date.now() - 86_400_000);
    db.prepare(`INSERT OR REPLACE INTO review_undo (review_id, card_id, fsrs, state, due_at, buried_until, at) VALUES (?,?,?,?,?,?,?)`)
      .run(s.id, row.id, row.fsrs, row.state, row.due_at, row.buried_until ?? null, Date.now());
    return { duplicate: false as const, dueAt: after.dueAt.getTime(), state: after.state, mastery: mastery({ status: row.status, state: after.state, fsrs: JSON.stringify(after) }) };
  });
}

// Takes back an answer: the review is forgotten and the card goes back to how it was. Only the
// card's latest answer, and only while it hasn't been sent to other devices (still in the sync
// outbox, or sync is off), since the others can't take it back.
export function undoReview(db: DB, id: string) {
  return tx(db, () => {
    const log = db.prepare(`SELECT card_id, mode, reviewed_at FROM review_logs WHERE id = ?`).get(id) as { card_id: number; mode: string; reviewed_at: number } | undefined;
    if (!log) throw new HttpError(404, "That answer isn't recorded (already undone?)");
    const before = db.prepare(`SELECT * FROM review_undo WHERE review_id = ?`).get(id) as
      { card_id: number; fsrs: string; state: number; due_at: number; buried_until: number | null } | undefined;
    if (!before) throw new HttpError(409, "That answer is too old to undo.");
    if (db.prepare(`SELECT 1 FROM review_logs WHERE card_id = ? AND (reviewed_at > ? OR (reviewed_at = ? AND created_at > (SELECT created_at FROM review_logs WHERE id = ?)))`)
      .get(log.card_id, log.reviewed_at, log.reviewed_at, id)) {
      throw new HttpError(409, "This card has been answered again since; undo that answer first.");
    }
    const syncing = (db.prepare(`SELECT enabled FROM sync_control`).get() as { enabled: number } | undefined)?.enabled;
    const queued = db.prepare(`SELECT seq FROM sync_outbox WHERE type = 'review' AND json_extract(data, '$.id') = ?`).get(id) as { seq: number } | undefined;
    if (syncing && !queued) throw new HttpError(409, "That answer has already synced to your other devices, so it can't be undone.");
    if (queued) db.prepare(`DELETE FROM sync_outbox WHERE seq = ?`).run(queued.seq);
    db.prepare(`DELETE FROM review_logs WHERE id = ?`).run(id);
    if (log.mode === "scheduled") {
      db.prepare(`UPDATE cards SET fsrs = ?, state = ?, due_at = ?, buried_until = ?, updated_at = ? WHERE id = ?`)
        .run(before.fsrs, before.state, before.due_at, before.buried_until, Date.now(), log.card_id);
    }
    db.prepare(`DELETE FROM review_undo WHERE review_id = ?`).run(id);
    return { cardId: log.card_id };
  });
}

// Bury: keep cards out of Review until the next day starts (this device only; the schedule itself
// doesn't change). until = null brings them back now.
export function buryCards(db: DB, ids: number[], until: number | null = nextDayStart(db)) {
  const r = db.prepare(`UPDATE cards SET buried_until = ? WHERE id IN (${ids.map(() => "?").join(",")})`).run(until, ...ids);
  return { changed: Number(r.changes), until };
}

export function nextDayStart(db: DB, now = Date.now()) {
  const d = new Date(dayStart(now, getSettings(db).rolloverHour));
  d.setDate(d.getDate() + 1);
  return d.getTime();
}

// Interval each rating would give right now, for the buttons ("Good · 3d").
export function previewIntervals(fsrsText: string, now = Date.now()) {
  const card = hydrate(fsrsText);
  const out: Record<number, number> = {};
  for (const p of scheduler.preview({ card, now: new Date(now) })) out[p.grade] = p.card.dueAt.getTime() - now;
  return out;
}

export function retrievability(fsrsText: string, now = Date.now()) {
  const card = hydrate(fsrsText);
  if (!card.lastReviewAt) return null;
  return scheduler.model.forgettingCurve(card, (now - card.lastReviewAt.getTime()) / 86_400_000);
}

// ---------- Daily queue ----------

export function dayStart(now = Date.now(), rolloverHour = 4) {
  const d = new Date(now);
  d.setHours(rolloverHour, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.getTime();
}

export function newIntroducedToday(db: DB, now = Date.now()) {
  const { rolloverHour } = getSettings(db);
  return (db.prepare(
    `SELECT count(DISTINCT card_id) n FROM review_logs WHERE mode = 'scheduled' AND state_before = 0 AND reviewed_at >= ?`,
  ).get(dayStart(now, rolloverHour)) as { n: number }).n;
}

// A new reading/recall card waits while its item's meaning card is still active and unseen.
const NEW_READY = `(c.dimension NOT IN (${AFTER_MEANING.map((d) => `'${d}'`).join(",")}) OR NOT EXISTS (
  SELECT 1 FROM cards m WHERE m.item_id = c.item_id AND m.dimension IN (${MEANING_DIMENSIONS.map((d) => `'${d}'`).join(",")})
    AND m.state = 0 AND m.status = 'active'))`;

// SQL narrowing items (alias i) to a section: a kind, or kana of one script (by the first character;
// UTF-8 compares in code point order).
export function sectionSql(section: Section | undefined): { sql: string; params: string[] } {
  if (!section) return { sql: "", params: [] };
  if (section === "hiragana") return { sql: "i.kind = 'kana' AND substr(i.ref, 1, 1) BETWEEN 'ぁ' AND 'ゟ'", params: [] };
  if (section === "katakana") return { sql: "i.kind = 'kana' AND substr(i.ref, 1, 1) BETWEEN 'ァ' AND 'ヿ'", params: [] };
  return { sql: "i.kind = ?", params: [section] };
}

export interface QueueOptions {
  kind?: Section;
  dimensions?: Dimension[];
  limit?: number;
  now?: number;
  rng?: () => number;
  newLimit?: number; // new cards to offer instead of today's remaining allowance (quick study)
}

// Due cards first (most overdue first), then new cards up to today's remaining new-card allowance.
// A reading/recall card is only introduced after its item's meaning card has been reviewed once.
export function queue(db: DB, o: QueueOptions = {}) {
  const now = o.now ?? Date.now();
  checkScheduler(db);
  const s = getSettings(db);
  const limit = Math.min(o.limit ?? 50, 200);
  const filters: string[] = [];
  const params: (string | number)[] = [];
  const sec = sectionSql(o.kind);
  if (sec.sql) { filters.push(sec.sql); params.push(...sec.params); }
  if (o.dimensions?.length) { filters.push(`c.dimension IN (${o.dimensions.map(() => "?").join(",")})`); params.push(...o.dimensions); }
  filters.push("(c.buried_until IS NULL OR c.buried_until <= ?)"); params.push(now);
  filters.push(askedSql(db, "c"));
  const where = `AND ${filters.join(" AND ")}`;

  const reviewedToday = (db.prepare(
    `SELECT count(*) n FROM review_logs WHERE mode='scheduled' AND state_before != 0 AND reviewed_at >= ?`,
  ).get(dayStart(now, s.rolloverHour)) as { n: number }).n;
  const reviewRoom = Math.max(0, s.maxReviewsPerDay - reviewedToday);

  const due = db.prepare(
    `SELECT c.*, i.kind, i.ref FROM cards c JOIN items i ON i.id = c.item_id
     WHERE c.status = 'active' AND c.state != 0 AND c.due_at <= ? ${where}
     ORDER BY c.due_at LIMIT ?`,
  ).all(now, ...params, Math.min(limit, reviewRoom)) as unknown as QueueCard[];

  const newRoom = o.newLimit ?? Math.max(0, s.newPerDay - newIntroducedToday(db, now));
  const gate = AFTER_MEANING.map((d) => `'${d}'`).join(",");
  const fresh = newRoom === 0 ? [] : db.prepare(
    `SELECT c.*, i.kind, i.ref FROM cards c JOIN items i ON i.id = c.item_id
     WHERE c.status = 'active' AND c.state = 0 ${where} AND ${NEW_READY}
     ORDER BY c.dimension IN (${gate}), i.created_at, i.id, c.dimension LIMIT ?`,
  ).all(...params, Math.min(newRoom, Math.max(0, limit - due.length))) as unknown as QueueCard[];
  // Which cards are new today follows the order they were added (a kana row, a word list), but
  // they are shown shuffled so the order itself gives nothing away, unless the learner wants order.
  if (!s.newInOrder) shuffleNew(fresh, o.rng ?? Math.random);

  const counts = db.prepare(
    `SELECT sum(c.state != 0 AND c.due_at <= ?) due, sum(c.state = 0 AND ${NEW_READY}) new FROM cards c JOIN items i ON i.id = c.item_id
     WHERE c.status = 'active' ${where}`,
  ).get(now, ...params) as { due: number | null; new: number | null };

  return {
    cards: [...due, ...fresh].map((c) => ({ ...c, intervals: previewIntervals(c.fsrs, now) })),
    dueTotal: Math.min(counts.due ?? 0, reviewRoom),
    newAvailable: Math.min(counts.new ?? 0, newRoom),
    reviewLimitReached: reviewRoom === 0,
  };
}

export type QueueCard = CardRow & { kind: ItemKind; ref: string };

function shuffleNew(cards: QueueCard[], rng: () => number) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
}

// Cards you've already learned, to go over without touching their schedule ("Practise"): the ones
// seen longest ago first. Practice answers count as seen, so each round moves on through the rest.
export function knownCards(db: DB, o: { kind?: Section; limit?: number; rng?: () => number } = {}) {
  const sec = sectionSql(o.kind);
  const cards = db.prepare(
    `SELECT c.*, i.kind, i.ref FROM cards c JOIN items i ON i.id = c.item_id
     WHERE c.status = 'active' AND c.state != 0 AND ${askedSql(db, "c")} ${sec.sql ? `AND ${sec.sql}` : ""}
     ORDER BY (SELECT max(r.reviewed_at) FROM review_logs r WHERE r.card_id = c.id), c.id LIMIT ?`,
  ).all(...sec.params, Math.min(o.limit ?? 30, 200)) as unknown as QueueCard[];
  shuffleNew(cards, o.rng ?? Math.random);
  return cards;
}

// Cards to drill without touching their schedule: most lapses / most recent Again first.
export function weakCards(db: DB, limit = 30) {
  return db.prepare(
    `SELECT c.*, i.kind, i.ref,
            (SELECT count(*) FROM review_logs r WHERE r.card_id = c.id AND r.rating = 1 AND r.mode = 'scheduled') AS agains,
            (SELECT count(*) FROM review_logs r WHERE r.card_id = c.id AND r.mode = 'scheduled') AS reviews
     FROM cards c JOIN items i ON i.id = c.item_id
     WHERE c.status = 'active' AND c.state != 0 AND ${askedSql(db, "c")}
     ORDER BY (agains * 1.0 / max(reviews, 1)) DESC, agains DESC LIMIT ?`,
  ).all(limit).filter((r) => (r as { agains: number }).agains > 0) as unknown as (QueueCard & { agains: number; reviews: number })[];
}
