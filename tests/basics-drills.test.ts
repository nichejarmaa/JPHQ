// Particle slot selection and overlap notes (real kuromoji tokenizer), and the /api/basics routes
// end to end on the in-memory fixture: questions, server-side checking, practice_log, stats.
import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { tokenize } from "../server/reader.ts";
import { eligibleSlots, overlapNote, choicesFor, type Particle } from "../server/basics/particles.ts";
import { basicsRoutes } from "../server/routes/basics.ts";
import { rng } from "../server/basics/log.ts";
import { fixtureDb } from "./fixture.ts";

let db: DB;
function entry(id: number, kanji: string[], kana: string[], pos: string[], jlpt: number | null) {
  const w = {
    id: String(id), kanji: kanji.map((text) => ({ common: true, text, tags: [] })),
    kana: kana.map((text) => ({ common: true, text, tags: [], appliesToKanji: ["*"] })),
    sense: [{ partOfSpeech: pos, appliesToKanji: ["*"], appliesToKana: ["*"], misc: [], info: [], field: [], dialect: [], gloss: [{ text: "gloss" }] }],
  };
  db.prepare(`INSERT INTO dict_entries (id, common, data, jlpt) VALUES (?,1,?,?)`).run(id, JSON.stringify(w), jlpt);
  const f = db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,?,1,?)`);
  kanji.forEach((t, i) => f.run(id, t, "kanji", i));
  kana.forEach((t, i) => f.run(id, t, "kana", i));
}
beforeEach(() => {
  db = fixtureDb();
  entry(2001, ["私"], ["わたし"], ["pn"], 5);
  entry(2002, ["寿司"], ["すし"], ["n"], 4);
  entry(2003, ["食べる"], ["たべる"], ["v1", "vt"], 5);
  entry(2004, ["静か"], ["しずか"], ["adj-na"], 5);
  entry(2005, ["箸"], ["はし"], ["n"], 4);
  entry(2006, ["学校"], ["がっこう"], ["n"], 5);
  entry(2007, ["行く"], ["いく"], ["v5k-s", "vi"], 5);
  entry(2008, ["高い"], ["たかい"], ["adj-i"], 5);
  const s = db.prepare(`INSERT INTO sentences (id, jp, en) VALUES (?,?,?)`);
  s.run(1, "私は寿司を食べます。", "I eat sushi.");
  s.run(2, "私は学校へ行きます。", null);
  db.prepare(`INSERT INTO sentence_audio (sentence_id, audio_id, author, license) VALUES (1, 999, 'speaker', 'CC BY 4.0')`).run();
  const g = db.prepare(`INSERT INTO grammar_points (id, level, data, source_kind) VALUES (?,5,?,'ai')`);
  for (const [id, pattern] of [["n5-wa", "〜は"], ["n5-wo", "〜を"], ["n5-he", "〜へ"]]) g.run(id, JSON.stringify({ id, level: 5, pattern, meaning: "m", formation: [], explanation: "" }));
});

const slotsOf = async (jp: string, naAdj = new Set<number>([2004])) => {
  const tokens = (await tokenize(db, jp)).flatMap((s) => s.tokens);
  return eligibleSlots(tokens, naAdj).map((s) => ({ ...s, surface: tokens[s.index].surface, before: tokens.slice(0, s.index).map((t) => t.surface).join("") }));
};

describe("which particles are blanked", () => {
  it("only tokens kuromoji tags as particles: the は in はし never", async () => {
    const slots = await slotsOf("私ははしで寿司を食べます。");
    expect(slots.map((s) => [s.before, s.surface])).toEqual([["私", "は"], ["私ははし", "で"], ["私ははしで寿司", "を"]]);
  });
  it("skips particle clusters, adverbial に and the copula", async () => {
    expect((await slotsOf("学校には行かない。")).map((s) => s.surface)).toEqual([]);
    expect((await slotsOf("静かに食べてください。")).map((s) => s.surface)).toEqual([]);
    expect((await slotsOf("彼は学生ではない。")).map((s) => s.surface)).toEqual(["は"]);
  });
  it("か only as the sentence-final question marker", async () => {
    expect((await slotsOf("学校へ行きますか。")).map((s) => s.surface)).toEqual(["へ", "か"]);
  });
  it("records the next verb for overlap rules", async () => {
    const [he] = await slotsOf("学校へ行きます。");
    expect(he.nextVerb).toBe("行く");
  });
});

describe("overlap notes", () => {
  const ctx = (original: Particle, o: { nextVerb?: string; nextIsNoun?: boolean } = {}) => ({ original, nextVerb: o.nextVerb ?? null, nextIsNoun: o.nextIsNoun ?? false });
  it("は/が: also grammatical, different nuance", () => {
    expect(overlapNote(ctx("は"), "が")).toMatch(/^The original uses は; が can also be grammatical here with a different nuance/);
    expect(overlapNote(ctx("が"), "は")).toMatch(/^The original uses が; は can also/);
  });
  it("に/へ only with verbs of movement", () => {
    expect(overlapNote(ctx("へ", { nextVerb: "行く" }), "に")).toMatch(/different nuance/);
    expect(overlapNote(ctx("に", { nextVerb: "食べる" }), "へ")).toBeNull();
  });
  it("で/に with verbs like 生まれる", () => {
    expect(overlapNote(ctx("で", { nextVerb: "生まれる" }), "に")).toMatch(/different nuance/);
    expect(overlapNote(ctx("で", { nextVerb: "食べる" }), "に")).toBeNull();
  });
  it("と/や only between nouns", () => {
    expect(overlapNote(ctx("と", { nextIsNoun: true }), "や")).toMatch(/different nuance/);
    expect(overlapNote(ctx("と", { nextVerb: "行く" }), "や")).toBeNull();
  });
  it("no note for the original or unrelated particles", () => {
    expect(overlapNote(ctx("を"), "を")).toBeNull();
    expect(overlapNote(ctx("を"), "が")).toBeNull();
  });
  it("four distinct choices including the original and its key contrast", () => {
    const rand = rng(3);
    for (const p of ["は", "が", "を", "に", "で", "へ", "と", "も", "の", "から", "まで", "より", "や", "か"] as Particle[]) {
      const c = choicesFor({ index: 0, ...ctx(p, { nextIsNoun: true }) }, rand);
      expect(new Set(c).size).toBe(4);
      expect(c).toContain(p);
    }
    expect(choicesFor({ index: 0, ...ctx("は") }, rand)).toContain("が");
  });
});

describe("/api/basics", () => {
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await basicsRoutes(db).request(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() as any };
  };
  const log = () => db.prepare(`SELECT drill, key, correct, answer, expected FROM practice_log ORDER BY id`).all();

  it("particle question → answer is checked server-side and logged", async () => {
    const q = await call("GET", "/particles/question?seed=5&p=を");
    expect(q.status).toBe(200);
    expect(q.body.sentenceId).toBe(1);
    expect(q.body.tokens[q.body.index]).toEqual({ s: "", blank: true });
    expect(JSON.stringify(q.body.tokens)).not.toContain('"を"');
    expect(q.body.choices).toContain("を");
    expect(q.body.audio).toEqual({ id: 999, author: "speaker", license: "CC BY 4.0" });
    expect(q.body.en).toBe("I eat sushi.");

    const wrong = await call("POST", "/particles/answer", { sentenceId: 1, index: q.body.index, choice: "が", ms: 2000 });
    expect(wrong.body).toMatchObject({ correct: false, original: "を", note: null, grammar: { id: "n5-wo" } });
    const right = await call("POST", "/particles/answer", { sentenceId: 1, index: q.body.index, choice: "を" });
    expect(right.body.correct).toBe(true);
    expect(log()).toEqual([
      { drill: "particle", key: "を", correct: 0, answer: "が", expected: "を" },
      { drill: "particle", key: "を", correct: 1, answer: "を", expected: "を" },
    ]);
  });
  it("an overlapping choice is logged as not the original, with the note", async () => {
    const q = await call("GET", "/particles/question?seed=1&p=は");
    const r = await call("POST", "/particles/answer", { sentenceId: q.body.sentenceId, index: q.body.index, choice: "が" });
    expect(r.body.correct).toBe(false);
    expect(r.body.note).toMatch(/can also be grammatical/);
    expect(log()[0]).toMatchObject({ correct: 0, expected: "は (が also grammatical)" });
  });
  it("rejects answers for tokens that aren't drillable particles", async () => {
    expect((await call("POST", "/particles/answer", { sentenceId: 1, index: 0, choice: "は" })).status).toBe(400);
    expect((await call("POST", "/particles/answer", { sentenceId: 1, index: 1, choice: "x" })).status).toBe(400);
  });
  it("404 when no sentence has the particle", async () => {
    expect((await call("GET", "/particles/question?p=より")).status).toBe(404);
  });

  it("conjugation: question from the N5/N4 path, answer checked and logged per form and class", async () => {
    const q = await call("GET", "/conjugation/question?seed=2&wordId=2007&form=te");
    expect(q.body).toMatchObject({ wordId: 2007, form: "te", word: { text: "行く", reading: "いく" }, label: { ja: "て形" } });
    const a = await call("POST", "/conjugation/answer", { wordId: 2007, form: "te", answer: "itte", ms: 1500 });
    expect(a.body).toMatchObject({ correct: true, expected: "行って", expectedReading: "いって", group: "godan" });
    expect(a.body.explanation).toMatch(/行く is the one く verb/);
    const b = await call("POST", "/conjugation/answer", { wordId: 2007, form: "te", answer: "いいて" });
    expect(b.body.correct).toBe(false);
    expect(log()).toMatchObject([{ key: "te:godan", correct: 1 }, { key: "te:godan", correct: 0, expected: "いって" }]);

    const any = await call("GET", "/conjugation/question?seed=9&groups=i-adj");
    expect(any.body.wordId).toBe(2008);
    expect((await call("GET", "/conjugation/question?wordId=2008&form=potential")).status).toBe(400);
  });
  it("conjugation listening: a form that sounds the same counts as right", async () => {
    const q = await call("GET", "/conjugation/question?seed=4&mode=listen&wordId=2003&form=potential");
    expect(q.body.speak).toBe("たべられる");
    expect(q.body.choices.map((c: { form: string }) => c.form)).not.toContain("passive");
    const a = await call("POST", "/conjugation/answer", { wordId: 2003, form: "potential", mode: "listen", answer: "passive" });
    expect(a.body.correct).toBe(true);
    expect(log()[0]).toMatchObject({ key: "listen:potential", correct: 1 });
  });

  it("numbers: three modes, checked on the server", async () => {
    const read = await call("GET", "/numbers/question?seed=1&mode=read&category=counter:本");
    expect(read.body.written).toMatch(/本$/);
    expect(read.body.speak).toBeNull();
    const item = { category: "counter:本", n: 3 };
    expect((await call("POST", "/numbers/answer", { item, mode: "read", answer: "sanbon" })).body).toMatchObject({ correct: true, reading: "さんぼん" });
    expect((await call("POST", "/numbers/answer", { item, mode: "read", answer: "さんほん" })).body.correct).toBe(false);
    const listen = await call("GET", "/numbers/question?seed=1&mode=listen&category=date:day");
    expect(listen.body.written).toBeNull();
    expect(listen.body.speak).toBeTruthy();
    expect((await call("POST", "/numbers/answer", { item: { category: "date:day", n: 20 }, mode: "listen", answer: "２０" })).body.correct).toBe(true);
    expect((await call("POST", "/numbers/answer", { item: { category: "time:clock", n: 4, m: 30 }, mode: "kana", answer: "4時半" })).body.correct).toBe(true);
    expect((await call("GET", "/numbers/question?mode=listen&category=date:weekday")).status).toBe(400);
    expect(log().map((r: any) => r.key)).toEqual(["counter:本", "counter:本", "date:day", "time:clock"]);
  });

  it("stats: accuracy per key over 30 days and the weakest keys", async () => {
    const item = { category: "counter:本", n: 6 };
    for (const answer of ["ろっぽん", "ろくほん", "ろくほん", "ろくほん"]) await call("POST", "/numbers/answer", { item, mode: "read", answer });
    db.prepare(`INSERT INTO practice_log (drill, key, correct, at) VALUES ('numbers', 'counter:本', 1, ?)`).run(Date.now() - 40 * 86_400_000);
    const s = (await call("GET", "/stats")).body;
    expect(s.drills.numbers).toMatchObject({ n: 4, correct: 1, accuracy: 0.25 });
    expect(s.drills.numbers.weakest[0]).toMatchObject({ key: "counter:本", label: "Counter ～本", accuracy: 0.25 });
    expect(s.drills.particle.accuracy).toBeNull();
  });
  it("reference table links words to JMdict entries when present", async () => {
    const r = (await call("GET", "/reference")).body;
    expect(r.rows.map((x: any) => x.words.map((w: any) => w.text).join(""))).toEqual(["これこのこここちらこんな", "それそのそこそちらそんな", "あれあのあそこあちらあんな", "どれどのどこどちらどんな"]);
    expect(r.questions.map((q: any) => q.text)).toContain("どうして");
  });
});
