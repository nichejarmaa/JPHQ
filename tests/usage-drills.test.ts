// Word choice and Sound words (content/usage, server/basics/usage.ts): every question complete, with
// readings and one marked answer; asked in a sensible order; logged as practice and nothing else.
import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { USAGE, USAGE_LEVELS, answerOf, answerUsage, plain, usageOrder, usageQuestion, type UsageDrill } from "../server/basics/usage.ts";
import { practiceStats, rng } from "../server/basics/log.ts";
import { saveDrill } from "../server/savedDrills.ts";
import { addItem } from "../server/srs.ts";
import { parseMarked } from "../shared/markedText.ts";
import { fixtureDb } from "./fixture.ts";

const DRILLS: UsageDrill[] = ["wordchoice", "soundword"];
const all = DRILLS.flatMap((d) => USAGE[d]);

describe("usage content", () => {
  it("has a reading for every kanji and exactly one answer, with different choices of one shape", () => {
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
    expect(new Set(all.map((i) => `${i.kind}:${i.key}`)).size).toBe(all.length);
    const written = (id: string, s: string) => {
      const m = parseMarked(s.replace(/[{}]/g, ""));
      expect(m.missing, `${id}: ${s}`).toEqual([]);
      expect(m.text, id).not.toMatch(/[[\]{}]/);
      for (const r of m.runs) expect(r.rt, `${id}: ${s}`).toMatch(/^[ぁ-ゖー]+$/);
    };
    for (const it of all) {
      expect(it.id).toMatch(/^[csm]-n[2-5]-\d+$/);
      expect(it.level, it.id).toBe(Number(it.id[3]));
      for (const t of [it.key, it.en, it.note]) expect(t.trim(), it.id).toBeTruthy();
      expect(it.questions.length, it.id).toBeGreaterThan(0);
      if (it.kind === "synonym") for (const w of it.words) { expect(w.ex, `${it.id} ${w.w}`).toBeTruthy(); written(it.id, w.ex!.jp); }
      for (const q of it.questions) {
        expect(q.jp.match(/\{[^{}]+\}/g), it.id).toHaveLength(1);
        for (const s of [q.jp, ...q.wrong.map((w) => w.t)]) written(it.id, s);
        const choices = [answerOf(q.jp).answer, ...q.wrong.map((w) => plain(w.t))];
        expect(new Set(choices).size, it.id).toBe(choices.length);
        expect(choices.length, it.id).toBeGreaterThanOrEqual(it.kind === "synonym" ? 2 : 4);
        expect(q.en.trim() && q.wrong.every((w) => w.note.trim()), it.id).toBeTruthy();
      }
    }
  });

  it("covers every level from N5, for each kind", () => {
    for (const kind of ["collocation", "synonym", "sound"]) for (const l of USAGE_LEVELS)
      expect(all.filter((i) => i.kind === kind && i.level === l).length, `${kind} N${l}`).toBeGreaterThanOrEqual(12);
  });
});

describe("usage drills", () => {
  let db: DB;
  beforeEach(() => { db = fixtureDb(); });

  it("shows the sentence without the answer, and the explanation after it", async () => {
    for (const drill of DRILLS) for (let seed = 1; seed <= 12; seed++) {
      const q = await usageQuestion(db, drill, { seed });
      const it = USAGE[drill].find((i) => i.id === q.id)!, { text, answer } = answerOf(it.questions[q.index].jp);
      const say = (p: { text: string }[]) => p.map((x) => x.text).join("");
      expect(say(q.before) + answer + say(q.after)).toBe(text);
      for (const c of q.choices) expect(say(c.ruby)).toBe(c.text);
      expect(q.choices.filter((c) => c.text === answer)).toHaveLength(1);
      const r = await answerUsage(db, drill, { id: q.id, index: q.index, choice: answer });
      expect(r).toMatchObject({ correct: true, answer });
      expect([say(r.key), say(r.note)]).toEqual([it.key, it.note]);
      expect(r.others).toHaveLength(q.choices.length - 1);
    }
  });

  it("log practice only: no cards, no reviews, and a weak spot shows on Basics", async () => {
    const it0 = USAGE.wordchoice[0], wrong = plain(it0.questions[0].wrong[0].t);
    for (let i = 0; i < 3; i++) expect((await answerUsage(db, "wordchoice", { id: it0.id, index: 0, choice: wrong })).correct).toBe(false);
    const n = (t: string) => (db.prepare(`SELECT count(*) n FROM ${t}`).get() as { n: number }).n;
    expect([n("items"), n("cards"), n("review_logs"), n("practice_log")]).toEqual([0, 0, 0, 3]);
    expect(practiceStats(db).drills.wordchoice.weakest[0]).toMatchObject({ key: it0.key, label: it0.key, accuracy: 0 });
    await expect(answerUsage(db, "wordchoice", { id: it0.id, index: 0, choice: "なし" })).rejects.toThrow(/choices/);
  });

  it("keep to the options, and reopen from a saved drill", async () => {
    for (let seed = 1; seed <= 15; seed++) expect(await usageQuestion(db, "wordchoice", { seed, levels: [3], kinds: ["synonym"] })).toMatchObject({ level: 3, kind: "synonym" });
    const key = USAGE.soundword[3].key;
    expect((await usageQuestion(db, "soundword", { keys: [key] })).id).toBe(USAGE.soundword[3].id);
    expect(saveDrill(db, { name: "Partners", path: "/basics/wordchoice?levels=5&kinds=collocation" }).path).toContain("wordchoice");
    expect(saveDrill(db, { name: "Sounds", path: "/basics/soundwords" }).path).toBe("/basics/soundwords");
  });

  it("ask words you study first, then your level, and let a right answer rest", () => {
    const pool = USAGE.wordchoice, order = () => usageOrder(db, "wordchoice", pool, rng(4), 10 * 86_400_000).map((x) => x.it);
    const hard = pool.find((i) => i.level === 2)!, w = hard.words[0];
    db.prepare(`INSERT INTO dict_entries (id, common, data) VALUES (99000001, 1, '{}')`).run();
    db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (99000001, ?, 'kana', 1, 0)`).run(w.r);
    if (w.w !== w.r) db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (99000001, ?, 'kanji', 1, 0)`).run(w.w);
    // With N5 words left on the path, N5 comes first and the hardest last.
    db.prepare(`UPDATE dict_entries SET jlpt = 5 WHERE id = (SELECT min(id) FROM dict_entries)`).run();
    expect([order()[0].level, order().at(-1)!.level]).toEqual([5, 2]);
    addItem(db, "vocab", "99000001", { now: 1 });
    const mine = order().filter((i) => i.words.some((x) => x.w === w.w && x.r === w.r));
    expect(order().slice(0, mine.length)).toEqual(mine);
    for (const it of mine) db.prepare(`INSERT INTO practice_log (drill, key, correct, at) VALUES ('wordchoice', ?, 1, ?)`).run(it.key, 9 * 86_400_000);
    expect(order()[0].level).toBe(5);
  });
});
