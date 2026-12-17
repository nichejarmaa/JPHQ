// Rebuilds a card's FSRS state from its history so every device converges on the same schedule:
// start from the card's imported starting state (sync_card_base) or a new card, then apply, in time
// order, every scheduled review (each with the FSRS weights that were active when it was made) and
// every manual reset/reschedule. Practice reviews never touch the schedule.
//
// Deterministic: ts-fsrs seeds its interval fuzz with `${cardId}${reps}`, and cardId is the card's
// natural key (migration 7 enforces it), so the same history gives the same intervals everywhere.
import { DefaultScheduler, type Grade } from "ts-fsrs";
import { json, type DB } from "../core/db.ts";
import { SCHEDULER_OPTIONS } from "../srs.ts";
import { cardKey } from "./ops.ts";
import { DEFAULT_RETENTION, RETENTIONS } from "../../shared/model.ts";

type Scheduler = Awaited<ReturnType<typeof DefaultScheduler<"FSRS-6">>>;
type FsrsCard = ReturnType<Scheduler["newCard"]>;

// Schedulers by weights JSON ("default" = FSRS-6 defaults) and target retention. Building one is
// async, so everything a sync may need is prepared before its (synchronous) transaction.
const schedulers = new Map<string, Scheduler>();
const sKey = (weights: string, retention: number | null) => `${retention ?? DEFAULT_RETENTION}|${weights}`;

export async function prepareSchedulers(db: DB, extraWeights: string[] = []) {
  const rows = db.prepare(`SELECT DISTINCT weights FROM fsrs_params`).all() as { weights: string }[];
  for (const r of RETENTIONS) {
    if (!schedulers.has(sKey("default", r))) schedulers.set(sKey("default", r), await DefaultScheduler({ ...SCHEDULER_OPTIONS, desiredRetention: r }));
    for (const w of new Set([...rows.map((x) => x.weights), ...extraWeights])) {
      if (schedulers.has(sKey(w, r))) continue;
      try {
        schedulers.set(sKey(w, r), await DefaultScheduler({ ...SCHEDULER_OPTIONS, desiredRetention: r, weights: json<number[]>(w) }));
      } catch {
        schedulers.set(sKey(w, r), schedulers.get(sKey("default", r))!); // invalid weights: srs.ts falls back to the defaults too
      }
    }
  }
}

function schedulerFor(db: DB, paramsAt: number | null, retention: number | null): Scheduler {
  const fallback = schedulers.get(sKey("default", retention)) ?? schedulers.get(sKey("default", null));
  if (!fallback) throw new Error("prepareSchedulers() must run before rebuilding cards");
  if (paramsAt == null) return fallback;
  const row = db.prepare(`SELECT weights FROM fsrs_params WHERE created_at = ? ORDER BY id LIMIT 1`).get(paramsAt) as { weights: string } | undefined;
  return (row && schedulers.get(sKey(row.weights, retention))) || fallback;
}

export function hydrate(text: string): FsrsCard {
  const c = json<FsrsCard & { dueAt: string; lastReviewAt: string | null }>(text);
  return { ...c, dueAt: new Date(c.dueAt), lastReviewAt: c.lastReviewAt ? new Date(c.lastReviewAt) : null };
}

export function newCardJson(key: string, createdAt: number) {
  return JSON.stringify(newCard(key, createdAt));
}
function newCard(key: string, at: number): FsrsCard {
  const s = schedulers.get(sKey("default", null));
  if (!s) throw new Error("prepareSchedulers() must run before creating cards");
  return { ...s.newCard({ now: new Date(at) }), cardId: key };
}

type Event =
  | { t: number; order: 0; id: string; kind: "review"; rating: number; paramsAt: number | null; retention: number | null }
  | { t: number; order: 1; id: string; kind: "reset" | "reschedule"; due: number | null };

// Recomputes the cards (local ids) and writes fsrs/state/due_at where they changed. Returns how many changed.
export function rebuildCards(db: DB, ids: Iterable<number>, now = Date.now()) {
  const cardQ = db.prepare(`SELECT c.id, c.dimension, c.created_at, c.fsrs, c.state, c.due_at, i.kind, i.ref FROM cards c JOIN items i ON i.id = c.item_id WHERE c.id = ?`);
  const baseQ = db.prepare(`SELECT at, fsrs FROM sync_card_base WHERE card_key = ?`);
  const reviewsQ = db.prepare(`SELECT id, rating, reviewed_at, params_at, retention FROM review_logs WHERE card_id = ? AND mode = 'scheduled'`);
  const eventsQ = db.prepare(`SELECT at, type, due FROM sync_card_events WHERE card_key = ?`);
  const upd = db.prepare(`UPDATE cards SET fsrs = ?, state = ?, due_at = ?, updated_at = ? WHERE id = ?`);
  let changed = 0;
  for (const id of new Set(ids)) {
    const c = cardQ.get(id) as { id: number; dimension: string; created_at: number; fsrs: string; state: number; due_at: number; kind: string; ref: string } | undefined;
    if (!c) continue;
    const key = cardKey(c.kind, c.ref, c.dimension);
    const base = baseQ.get(key) as { at: number; fsrs: string } | undefined;
    const events: Event[] = [
      ...(reviewsQ.all(id) as { id: string; rating: number; reviewed_at: number; params_at: number | null; retention: number | null }[])
        .map((r) => ({ t: r.reviewed_at, order: 0 as const, id: r.id, kind: "review" as const, rating: r.rating, paramsAt: r.params_at, retention: r.retention })),
      ...(eventsQ.all(key) as { at: number; type: "reset" | "reschedule"; due: number | null }[])
        .map((e) => ({ t: e.at, order: 1 as const, id: e.type, kind: e.type, due: e.due })),
    ].filter((e) => !base || e.t > base.at)
      .sort((a, b) => a.t - b.t || a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    let card: FsrsCard = base ? { ...hydrate(base.fsrs), cardId: key } : newCard(key, c.created_at);
    for (const e of events) {
      if (e.kind === "review") {
        // Same rule as submitReview: never schedule from before the previous review.
        const at = Math.max(e.t, card.lastReviewAt?.getTime() ?? 0);
        card = schedulerFor(db, e.paramsAt, e.retention).review({ card, grade: e.rating as Grade, now: new Date(at) }).card;
      } else if (e.kind === "reset") {
        card = newCard(key, e.t);
      } else if (card.state !== 0 && e.due != null) {
        card = { ...card, dueAt: new Date(e.due) };
      }
    }
    const text = JSON.stringify(card);
    const dueAt = card.dueAt.getTime();
    if (c.state === card.state && c.due_at === dueAt && sameJson(c.fsrs, text)) continue;
    upd.run(text, card.state, dueAt, now, id);
    changed++;
  }
  return changed;
}

function sameJson(a: string, b: string) {
  if (a === b) return true;
  const x = json<Record<string, unknown>>(a), y = json<Record<string, unknown>>(b);
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) return false;
  return true;
}
