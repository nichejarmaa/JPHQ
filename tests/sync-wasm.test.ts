// The same sync engine on the phone's SQLite (WebAssembly build, via server/mobile/sqlite-adapter.ts):
// a desktop database (node:sqlite) and a phone database (wasm) converge.
import { beforeAll, describe, expect, it } from "vitest";
import sqlite3InitModule, { type Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { wrapDb } from "../server/mobile/sqlite-adapter.ts";
import { migrateLearner, referenceSchema, type DB } from "../server/core/db.ts";
import { itemCards, submitReview } from "../server/srs.ts";
import { studyWord } from "../server/learn.ts";
import { syncNow } from "../server/sync/engine.ts";
import { memoryTransport } from "../server/sync/ops.ts";
import { fixtureDb, uid, WORDS } from "./fixture.ts";

let sqlite3: Sqlite3Static;
beforeAll(async () => { sqlite3 = await sqlite3InitModule(); });

const DAY = 86_400_000;
const setDevice = (db: DB, id: string) => db.prepare(`INSERT INTO settings (key, value) VALUES ('sync.deviceId', ?)`).run(JSON.stringify(id));
const cards = (db: DB) => (db.prepare(
  `SELECT i.kind, i.ref, c.dimension, c.status, c.state, c.due_at, c.fsrs FROM cards c JOIN items i ON i.id = c.item_id ORDER BY i.kind, i.ref, c.dimension`,
).all() as { fsrs: string }[]).map((c) => ({ ...c, fsrs: JSON.parse(c.fsrs) }));
const reviews = (db: DB) => db.prepare(`SELECT id, rating, reviewed_at, mode, params_at FROM review_logs ORDER BY id`).all();

describe("sync on the phone's wasm SQLite", () => {
  it("restores from the desktop and sends the phone's reviews back", async () => {
    const repo = memoryTransport();
    const desk = fixtureDb();
    setDevice(desk, "desk");
    const kazan = Number(WORDS.kazan.id);
    studyWord(desk, kazan, { now: Date.now() - 30 * DAY });
    const meaning = () => itemCards(desk, "vocab", String(kazan)).find((c) => c.dimension === "vocab_meaning")!;
    submitReview(desk, { id: uid(), cardId: meaning().id, rating: 3, reviewedAt: Date.now() - 20 * DAY });
    expect((await syncNow(desk, { transport: repo })).error).toBeNull();

    const phone = wrapDb(sqlite3, new sqlite3.oo1.DB(":memory:", "c"));
    phone.exec("PRAGMA foreign_keys = ON");
    migrateLearner(phone);
    phone.exec(referenceSchema("main"));
    setDevice(phone, "phone");
    const restored = await syncNow(phone, { transport: repo });
    expect(restored.error).toBeNull();
    expect(restored.opErrors).toEqual([]);
    expect(cards(phone)).toEqual(cards(desk));

    const onPhone = itemCards(phone, "vocab", String(kazan)).find((c) => c.dimension === "vocab_meaning")!;
    submitReview(phone, { id: uid(), cardId: onPhone.id, rating: 3, reviewedAt: Date.now() - 5 * DAY });
    submitReview(desk, { id: uid(), cardId: meaning().id, rating: 2, reviewedAt: Date.now() - 4 * DAY });
    for (const db of [phone, desk, phone]) expect((await syncNow(db, { transport: repo })).error).toBeNull();
    expect(cards(phone)).toEqual(cards(desk));
    expect(reviews(phone)).toEqual(reviews(desk));
    expect(meaning().state).toBe(2);
  });
});
