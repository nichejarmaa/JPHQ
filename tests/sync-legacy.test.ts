// Sync for a database that existed before sync (migration 7): its history was scheduled with older
// weights and random FSRS card ids, so it travels as a starting state per card ("card.base"), and
// personal FSRS weights reach the other device and are used when it replays later reviews.
import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { FSRS6_DEFAULT_WEIGHTS } from "ts-fsrs/models/fsrs-6";
import { LEARNER_MIGRATIONS, migrateLearner, type DB } from "../server/core/db.ts";
import { openDb } from "../server/db.ts";
import { addItem, itemCards, refreshScheduler, schedulerWeights, submitReview } from "../server/srs.ts";
import { rescheduleCard, resetCard } from "../server/progress.ts";
import { syncNow } from "../server/sync/engine.ts";
import { memoryTransport } from "../server/sync/ops.ts";
import { uid } from "./fixture.ts";

const DAY = 86_400_000;
const T0 = Date.now() - 200 * DAY;

function schemaV6(): DB {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = OFF");
  for (const m of LEARNER_MIGRATIONS.slice(0, 6)) raw.exec(m);
  raw.exec("PRAGMA user_version = 6; PRAGMA foreign_keys = ON");
  // Today's srs.ts writes these (migration 9); they're dropped again before the database is migrated.
  raw.exec(`ALTER TABLE cards ADD COLUMN buried_until INTEGER; ALTER TABLE review_logs ADD COLUMN retention REAL;
    CREATE TABLE review_undo (review_id TEXT PRIMARY KEY, card_id INTEGER NOT NULL, fsrs TEXT NOT NULL, state INTEGER NOT NULL,
      due_at INTEGER NOT NULL, buried_until INTEGER, at INTEGER NOT NULL)`);
  return raw as unknown as DB;
}

const cards = (db: DB) => (db.prepare(
  `SELECT i.kind, i.ref, c.dimension, c.status, c.state, c.due_at, c.fsrs FROM cards c JOIN items i ON i.id = c.item_id ORDER BY i.kind, i.ref, c.dimension`,
).all() as { kind: string; ref: string; dimension: string; fsrs: string }[]).map((c) => ({ ...c, fsrs: JSON.parse(c.fsrs) }));

const setDevice = (db: DB, id: string) => db.prepare(`INSERT INTO settings (key, value) VALUES ('sync.deviceId', ?)`).run(JSON.stringify(id));

async function sync(db: DB, repo: ReturnType<typeof memoryTransport>) {
  const r = await syncNow(db, { transport: repo });
  expect(r.error).toBeNull();
  expect(r.opErrors).toEqual([]);
  return r;
}

describe("sync of a pre-sync database", () => {
  it("restores the exact schedule, and replays later reviews with the personal weights", async () => {
    const L = schemaV6();
    await refreshScheduler(L);
    addItem(L, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi"], now: T0 });
    addItem(L, "kanji", "山", { dimensions: ["kanji_meaning"], now: T0 });
    const c = (ref: string, dim: string) => itemCards(L, "kanji", ref).find((x) => x.dimension === dim)!.id;
    const review = (db: DB, id: number, rating: 1 | 2 | 3 | 4, at: number) => submitReview(db, { id: uid(), cardId: id, rating, reviewedAt: at });
    // Reviewed with the defaults, then with personal weights.
    review(L, c("火", "kanji_meaning"), 3, T0 + DAY);
    review(L, c("火", "kanji_meaning"), 3, T0 + 4 * DAY);
    const personal = [...FSRS6_DEFAULT_WEIGHTS];
    personal[2] *= 1.6;
    personal[3] *= 1.4;
    const paramsAt = T0 + 5 * DAY;
    L.prepare(`INSERT INTO fsrs_params (weights, reviews, metrics, active, created_at) VALUES (?, 100, NULL, 1, ?)`).run(JSON.stringify(personal), paramsAt);
    await refreshScheduler(L);
    review(L, c("火", "kanji_meaning"), 3, T0 + 20 * DAY);
    review(L, c("火", "kanji_onyomi"), 3, T0 + 20 * DAY);
    review(L, c("山", "kanji_meaning"), 3, T0 + 21 * DAY);
    review(L, c("山", "kanji_meaning"), 3, T0 + 25 * DAY);
    resetCard(L, c("火", "kanji_onyomi"));
    rescheduleCard(L, c("山", "kanji_meaning"), Date.now() + 5 * DAY);
    const before = cards(L);
    expect(before[0].fsrs.cardId).not.toBe("kanji:火:kanji_meaning"); // random ids before migration 7

    L.exec(`ALTER TABLE cards DROP COLUMN buried_until; ALTER TABLE review_logs DROP COLUMN retention; DROP TABLE review_undo`);
    migrateLearner(L);
    const after = cards(L);
    expect(after.map((x) => x.fsrs.cardId)).toEqual(["kanji:山:kanji_meaning", "kanji:火:kanji_meaning", "kanji:火:kanji_onyomi"]);
    expect(after.map(({ fsrs: { cardId: _c, ...f }, ...x }) => ({ ...x, fsrs: f })))
      .toEqual(before.map(({ fsrs: { cardId: _c, ...f }, ...x }) => ({ ...x, fsrs: f })));

    const repo = memoryTransport();
    setDevice(L, "legacy-desktop");
    await sync(L, repo);
    expect(cards(L)).toEqual(after);                          // nothing rescheduled on the desktop

    const P = openDb(":memory:");
    setDevice(P, "new-phone");
    await sync(P, repo);
    expect(cards(P)).toEqual(after);                          // the phone has the desktop's exact schedule
    expect(P.prepare(`SELECT count(*) n FROM review_logs`).get()).toEqual({ n: 6 });
    expect(P.prepare(`SELECT weights, active, created_at FROM fsrs_params`).all())
      .toEqual([{ weights: JSON.stringify(personal), active: 1, created_at: paramsAt }]);
    expect(schedulerWeights()).toEqual(personal);             // the phone schedules with the desktop's weights

    // Later reviews on either device replay identically, with the weights recorded per review.
    review(P, itemCards(P, "kanji", "火").find((x) => x.dimension === "kanji_meaning")!.id, 2, Date.now() - DAY);
    review(L, c("火", "kanji_meaning"), 3, Date.now() - 2 * DAY);
    review(L, c("火", "kanji_onyomi"), 3, Date.now() - 2 * DAY);
    expect(P.prepare(`SELECT params_at FROM review_logs ORDER BY reviewed_at DESC LIMIT 1`).get()).toEqual({ params_at: paramsAt });
    await sync(P, repo);
    await sync(L, repo);
    await sync(P, repo);
    expect(cards(P)).toEqual(cards(L));
    const meaning = cards(L).find((x) => x.dimension === "kanji_meaning" && x.ref === "火")!;
    expect(meaning.fsrs.reps).toBe(5);
  });
});
