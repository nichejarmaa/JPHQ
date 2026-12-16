// Quick study: a session for one area that adds the next batch itself and isn't held to the daily
// new-card allowance.
import { describe, expect, it } from "vitest";
import { fixtureDb } from "./fixture.ts";
import { lesson } from "../server/lesson.ts";
import { knownCards } from "../server/srs.ts";
import { api } from "../server/api.ts";
import { updateSettings } from "../server/settings.ts";

const refs = (db: ReturnType<typeof fixtureDb>, kind: string) =>
  (db.prepare(`SELECT ref FROM items WHERE kind = ? ORDER BY id`).all(kind) as { ref: string }[]).map((r) => r.ref);

describe("quick study", () => {
  it("kana: adds the first hiragana row, then waits until those are introduced", () => {
    const db = fixtureDb();
    const first = lesson(db, "kana");
    expect(first.added).toBe("あ い う え お");
    expect(refs(db, "kana")).toEqual(["あ", "い", "う", "え", "お"]);
    expect(first.cards.length).toBeGreaterThan(0);
    expect(first.cards.every((c) => c.kind === "kana")).toBe(true);

    expect(lesson(db, "kana").added).toBeNull(); // its new cards are still waiting

    // Once they've all been seen, the next session brings the next row.
    db.prepare(`UPDATE cards SET state = 2, due_at = ? WHERE item_id IN (SELECT id FROM items WHERE kind = 'kana')`).run(Date.now() + 86_400_000);
    expect(lesson(db, "kana").added).toBe("か き く け こ");
  });

  it("kana: unseen listening cards of kana already learned don't hold back the next row", () => {
    const db = fixtureDb();
    lesson(db, "kana");
    // The あ row has been read; its listening cards are still waiting.
    db.prepare(`UPDATE cards SET state = 2, due_at = ? WHERE dimension = 'kana_reading'`).run(Date.now() + 86_400_000);
    const next = lesson(db, "kana");
    expect(next.added).toBe("か き く け こ");
    const dims = next.cards.map((c) => `${c.dimension}:${c.ref}`);
    expect(dims.filter((d) => d.startsWith("kana_reading:")).length).toBe(5); // the new row
    expect(dims.filter((d) => d.startsWith("kana_listening:")).length).toBe(5); // the waiting listening cards
  });

  it("hiragana and katakana: each adds and reviews only its own script", async () => {
    const db = fixtureDb();
    const kata = lesson(db, "katakana");
    expect(kata.added).toBe("ア イ ウ エ オ"); // straight to katakana, no hiragana first
    expect(kata.cards.every((c) => c.ref >= "ァ")).toBe(true);
    expect(lesson(db, "hiragana").added).toBe("あ い う え お"); // katakana waiting doesn't hold it back
    expect(lesson(db, "katakana").added).toBeNull();

    // Seen and due again: each script's review and practice only show its own kana.
    db.prepare(`UPDATE cards SET state = 2, due_at = ? WHERE dimension = 'kana_reading'`).run(Date.now() - 1000);
    const app = api(db);
    const due = await (await app.request("/review/due")).json() as Record<string, number>;
    expect([due.hiragana, due.katakana, due.kana, due.all]).toEqual([5, 5, 10, 10]);
    const queue = await (await app.request("/review/queue?kind=katakana")).json() as { cards: { ref: string }[] };
    expect([...new Set(queue.cards.map((c) => c.ref))].sort()).toEqual(["ア", "イ", "ウ", "エ", "オ"]); // reading + now listening
    expect(knownCards(db, { kind: "hiragana" }).map((c) => c.ref).sort()).toEqual(["あ", "い", "う", "え", "お"]);
  });

  it("isn't held to today's new-card allowance", () => {
    const db = fixtureDb();
    updateSettings(db, { newPerDay: 0 });
    expect(lesson(db, "kana").newAvailable).toBeGreaterThan(0);
  });

  it("words and grammar add the next ones on their own lists", () => {
    const db = fixtureDb();
    db.prepare(`UPDATE dict_entries SET jlpt = 5`).run(); // the fixture's words, as a path
    const words = lesson(db, "vocab");
    expect(words.added).toBeTruthy();
    expect(refs(db, "vocab").length).toBeGreaterThan(0);
    const grammar = lesson(db, "grammar");
    if (grammar.added) expect(refs(db, "grammar").length).toBeGreaterThan(0);
  });

  it("everything: a few new cards from each area, topping up each one", () => {
    const db = fixtureDb();
    db.prepare(`UPDATE dict_entries SET jlpt = 5`).run();
    const all = lesson(db, "all");
    expect(all.added).toContain("あ い う え お");
    const kinds = new Set(all.cards.map((c) => c.kind));
    expect(kinds.has("kana")).toBe(true);
    expect(kinds.has("vocab")).toBe(true);
    expect(all.cards.filter((c) => c.kind === "kana").length).toBeLessThanOrEqual(3);
  });
});

describe("practise what you know", () => {
  it("only offers learned cards, seen longest ago first", async () => {
    const db = fixtureDb();
    lesson(db, "kana");
    expect(knownCards(db)).toEqual([]); // nothing learned yet
    const ids = (db.prepare(`SELECT c.id FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = 'kana' AND c.dimension = 'kana_reading' ORDER BY c.id`).all() as { id: number }[]).map((r) => r.id);
    db.prepare(`UPDATE cards SET state = 2, due_at = ? WHERE id IN (${ids.join(",")})`).run(Date.now() + 86_400_000);
    const insert = db.prepare(`INSERT INTO review_logs (id, card_id, rating, state_before, reviewed_at, mode, created_at) VALUES (?, ?, 3, 2, ?, 'scheduled', 0)`);
    ids.forEach((id, i) => insert.run(`r${id}`, id, 1000 + i)); // the first card was seen longest ago
    expect(knownCards(db, { limit: 1 }).map((c) => c.id)).toEqual([ids[0]]);
    expect(knownCards(db, { kind: "vocab" })).toEqual([]);

    const res = await (await api(db).request("/review/known?kind=kana")).json() as { cards: { id: number }[] };
    expect(res.cards.map((c) => c.id).sort()).toEqual([...ids].sort());
  });
});

