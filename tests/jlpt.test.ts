import { describe, it, expect, beforeEach } from "vitest";
import { openDb, type DB } from "../server/db.ts";
import { addItem } from "../server/srs.ts";
import {
  buildQuestions, createTest, getTest, answerQuestion, finishTest, history, readiness, kanaAlterations, validReadings, type Question,
} from "../server/jlpt.ts";

// A small N5-sized world: words with kanji, homophones, look-alikes, sentences and grammar points.
// Sentences here are written for the test only.
const KANJI: [string, string[], string[]][] = [
  ["学", ["ガク"], ["まな.ぶ"]], ["校", ["コウ"], []], ["先", ["セン"], ["さき"]], ["生", ["セイ", "ショウ"], ["い.きる", "う.まれる"]],
  ["天", ["テン"], ["あま"]], ["気", ["キ", "ケ"], []], ["電", ["デン"], []], ["話", ["ワ"], ["はな.す"]], ["転", ["テン"], ["ころ.がる"]],
  ["機", ["キ"], ["はた"]], ["時", ["ジ"], ["とき"]], ["間", ["カン", "ケン"], ["あいだ", "ま"]], ["食", ["ショク"], ["た.べる", "く.う"]],
  ["飲", ["イン"], ["の.む"]], ["新", ["シン"], ["あたら.しい"]], ["聞", ["ブン", "モン"], ["き.く"]], ["十", ["ジュウ", "ジッ"], ["とお"]],
  ["分", ["ブン", "フン"], ["わ.ける"]], ["雨", ["ウ"], ["あめ"]], ["飴", ["イ"], ["あめ"]], ["大", ["ダイ", "タイ"], ["おお"]],
  ["今", ["コン"], ["いま"]], ["日", ["ニチ"], ["ひ"]], ["本", ["ホン"], ["もと"]], ["持", ["ジ"], ["も.つ"]], ["待", ["タイ"], ["ま.つ"]],
  ["水", ["スイ"], ["みず"]], ["読", ["ドク"], ["よ.む"]], ["行", ["コウ"], ["い.く"]], ["見", ["ケン"], ["み.る"]], ["寝", ["シン"], ["ね.る"]],
  ["自", ["ジ", "シ"], ["みずか.ら"]], ["車", ["シャ"], ["くるま"]], ["飛", ["ヒ"], ["と.ぶ"]], ["漢", ["カン"], []], ["字", ["ジ"], ["あざ"]],
];

type W = { id: number; kanji: string[]; kana: string[]; gloss: string; pos: string[]; level: number | null; readings?: [string, string][] };
const WORDS: W[] = [
  { id: 1, kanji: ["学校"], kana: ["がっこう"], gloss: "school", pos: ["n"], level: 5, readings: [["学", "ガク"], ["校", "コウ"]] },
  { id: 2, kanji: ["先生"], kana: ["せんせい"], gloss: "teacher", pos: ["n"], level: 5, readings: [["先", "セン"], ["生", "セイ"]] },
  { id: 3, kanji: ["天気"], kana: ["てんき"], gloss: "weather", pos: ["n"], level: 5, readings: [["天", "テン"], ["気", "キ"]] },
  { id: 4, kanji: ["電話"], kana: ["でんわ"], gloss: "telephone", pos: ["n"], level: 5, readings: [["電", "デン"], ["話", "ワ"]] },
  { id: 5, kanji: ["時間"], kana: ["じかん"], gloss: "time; hours", pos: ["n"], level: 5, readings: [["時", "ジ"], ["間", "カン"]] },
  { id: 6, kanji: ["食べる"], kana: ["たべる"], gloss: "to eat", pos: ["v1", "vt"], level: 5, readings: [["食", "た.べる"]] },
  { id: 7, kanji: ["飲む"], kana: ["のむ"], gloss: "to drink", pos: ["v5m", "vt"], level: 5, readings: [["飲", "の.む"]] },
  { id: 8, kanji: ["新聞"], kana: ["しんぶん"], gloss: "newspaper", pos: ["n"], level: 5, readings: [["新", "シン"], ["聞", "ブン"]] },
  // Two valid readings: a shortened-vowel "distractor" of じゅうぶん would be correct.
  { id: 9, kanji: ["十分"], kana: ["じゅうぶん", "じゅぶん"], gloss: "enough; sufficient", pos: ["adj-na", "n"], level: 5, readings: [["十", "ジュウ"], ["分", "ブン"]] },
  { id: 10, kanji: ["雨"], kana: ["あめ"], gloss: "rain", pos: ["n"], level: 5, readings: [["雨", "あめ"]] },
  { id: 11, kanji: ["大学"], kana: ["だいがく"], gloss: "university", pos: ["n"], level: 5, readings: [["大", "ダイ"], ["学", "ガク"]] },
  { id: 12, kanji: ["水"], kana: ["みず"], gloss: "water", pos: ["n"], level: 5, readings: [["水", "みず"]] },
  { id: 13, kanji: ["本"], kana: ["ほん"], gloss: "book", pos: ["n"], level: 5, readings: [["本", "ホン"]] },
  { id: 14, kanji: ["読む"], kana: ["よむ"], gloss: "to read", pos: ["v5m", "vt"], level: 5, readings: [["読", "よ.む"]] },
  { id: 15, kanji: ["見る"], kana: ["みる"], gloss: "to see; to look", pos: ["v1", "vt"], level: 5, readings: [["見", "み.る"]] },
  { id: 16, kanji: ["持つ"], kana: ["もつ"], gloss: "to hold", pos: ["v5t", "vt"], level: 5, readings: [["持", "も.つ"]] },
  { id: 17, kanji: ["待つ"], kana: ["まつ"], gloss: "to wait", pos: ["v5t", "vt"], level: 5, readings: [["待", "ま.つ"]] },
  { id: 19, kanji: ["自転車"], kana: ["じてんしゃ"], gloss: "bicycle", pos: ["n"], level: 5, readings: [["自", "ジ"], ["転", "テン"], ["車", "シャ"]] },
  { id: 24, kanji: ["飛行機"], kana: ["ひこうき"], gloss: "aeroplane", pos: ["n"], level: 5, readings: [["飛", "ヒ"], ["行", "コウ"], ["機", "キ"]] },
  { id: 25, kanji: ["漢字"], kana: ["かんじ"], gloss: "kanji; Chinese character", pos: ["n"], level: 5, readings: [["漢", "カン"], ["字", "ジ"]] },
  { id: 18, kanji: ["今日"], kana: ["きょう"], gloss: "today", pos: ["n"], level: 5 },
  // Homophones outside the level list.
  { id: 20, kanji: ["転機"], kana: ["てんき"], gloss: "turning point", pos: ["n"], level: null, readings: [["転", "テン"], ["機", "キ"]] },
  { id: 21, kanji: ["飴"], kana: ["あめ"], gloss: "candy", pos: ["n"], level: null, readings: [["飴", "あめ"]] },
  { id: 22, kanji: ["電機"], kana: ["でんき"], gloss: "electrical machinery", pos: ["n"], level: null },
  { id: 23, kanji: ["今日"], kana: ["こんにち"], gloss: "these days; nowadays", pos: ["n"], level: null },
];

const SENTENCES: [number, string, string, [number, string][]][] = [
  [101, "学校に行きます。", "I go to school.", [[1, "学校"]]],
  [102, "先生は本を読みます。", "The teacher reads a book.", [[2, "先生"], [13, "本"]]],
  [103, "今日は天気がいいです。", "The weather is nice today.", [[3, "天気"], [18, "今日"]]],
  [104, "パンを食べた。", "I ate bread.", [[6, "食べた"]]],
  [105, "水を飲む。", "I drink water.", [[7, "飲む"], [12, "水"]]],
  [106, "電話をかけてください。", "Please make a phone call.", [[4, "電話"]]],
  [107, "雨が降っています。", "It is raining.", [[10, "雨"]]],
  [108, "新聞を読んでから大学に行く。", "I read the paper, then go to university.", [[8, "新聞"], [11, "大学"]]],
  [109, "寝る前に本を読む。", "I read before sleeping.", [[13, "本"], [14, "読む"]]],
  [110, "時間は十分ある。", "There is enough time.", [[5, "時間"], [9, "十分"]]],
  [111, "映画を見てもいいですか。", "May I watch the film?", [[15, "見て"]]],
  [112, "駅で友達を待つ。", "I wait for a friend at the station.", [[17, "待つ"]]],
];

const GRAMMAR = [
  { id: "n5-tekudasai", pattern: "〜てください", meaning: "please do", match: "[てで](?:ください|下さい)", examples: [106] },
  { id: "n5-teiru", pattern: "〜ている", meaning: "ongoing action or state", match: "[てで](?:いる|います|いた)", examples: [107] },
  { id: "n5-tekara", pattern: "〜てから", meaning: "after doing", match: "[てで]から", examples: [108] },
  { id: "n5-maeni", pattern: "〜まえに", meaning: "before doing", match: "[るうくすつぬむぶぐ](?:前|まえ)に", examples: [109] },
  { id: "n5-temoii", pattern: "〜てもいい", meaning: "may; it's OK to", match: "(?<!な)(?:て|[んい]で)も(?:いい|良い)", examples: [111] },
];

function jlptDb(withGrammar = true): DB {
  const db = openDb(":memory:");
  const k = db.prepare(`INSERT INTO kanji (literal, strokes, grade, freq, jlpt_old, radical, common_words, reuse, data) VALUES (?,?,?,?,?,?,?,?,?)`);
  KANJI.forEach(([lit, on, kun], i) => k.run(lit, 5, 1, i + 1, 4, 1, 1, 0, JSON.stringify({ meanings: [lit], on, kun, nanori: [] })));
  db.prepare(`INSERT INTO kanji_lookalikes (kanji, other) VALUES ('持','待')`).run();
  const e = db.prepare(`INSERT INTO dict_entries (id, common, data, jlpt, freq_rank) VALUES (?,?,?,?,?)`);
  const f = db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,?,?,?)`);
  const kw = db.prepare(`INSERT INTO kanji_words (kanji, entry_id, common, reading) VALUES (?,?,1,?)`);
  for (const w of WORDS) {
    const data = {
      id: String(w.id),
      kanji: w.kanji.map((text) => ({ common: true, text, tags: [] })),
      kana: w.kana.map((text) => ({ common: true, text, tags: [], appliesToKanji: ["*"] })),
      sense: [{ partOfSpeech: w.pos, appliesToKanji: ["*"], appliesToKana: ["*"], misc: [], info: [], field: [], dialect: [], gloss: w.gloss.split("; ").map((text) => ({ text })) }],
    };
    e.run(w.id, 1, JSON.stringify(data), w.level, w.id);
    w.kanji.forEach((t, i) => f.run(w.id, t, "kanji", 1, i));
    w.kana.forEach((t, i) => f.run(w.id, t, "kana", 1, i));
    const rd = new Map(w.readings ?? []);
    for (const ch of new Set([...w.kanji[0]].filter((c) => /[一-鿿]/.test(c)))) kw.run(ch, w.id, rd.get(ch) ?? null);
  }
  const s = db.prepare(`INSERT INTO sentences (id, jp, en) VALUES (?,?,?)`);
  const sw = db.prepare(`INSERT INTO sentence_words (sentence_id, entry_id, form) VALUES (?,?,?)`);
  for (const [id, jp, en, words] of SENTENCES) {
    s.run(id, jp, en);
    for (const [wid, form] of words) sw.run(id, wid, form);
  }
  if (withGrammar) {
    const g = db.prepare(`INSERT INTO grammar_points (id, level, data, source_kind) VALUES (?,?,?,?)`);
    const ge = db.prepare(`INSERT INTO grammar_examples (grammar_id, sentence_id) VALUES (?,?)`);
    for (const p of GRAMMAR) {
      g.run(p.id, 5, JSON.stringify({ ...p, formation: [], explanation: "" }), "ai");
      for (const sid of p.examples) ge.run(p.id, sid);
    }
  }
  return db;
}

const ALL = ["kanji_reading", "orthography", "context", "grammar"] as const;
const stored = (db: DB, id: number) =>
  (JSON.parse((db.prepare(`SELECT questions FROM practice_tests WHERE id = ?`).get(id) as { questions: string }).questions) as { items: Question[] }).items;
const entryKana = (db: DB, id: number) =>
  (JSON.parse((db.prepare(`SELECT data FROM dict_entries WHERE id = ?`).get(id) as { data: string }).data) as { kana: { text: string }[]; kanji: { text: string }[] });

let db: DB;
beforeEach(() => { db = jlptDb(); });

describe("question generators", () => {
  it("never offer a distractor equal to the correct answer (many seeds, all sections)", () => {
    let n = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { questions } = buildQuestions(db, { level: 5, sections: [...ALL], count: 12, seed });
      for (const q of questions) {
        n++;
        expect(q.choices).toHaveLength(4);
        expect(new Set(q.choices).size).toBe(4);
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(q.answer).toBeLessThan(4);
        q.choices.forEach((c, i) => { if (i !== q.answer) expect(c).not.toBe(q.choices[q.answer]); });
      }
    }
    expect(n).toBeGreaterThan(100);
  });

  it("kanji reading: distractors are never a valid reading of the spelling (any entry)", () => {
    let checked = 0;
    for (let seed = 1; seed <= 80; seed++) {
      for (const q of buildQuestions(db, { level: 5, sections: ["kanji_reading"], count: 10, seed }).questions) {
        if (q.ref.kind !== "vocab") continue;
        const w = entryKana(db, q.ref.id);
        const spelling = w.kanji[0].text;
        const valid = validReadings(db, spelling);
        const correct = q.choices[q.answer];
        // The sentence may inflect the word (食べる → 食べた): inflect every valid reading the same way.
        const R0 = w.kana[0].text;
        let p = 0;
        while (p < R0.length && R0[p] === correct[p]) p++;
        const inflect = (v: string) => (v.endsWith(R0.slice(p)) ? v.slice(0, v.length - (R0.length - p)) + correct.slice(p) : v);
        for (const [i, c] of q.choices.entries()) {
          if (i === q.answer) continue;
          for (const v of valid) {
            expect(c).not.toBe(inflect(v));
            expect(c).not.toBe(v);
          }
          checked++;
        }
        if (spelling === "十分") expect(q.choices).not.toContain("じゅぶん");
      }
    }
    expect(checked).toBeGreaterThan(30);
  });

  it("alterations produce only well-formed kana and include the long/short vowel slip", () => {
    const alts = kanaAlterations("じゅうぶん").map((a) => a.text);
    expect(alts).toContain("じゅぶん");     // which is why validReadings must filter it for 十分
    for (const a of kanaAlterations("がっこう")) expect(a.text).toMatch(/^[ぁ-ゖ]+$/);
    expect(kanaAlterations("がっこう").map((a) => a.text)).toContain("がこう");
  });

  it("orthography: distractors are never a spelling of the target entry", () => {
    let checked = 0;
    for (let seed = 1; seed <= 60; seed++) {
      for (const q of buildQuestions(db, { level: 5, sections: ["orthography"], count: 10, seed }).questions) {
        if (q.ref.kind !== "vocab") continue;
        const own = new Set(entryKana(db, q.ref.id).kanji.map((k) => k.text));
        q.choices.forEach((c, i) => { if (i !== q.answer) { expect(own.has(c)).toBe(false); checked++; } });
        // The prompt shows kana, never the answer's kanji.
        expect(q.parts.find((p) => p.mark === "underline")!.text).toMatch(/^[ぁ-ゖ]+$/);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("context: blanks the word, and no distractor appears in the sentence", () => {
    for (let seed = 1; seed <= 40; seed++) {
      for (const q of buildQuestions(db, { level: 5, sections: ["context"], count: 6, seed }).questions) {
        const sentence = q.parts.map((p) => p.text).join("");
        expect(q.parts.some((p) => p.mark === "blank")).toBe(true);
        q.choices.forEach((c, i) => { if (i !== q.answer) expect(sentence.includes(c)).toBe(false); });
      }
    }
  });

  it("grammar: the target pattern never matches a distractor filled into the blank", () => {
    let n = 0;
    for (let seed = 1; seed <= 30; seed++) {
      for (const q of buildQuestions(db, { level: 5, sections: ["grammar"], count: 5, seed }).questions) {
        const g = GRAMMAR.find((x) => q.ref.kind === "grammar" && x.id === q.ref.id)!;
        const blank = q.parts.findIndex((p) => p.mark === "blank");
        const before = q.parts.slice(0, blank).map((p) => p.text).join(""), after = q.parts.slice(blank + 1).map((p) => p.text).join("");
        expect(new RegExp(g.match).test(before + q.choices[q.answer] + after)).toBe(true);
        q.choices.forEach((c, i) => { if (i !== q.answer) expect(new RegExp(g.match).test(before + c + after)).toBe(false); });
        n++;
      }
    }
    expect(n).toBeGreaterThan(0);
  });

  it("handles a database with no grammar content", () => {
    const empty = jlptDb(false);
    const b = buildQuestions(empty, { level: 5, sections: ["context", "grammar"], count: 4, seed: 3 });
    expect(b.questions.every((q) => q.section === "context")).toBe(true);
    expect(b.notes.join(" ")).toMatch(/Grammar/);
    expect(() => createTest(empty, { level: 5, sections: ["grammar"], count: 4 })).toThrow(/No questions/);
  });

  it("is deterministic for a seed", () => {
    const a = buildQuestions(db, { level: 5, sections: [...ALL], count: 8, seed: 42 });
    const b = buildQuestions(db, { level: 5, sections: [...ALL], count: 8, seed: 42 });
    expect(JSON.stringify(b.questions)).toBe(JSON.stringify(a.questions));
  });

  it("weights toward words the learner is struggling with", () => {
    addItem(db, "vocab", "5"); // 時間: a new card counts as not yet known
    const ids = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const q = buildQuestions(db, { level: 5, sections: ["kanji_reading"], count: 1, seed }).questions[0];
      if (q?.ref.kind === "vocab") ids.add(q.ref.id);
    }
    expect(ids.size).toBeGreaterThan(1);
  });
});

describe("tests", () => {
  it("client payload hides answers and explanations until finished", () => {
    const t = createTest(db, { level: 5, sections: [...ALL], count: 8, seed: 7 });
    const text = JSON.stringify(t);
    expect(text).not.toMatch(/"answer"|"explain"|"choiceNotes"|"glosses"/);
    for (const q of t.questions) expect(Object.keys(q).sort()).toEqual(["choices", "chosen", "id", "instruction", "parts", "section"]);
    expect(JSON.stringify(getTest(db, t.id))).not.toMatch(/"answer"|"explain"/);
    expect(t.disclaimer).toMatch(/not official JLPT/);
  });

  it("scores per section, counts unanswered as wrong, and locks after finishing", () => {
    const t = createTest(db, { level: 5, sections: ["kanji_reading", "context"], count: 6, seed: 11 });
    const items = stored(db, t.id);
    // Correct on every kanji_reading question, wrong on the first context question, leave the rest blank.
    const ctx = items.filter((q) => q.section === "context");
    for (const q of items.filter((q) => q.section === "kanji_reading")) answerQuestion(db, t.id, { questionId: q.id, choice: q.answer, ms: 1200 });
    answerQuestion(db, t.id, { questionId: ctx[0].id, choice: (ctx[0].answer + 1) % 4, ms: 900 });
    const done = finishTest(db, t.id) as ReturnType<typeof finishTest> & { scores: { section: string; correct: number; total: number }[]; score: number };
    const kr = done.scores.find((s) => s.section === "kanji_reading")!;
    const cx = done.scores.find((s) => s.section === "context")!;
    expect(kr.correct).toBe(kr.total);
    expect(cx.correct).toBe(0);
    expect(done.score).toBeCloseTo(kr.total / items.length);
    const reviewed = (done as unknown as { questions: { answer: number; explain: { choiceNotes: unknown[]; source: string } }[] }).questions;
    expect(reviewed[0].answer).toBeTypeOf("number");
    expect(reviewed[0].explain.source).toMatch(/JMdict/);
    expect(() => answerQuestion(db, t.id, { questionId: items[0].id, choice: 0 })).toThrow(/finished/);
    expect(history(db)[0]).toMatchObject({ id: t.id, count: items.length });
  });

  it("rejects answers after the time limit", () => {
    const start = Date.now() - 120_000;
    const t = createTest(db, { level: 5, sections: ["context"], count: 2, timeLimit: 60, now: start, seed: 5 });
    expect(() => answerQuestion(db, t.id, { questionId: "q1", choice: 0 })).toThrow(/Time is up/);
    expect(() => answerQuestion(db, t.id, { questionId: "q1", choice: 0 }, start + 30_000)).not.toThrow();
  });
});

describe("readiness", () => {
  it("says 'not enough data' with no practice history, and never gives a scaled score", () => {
    const r = readiness(db, 5);
    expect(r.band).toBe("not enough data");
    expect(r.disclaimer).toMatch(/not an official JLPT scaled score/);
    expect(r.signals.map((s) => s.key)).toEqual(["vocab", "reading_retention", "kanji", "practice", "timed", "full_test", "grammar"]);
    expect(r.signals.find((s) => s.key === "practice")!.status).toBe("no data");
  });

  it("gives a band with reasons once there is enough practice", () => {
    for (let i = 0; i < 3; i++) {
      const t = createTest(db, { level: 5, sections: ["kanji_reading", "orthography", "context"], count: 10, seed: 100 + i, timeLimit: 600 });
      for (const q of stored(db, t.id)) answerQuestion(db, t.id, { questionId: q.id, choice: q.answer });
      finishTest(db, t.id);
    }
    const r = readiness(db, 5);
    expect(r.band).not.toBe("not enough data");
    // Perfect practice but no studied words: coverage holds it back, and the reason says so.
    expect(r.band).not.toBe("likely ready");
    expect(r.reasons.join(" ")).toMatch(/coverage/);
  });
});

describe("grammar distractor forms", () => {
  it("never builds a distractor from a pattern split around a slot", async () => {
    const { patternForm } = await import("../server/jlpt.ts");
    expect(patternForm("お〜になる (尊敬語)")).toBeNull();
    expect(patternForm("〜てから")).toBe("てから");
    expect(patternForm("〜ことにする")).toBe("ことにする");
    expect(patternForm("〜前に")).toBeNull();
  });
});
