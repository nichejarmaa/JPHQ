// Flash reading: deck building (kana strings, kanji and word pools, studied fallback) and answer checking.
import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { flashDeck, kanjiReadings, wordReadings } from "../server/flash.ts";
import { flashRoutes } from "../server/routes/flash.ts";
import { rng } from "../server/basics/log.ts";
import { studyKanji } from "../server/learn.ts";
import { answerOk } from "../src/pages/Flash.tsx";
import { fixtureDb } from "./fixture.ts";

let db: DB;
function entry(id: number, kanji: string, kana: string[], jlpt: number) {
  const w = {
    id: String(id), kanji: [{ common: true, text: kanji, tags: [] }],
    kana: kana.map((text) => ({ common: true, text, tags: [], appliesToKanji: ["*"] })),
    sense: [{ partOfSpeech: ["n"], appliesToKanji: ["*"], appliesToKana: ["*"], misc: [], info: [], field: [], dialect: [], gloss: [{ text: `gloss ${id}` }] }],
  };
  db.prepare(`INSERT INTO dict_entries (id, common, data, jlpt) VALUES (?,1,?,?)`).run(id, JSON.stringify(w), jlpt);
  db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,'kanji',1,0)`).run(id, kanji);
  kana.forEach((t, i) => db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,'kana',1,?)`).run(id, t, i));
  for (const ch of new Set([...kanji].filter((c) => /[一-鿿]/.test(c)))) db.prepare(`INSERT OR IGNORE INTO kanji_words (kanji, entry_id, common) VALUES (?,?,1)`).run(ch, id);
}
beforeEach(() => {
  db = fixtureDb();
  db.prepare(`INSERT OR REPLACE INTO kanji (literal, strokes, grade, freq, jlpt_old, radical, common_words, reuse, data) VALUES (?,9,2,?,4,1,1,0,?)`)
    .run("食", 328, JSON.stringify({ meanings: ["eat", "food"], on: ["ショク", "ジキ"], kun: ["く.う", "た.べる", "-く.らう"], nanori: [] }));
  db.prepare(`INSERT OR REPLACE INTO kanji (literal, strokes, grade, freq, jlpt_old, radical, common_words, reuse, data) VALUES (?,4,1,?,4,1,1,0,?)`)
    .run("日", 1, JSON.stringify({ meanings: ["day", "sun"], on: ["ニチ", "ジツ"], kun: ["ひ", "-び", "-か"], nanori: [] }));
  entry(9001, "食事", ["しょくじ"], 5);
  entry(9002, "日本", ["にほん", "にっぽん"], 5);
  entry(9003, "食べ物屋さん街", ["たべものやさんがい"], 5); // too long to flash
});

describe("readings", () => {
  it("kanji: on'yomi plus kun'yomi with okurigana", () => {
    const r = kanjiReadings({ meanings: [], on: ["ショク"], kun: ["た.べる", "-く.らう", "ひ"], nanori: [] });
    expect(r).toEqual(["ショク", "たべる", "ひ", "くらう"]);
  });
  it("words: readings that apply to the headword, without search-only forms", () => {
    const w = { id: "1", kanji: [{ common: true, text: "日本", tags: [] }, { common: false, text: "日夲", tags: [] }],
      kana: [{ common: true, text: "にほん", tags: [], appliesToKanji: ["*"] }, { common: true, text: "にっぽん", tags: [], appliesToKanji: ["日本"] },
        { common: false, text: "やまと", tags: [], appliesToKanji: ["日夲"] }, { common: false, text: "ニホン", tags: ["sk"], appliesToKanji: ["*"] }, { common: false, text: "じっぽん", tags: ["ok"], appliesToKanji: ["*"] }], sense: [] };
    expect(wordReadings(w as never, "日本")).toEqual(["にほん", "にっぽん"]);
  });
});

describe("flashDeck", () => {
  it("kana strings have the asked length in units, in the asked script, never starting with ん", () => {
    const { items } = flashDeck(db, { types: ["kana"], pool: "level", script: "katakana", length: 4, count: 200, rng: rng(7) });
    expect(items).toHaveLength(100);
    for (const x of items) {
      expect(x.text).toMatch(/^[ァ-ヺ]+$/);
      expect(x.text.startsWith("ン")).toBe(false);
      expect(x.readings).toEqual([x.text]);
      expect(x.key).toBe(`kana:${x.text}`);
    }
  });
  it("level pool: kanji from that level's words, words with kanji and at most five characters", () => {
    const { items } = flashDeck(db, { types: ["kanji", "word"], pool: "level", level: 5, count: 20, rng: rng(1) });
    const words = items.filter((x) => x.type === "word").map((x) => x.text).sort();
    expect(words).toEqual(["日本", "食事"]);
    const kanji = items.filter((x) => x.type === "kanji").map((x) => x.text).sort();
    expect(kanji).toEqual(expect.arrayContaining(["日", "食"]));
    expect(items.find((x) => x.text === "日本")!.readings).toEqual(["にほん", "にっぽん"]);
  });
  it("studied pool uses reviewed items and fills from the level when there are too few", () => {
    const none = flashDeck(db, { types: ["kanji"], pool: "studied", level: 5, count: 2, rng: rng(2) });
    expect(none.fellBack).toEqual(["kanji"]);
    expect(none.items.length).toBeGreaterThan(0);
    studyKanji(db, "食");
    db.prepare(`UPDATE cards SET state = 2`).run();
    const one = flashDeck(db, { types: ["kanji"], pool: "studied", count: 1, rng: rng(3) });
    expect(one.fellBack).toEqual([]);
    expect(one.items.map((x) => x.text)).toEqual(["食"]);
  });
});

describe("answers", () => {
  const kanji = { type: "kanji" as const, key: "kanji:食", text: "食", readings: ["ショク", "ジキ", "くう", "たべる"] };
  it("accepts any reading in romaji or kana, or the characters themselves", () => {
    expect(answerOk(kanji, "shoku")).toBe(true);
    expect(answerOk(kanji, "しょく")).toBe(true);
    expect(answerOk(kanji, "taberu")).toBe(true);
    expect(answerOk(kanji, "食")).toBe(true);
    expect(answerOk(kanji, "ta")).toBe(false);
    expect(answerOk(kanji, "")).toBe(false);
  });
  it("kana strings: romaji including ん before a vowel, and kana", () => {
    const k = (text: string) => ({ type: "kana" as const, key: `kana:${text}`, text, readings: [text] });
    expect(answerOk(k("かんい"), "kan'i")).toBe(true);
    expect(answerOk(k("きゃしゅ"), "kyashu")).toBe(true);
    expect(answerOk(k("シャチ"), "shachi")).toBe(true);
    expect(answerOk(k("シャチ"), "しゃち")).toBe(true);
    expect(answerOk(k("シャチ"), "syati")).toBe(true);
    expect(answerOk(k("ぬめ"), "neme")).toBe(false);
  });
});

describe("routes", () => {
  it("serves a deck and logs answers as drill 'flash'", async () => {
    const app = flashRoutes(db);
    const res = await app.request("/deck?types=kana,word&pool=level&level=5&length=2&count=4");
    const d = await res.json() as { items: { type: string }[] };
    expect(d.items.filter((x) => x.type === "kana")).toHaveLength(2);
    const post = await app.request("/log", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "kanji:食", correct: false, answer: "kuu", expected: "ショク", ms: 900 }) });
    expect(post.status).toBe(200);
    expect(db.prepare(`SELECT drill, key, correct FROM practice_log`).all()).toEqual([{ drill: "flash", key: "kanji:食", correct: 0 }]);
  });
});
