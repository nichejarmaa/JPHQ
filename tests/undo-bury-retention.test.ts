// Anki-style controls: undo the last answer, bury until tomorrow, and a target retention.
import { describe, expect, it } from "vitest";
import { fixtureDb } from "./fixture.ts";
import { addItem, buryCards, queue, refreshScheduler, submitReview, undoReview, nextDayStart } from "../server/srs.ts";
import { updateSettings } from "../server/settings.ts";
import { prepareSchedulers, rebuildCards } from "../server/sync/replay.ts";

const DAY = 86_400_000;
const cardOf = (db: ReturnType<typeof fixtureDb>, ref: string) =>
  db.prepare(`SELECT c.* FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = 'kana' AND i.ref = ? AND c.dimension = 'kana_reading'`).get(ref) as
    { id: number; fsrs: string; state: number; due_at: number };

describe("undo", () => {
  it("puts the card back exactly as it was and forgets the answer", () => {
    const db = fixtureDb();
    addItem(db, "kana", "あ");
    const before = cardOf(db, "あ");
    submitReview(db, { id: "r1", cardId: before.id, rating: 3, reviewedAt: Date.now() });
    expect(cardOf(db, "あ").state).not.toBe(0);
    undoReview(db, "r1");
    expect(cardOf(db, "あ")).toMatchObject({ fsrs: before.fsrs, state: 0, due_at: before.due_at });
    expect(db.prepare(`SELECT count(*) n FROM review_logs`).get()).toEqual({ n: 0 });
    expect(() => undoReview(db, "r1")).toThrow(/isn't recorded/);
  });

  it("only the card's latest answer, and only before it has synced", () => {
    const db = fixtureDb();
    addItem(db, "kana", "い");
    db.prepare(`UPDATE sync_control SET enabled = 1`).run();
    const { id } = cardOf(db, "い");
    const t = Date.now();
    submitReview(db, { id: "a", cardId: id, rating: 1, reviewedAt: t });
    submitReview(db, { id: "b", cardId: id, rating: 3, reviewedAt: t + 1000 });
    expect(() => undoReview(db, "a")).toThrow(/answered again/);
    undoReview(db, "b"); // still in the outbox: taken back, and never sent
    expect(db.prepare(`SELECT count(*) n FROM sync_outbox WHERE type = 'review'`).get()).toEqual({ n: 1 });
    db.prepare(`DELETE FROM sync_outbox`).run(); // "a" has been pushed
    expect(() => undoReview(db, "a")).toThrow(/already synced/);
  });
});

describe("bury", () => {
  it("keeps cards out of Review until the next day starts, then they're back", () => {
    const db = fixtureDb();
    addItem(db, "kana", "う");
    const { id } = cardOf(db, "う");
    const now = Date.now();
    expect(queue(db, { kind: "kana", now }).cards.some((c) => c.id === id)).toBe(true);
    const { until } = buryCards(db, [id]);
    expect(until).toBe(nextDayStart(db, now));
    expect(queue(db, { kind: "kana", now }).cards.some((c) => c.id === id)).toBe(false);
    expect(queue(db, { kind: "kana", now: until! + 1 }).cards.some((c) => c.id === id)).toBe(true);
    buryCards(db, [id], null);
    expect(queue(db, { kind: "kana", now }).cards.some((c) => c.id === id)).toBe(true);
  });
});

describe("target retention", () => {
  it("higher retention gives shorter intervals, and replay uses the retention each answer was made with", async () => {
    const db = fixtureDb();
    addItem(db, "kana", "え");
    addItem(db, "kana", "お");
    const t = Date.now() - 30 * DAY;
    const answer = (ref: string, id: string, at: number) => submitReview(db, { id, cardId: cardOf(db, ref).id, rating: 3, reviewedAt: at });

    answer("え", "e1", t); answer("え", "e2", t + 20 * 60_000);
    updateSettings(db, { desiredRetention: 0.95 });
    await refreshScheduler(db);
    answer("お", "o1", t); answer("お", "o2", t + 20 * 60_000);
    expect(cardOf(db, "お").due_at).toBeLessThan(cardOf(db, "え").due_at);
    expect((db.prepare(`SELECT retention FROM review_logs WHERE id = 'o2'`).get() as { retention: number }).retention).toBe(0.95);
    expect((db.prepare(`SELECT retention FROM review_logs WHERE id = 'e2'`).get() as { retention: number | null }).retention).toBeNull();

    // Another device replaying the history lands on the same schedules.
    const due = [cardOf(db, "え").due_at, cardOf(db, "お").due_at];
    await prepareSchedulers(db);
    db.prepare(`UPDATE cards SET due_at = 0`).run();
    rebuildCards(db, [cardOf(db, "え").id, cardOf(db, "お").id]);
    expect([cardOf(db, "え").due_at, cardOf(db, "お").due_at]).toEqual(due);

    expect(() => updateSettings(db, { desiredRetention: 0.5 })).toThrow(/one of/);
    updateSettings(db, { desiredRetention: 0.9 });
    await refreshScheduler(db);
  });
});
