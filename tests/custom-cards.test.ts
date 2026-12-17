// Cards you write yourself (basic, reversed, cloze) and the card browser.
import { describe, expect, it } from "vitest";
import { fixtureDb } from "./fixture.ts";
import { api } from "../server/api.ts";
import { clozeNumbers, clozeParts, createNote, deleteNote, getNote, updateNote } from "../server/custom.ts";
import { browseCards, bulkAction } from "../server/browse.ts";
import { addItem, queue, submitReview } from "../server/srs.ts";

const cardsOf = (db: ReturnType<typeof fixtureDb>, like: string) =>
  db.prepare(`SELECT i.ref, c.dimension, c.status FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = 'note' AND i.ref LIKE ? ORDER BY i.ref, c.dimension`).all(like);

describe("your own cards", () => {
  it("basic: a front card, plus a reverse card when asked; the reverse can be turned off and on", () => {
    const db = fixtureDb();
    const n = createNote(db, { type: "basic", front: "  犬  ", back: "dog", reverse: false });
    expect(n).toMatchObject({ type: "basic", front: "犬", back: "dog", reverse: false });
    expect(cardsOf(db, n.id)).toEqual([{ ref: n.id, dimension: "note_front", status: "active" }]);
    updateNote(db, n.id, { type: "basic", front: "犬", back: "dog (いぬ)", reverse: true });
    expect(getNote(db, n.id)).toMatchObject({ back: "dog (いぬ)", reverse: true });
    updateNote(db, n.id, { type: "basic", front: "犬", back: "dog", reverse: false });
    expect(cardsOf(db, n.id)).toContainEqual({ ref: n.id, dimension: "note_back", status: "suspended" });
    expect(() => createNote(db, { type: "basic", front: "x", back: " " })).toThrow(/front and a back/);
  });

  it("cloze: one card per blank number; editing adds and removes blanks", () => {
    const db = fixtureDb();
    expect(clozeNumbers("{{c2::a}} {{c1::b::hint}} {{c2::c}}")).toEqual([1, 2]);
    expect(clozeParts("私は{{c1::学生::がくせい}}です", 1)).toEqual([{ text: "私は" }, { answer: "学生", hint: "がくせい", asked: true }, { text: "です" }]);
    const n = createNote(db, { type: "cloze", text: "{{c1::東京}}は{{c2::日本}}の首都です", extra: "Tokyo" });
    expect(n.blanks).toEqual([1, 2]);
    expect(cardsOf(db, `${n.id}.%`).map((c) => (c as { ref: string }).ref)).toEqual([`${n.id}.1`, `${n.id}.2`]);
    updateNote(db, n.id, { type: "cloze", text: "{{c1::東京}}は日本の{{c3::首都}}です", extra: "" });
    expect(getNote(db, n.id)!.blanks).toEqual([1, 3]);
    expect(() => createNote(db, { type: "cloze", text: "no blanks" })).toThrow(/at least one blank/);
    deleteNote(db, n.id);
    expect(getNote(db, n.id)).toBeNull();
  });

  it("reviews with their text, and can be narrowed to in Review", async () => {
    const db = fixtureDb();
    createNote(db, { type: "cloze", text: "{{c1::猫}}がいる", extra: "" });
    addItem(db, "kana", "あ");
    const app = api(db);
    const q = await (await app.request("/review/queue?kind=note")).json() as { cards: { kind: string; note: { parts: unknown[] } }[] };
    expect(q.cards.map((c) => c.kind)).toEqual(["note"]);
    expect(q.cards[0].note.parts).toEqual([{ answer: "猫", hint: null, asked: true }, { text: "がいる" }]);
    const res = await app.request("/items/note/x", { method: "PATCH", body: JSON.stringify({ notes: "hi" }), headers: { "content-type": "application/json" } });
    expect(res.status).toBe(400); // the text is edited as a card, never as notes
  });
});

describe("card browser", () => {
  it("searches by text, filters by section and state, and applies bulk changes", () => {
    const db = fixtureDb();
    const n = createNote(db, { type: "basic", front: "りんご", back: "apple" });
    addItem(db, "kana", "か");
    addItem(db, "kana", "カ");
    expect(browseCards(db).total).toBe(5); // note front + reading and listening for each kana
    expect(browseCards(db, { q: "APPLE" }).cards.map((c) => c.ref)).toEqual([n.id]);
    expect(browseCards(db, { section: "katakana" }).cards.every((c) => c.ref === "カ")).toBe(true);

    const ids = browseCards(db, { section: "kana" }).ids;
    expect(bulkAction(db, ids, "suspend")).toEqual({ changed: 4, skipped: 0 });
    expect(browseCards(db, { state: "suspended" }).total).toBe(4);
    expect(queue(db, { kind: "kana" }).cards).toEqual([]);
    bulkAction(db, ids, "unsuspend");
    expect(bulkAction(db, ids, "due-now").changed).toBe(0); // never studied: nothing to move

    const front = browseCards(db, { section: "note" }).cards[0];
    submitReview(db, { id: "r", cardId: front.id, rating: 3, reviewedAt: Date.now() });
    expect(browseCards(db, { state: "new", section: "note" }).total).toBe(0);
    expect(bulkAction(db, [front.id], "forget").changed).toBe(1);
    expect(browseCards(db, { state: "new", section: "note" }).total).toBe(1);
    bulkAction(db, [front.id], "bury");
    expect(browseCards(db, { state: "buried" }).cards.map((c) => c.id)).toEqual([front.id]);
  });
});
