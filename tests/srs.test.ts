import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { addItem, itemCards, queue, submitReview, setCardStatus, weakCards, mastery } from "../server/srs.ts";
import { updateSettings } from "../server/settings.ts";
import { fixtureDb, uid } from "./fixture.ts";

let db: DB;
beforeEach(() => { db = fixtureDb(); });

const card = (ref: string, dim: string, kind: "kanji" | "vocab" = "kanji") => itemCards(db, kind, ref).find((c) => c.dimension === dim)!;
const logCount = () => (db.prepare(`SELECT count(*) n FROM review_logs`).get() as { n: number }).n;

describe("reviews", () => {
  it("is idempotent on the submission id (offline outbox replay)", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const c = card("火", "kanji_meaning");
    const s = { id: uid(), cardId: c.id, rating: 3 as const, reviewedAt: Date.now() };
    expect(submitReview(db, s).duplicate).toBe(false);
    const after = card("火", "kanji_meaning").fsrs;
    expect(submitReview(db, s).duplicate).toBe(true);
    expect(logCount()).toBe(1);
    expect(card("火", "kanji_meaning").fsrs).toBe(after);
  });

  it("practice mode logs the review but never changes the schedule", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const c = card("火", "kanji_meaning");
    submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: Date.now() });
    const before = card("火", "kanji_meaning");
    submitReview(db, { id: uid(), cardId: c.id, rating: 1, reviewedAt: Date.now() + 1000, mode: "practice" });
    const after = card("火", "kanji_meaning");
    expect(after.fsrs).toBe(before.fsrs);
    expect(after.due_at).toBe(before.due_at);
    expect(after.state).toBe(before.state);
    expect((db.prepare(`SELECT mode FROM review_logs ORDER BY reviewed_at DESC LIMIT 1`).get() as { mode: string }).mode).toBe("practice");
  });

  it("clamps an out-of-order (older) review to the last review time", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const c = card("火", "kanji_meaning");
    const t1 = Date.now();
    submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: t1 });
    // A second device synced late with a review made before t1.
    const r = submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: t1 - 3_600_000 });
    expect(r.duplicate).toBe(false);
    const fsrs = JSON.parse(card("火", "kanji_meaning").fsrs);
    expect(new Date(fsrs.lastReviewAt).getTime()).toBe(t1);
    expect(r.duplicate === false && r.dueAt).toBeGreaterThanOrEqual(t1);
  });

  it("rejects ratings outside 1-4 and unknown cards", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const c = card("火", "kanji_meaning");
    expect(() => submitReview(db, { id: uid(), cardId: c.id, rating: 5 as never, reviewedAt: Date.now() })).toThrow();
    expect(() => submitReview(db, { id: uid(), cardId: 9999, rating: 3, reviewedAt: Date.now() })).toThrow(/No card/);
    expect(logCount()).toBe(0);
  });

  it("tracks dimensions separately: grading meaning leaves the reading cards untouched", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const on = card("火", "kanji_onyomi");
    const kun = card("火", "kanji_kunyomi");
    submitReview(db, { id: uid(), cardId: card("火", "kanji_meaning").id, rating: 4, reviewedAt: Date.now() });
    expect(card("火", "kanji_meaning").state).not.toBe(0);
    expect(card("火", "kanji_onyomi")).toEqual(on);
    expect(card("火", "kanji_kunyomi")).toEqual(kun);
    expect(mastery(card("火", "kanji_onyomi"))).toBe("new");
  });
});

describe("queue", () => {
  const dims = () => queue(db).cards.map((c) => `${c.ref}:${c.dimension}`);

  it("introduces reading cards only after the meaning card has been reviewed", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    expect(dims()).toEqual(["火:kanji_meaning"]);
    submitReview(db, { id: uid(), cardId: card("火", "kanji_meaning").id, rating: 3, reviewedAt: Date.now() });
    expect(dims().sort()).toEqual(["火:kanji_kunyomi", "火:kanji_onyomi"]);
  });

  it("applies the same gate to vocab reading cards", () => {
    addItem(db, "vocab", "1193910");
    expect(dims()).toEqual(["1193910:vocab_meaning"]);
  });

  it("respects the daily new-card limit", () => {
    updateSettings(db, { newPerDay: 2 });
    for (const k of ["火", "山", "木"]) addItem(db, "kanji", k, { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const q = queue(db);
    expect(q.cards).toHaveLength(2);
    expect(q.newAvailable).toBe(2);
    submitReview(db, { id: uid(), cardId: q.cards[0].id, rating: 3, reviewedAt: Date.now() });
    expect(queue(db).newAvailable).toBe(1);
    expect(queue(db).cards.filter((c) => c.state === 0)).toHaveLength(1);
  });

  it("excludes cards marked known, and treats a known meaning as seen for gating", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    setCardStatus(db, card("火", "kanji_meaning").id, "known");
    expect(dims()).not.toContain("火:kanji_meaning");
    expect(dims().sort()).toEqual(["火:kanji_kunyomi", "火:kanji_onyomi"]);
    expect(mastery(card("火", "kanji_meaning"))).toBe("known");
  });

  it("excludes suspended cards, and a suspended meaning does not block the readings", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    setCardStatus(db, card("火", "kanji_meaning").id, "suspended");
    expect(dims().sort()).toEqual(["火:kanji_kunyomi", "火:kanji_onyomi"]);
    setCardStatus(db, card("火", "kanji_onyomi").id, "suspended");
    setCardStatus(db, card("火", "kanji_kunyomi").id, "suspended");
    expect(dims()).toEqual([]);
  });

  it("returns due cards once their due time passes", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const c = card("火", "kanji_meaning");
    submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: Date.now() });
    const due = card("火", "kanji_meaning").due_at;
    const later = queue(db, { now: due + 1 });
    expect(later.cards.some((x) => x.id === c.id && x.state !== 0)).toBe(true);
    expect(later.dueTotal).toBeGreaterThanOrEqual(1);
  });
});

describe("weak cards", () => {
  it("lists cards with Again ratings", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const c = card("火", "kanji_meaning");
    submitReview(db, { id: uid(), cardId: c.id, rating: 1, reviewedAt: Date.now() });
    submitReview(db, { id: uid(), cardId: c.id, rating: 1, reviewedAt: Date.now() + 60_000 });
    const weak = weakCards(db);
    expect(weak).toHaveLength(1);
    expect(weak[0]).toMatchObject({ ref: "火", dimension: "kanji_meaning", agains: 2 });
  });
});
