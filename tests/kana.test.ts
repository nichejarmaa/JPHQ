import { describe, it, expect, beforeEach } from "vitest";
import { fixtureDb, uid } from "./fixture.ts";
import type { DB } from "../server/db.ts";
import { api, checkRef } from "../server/api.ts";
import { queue, submitReview, itemCards } from "../server/srs.ts";
import { exampleWords, kanaProgress, kanaWords, STUDYABLE } from "../server/kana.ts";
import { KANA, kanaAnswerOk, kanaInfo } from "../shared/kana.ts";
import {
  distractors, homophones, looksAlike, soundsAlike, listeningOptions, wordAnswerOk, wordRomaji, couldContinue, gridRow, kanaUnits,
} from "../src/components/kana/logic.ts";

// Deterministic pseudo-random numbers so a failing case can be reproduced.
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

describe("kana romaji", () => {
  it("accepts Hepburn and the common alternatives", () => {
    expect(kanaAnswerOk("し", "shi")).toBe(true);
    expect(kanaAnswerOk("し", "si")).toBe(true);
    expect(kanaAnswerOk("し", " SHI ")).toBe(true);
    expect(kanaAnswerOk("し", "chi")).toBe(false);
    expect(kanaAnswerOk("ん", "n")).toBe(true);
    expect(kanaAnswerOk("ん", "nn")).toBe(true);
    expect(kanaAnswerOk("ン", "n'")).toBe(true);
    expect(kanaAnswerOk("ぢ", "ji")).toBe(true);
    expect(kanaAnswerOk("ぢ", "di")).toBe(true);
    expect(kanaAnswerOk("ヴ", "vu")).toBe(true);
    expect(kanaAnswerOk("ヴ", "bu")).toBe(false);
    expect(kanaAnswerOk("ー", "-")).toBe(true);
    expect(kanaAnswerOk("ティ", "ti")).toBe(true);
    expect(kanaAnswerOk("を", "o")).toBe(true);
  });

  it("only waits for Enter when a longer spelling is still possible", () => {
    expect(couldContinue("ん", "n")).toBe(true);   // "nn"
    expect(couldContinue("し", "shi")).toBe(false);
    expect(couldContinue("し", "si")).toBe(false);
  });

  it("lays out the gojūon grid by vowel", () => {
    expect(gridRow("hiragana", "basic", "y").map((k) => k?.kana ?? null)).toEqual(["や", null, "ゆ", null, "よ"]);
    expect(gridRow("katakana", "basic", "w").map((k) => k?.kana ?? null)).toEqual(["ワ", null, null, null, "ヲ"]);
  });
});

describe("listening distractors", () => {
  it("never repeat the answer, stay in the same script and never sound identical", () => {
    const rng = seeded(7);
    for (const k of STUDYABLE) {
      for (let t = 0; t < 5; t++) {
        const opts = distractors(k.kana, 3, rng);
        expect(opts).toHaveLength(3);
        expect(opts).not.toContain(k.kana);
        expect(new Set(opts).size).toBe(3);
        for (const o of opts) {
          const info = kanaInfo(o)!;
          expect(info.script).toBe(k.script);
          expect(homophones(info, k)).toBe(false);
        }
        const all = listeningOptions(k.kana, rng);
        expect(all).toContain(k.kana);
        expect(new Set(all).size).toBe(4);
      }
    }
  });

  it("prefer look-alikes and sound-alikes", () => {
    const rng = seeded(1);
    for (const k of ["シ", "ツ", "ソ", "ン", "ぬ", "め", "し", "ク"]) {
      for (let t = 0; t < 10; t++) {
        for (const o of distractors(k, 3, rng)) expect(looksAlike(o, k) || soundsAlike(kanaInfo(o)!, kanaInfo(k)!), `${o} for ${k}`).toBe(true);
      }
    }
    expect(distractors("わ", 3, rng)).toEqual(expect.arrayContaining(["れ", "ね"]));
    // ぢ and じ sound the same, so じ is never an option for ぢ (nor お for を).
    for (let t = 0; t < 20; t++) {
      expect(distractors("ぢ", 3, rng)).not.toContain("じ");
      expect(distractors("を", 3, rng)).not.toContain("お");
    }
  });
});

describe("reading whole words", () => {
  // Accepted for コーヒー: koohii, kōhī, ko-hi- and kana. Not accepted: kohi (long vowels matter), kouhii.
  it("handles ー as a repeated vowel, a macron or a hyphen", () => {
    for (const ok of ["koohii", "kōhī", "ko-hi-", "KOOHII", "コーヒー", "こーひー"]) expect(wordAnswerOk("コーヒー", ok)).toBe(true);
    for (const bad of ["kohi", "kouhii", "koohi", "", "kōhi"]) expect(wordAnswerOk("コーヒー", bad)).toBe(false);
    expect(wordRomaji("コーヒー")).toBe("kōhī");
  });

  it("handles small ッ, ャ and katakana-only combinations", () => {
    expect(wordAnswerOk("カップ", "kappu")).toBe(true);
    expect(wordAnswerOk("カップ", "kapu")).toBe(false);
    expect(wordAnswerOk("マッチ", "matchi")).toBe(true);
    expect(wordAnswerOk("マッチ", "macchi")).toBe(true);
    expect(wordAnswerOk("ジャム", "jamu")).toBe(true);
    expect(wordAnswerOk("ジャム", "jiyamu")).toBe(false);
    // wanakana would read "ti" as チ; Hepburn ティ is "ti".
    expect(wordAnswerOk("パーティー", "paatii")).toBe(true);
    expect(wordAnswerOk("パーティー", "pātī")).toBe(true);
    expect(wordAnswerOk("ファイル", "fairu")).toBe(true);
    expect(wordAnswerOk("ヴァイオリン", "vaiorin")).toBe(true);
    expect(kanaUnits("ヴァイオリン")).toEqual(["ヴァ", "イ", "オ", "リ", "ン"]);
    expect(wordAnswerOk("シンブン", "shimbun")).toBe(true);
    expect(wordAnswerOk("シンブン", "shinbun")).toBe(true);
    expect(wordRomaji("エレベーター")).toBe("erebētā");
  });

  it("reads hiragana words, including こんにちは", () => {
    expect(wordAnswerOk("こんにちは", "konnichiwa")).toBe(true);
    expect(wordAnswerOk("こんにちは", "konnichiha")).toBe(true);
    expect(wordRomaji("こんにちは")).toBe("konnichiwa");
    expect(wordAnswerOk("おとうさん", "otousan")).toBe(true);
    expect(wordAnswerOk("おとうさん", "otōsan")).toBe(true);
    expect(wordAnswerOk("おかあさん", "okāsan")).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------

const word = (id: number, kanji: string[], kana: string[], gloss: string, misc: string[] = []) => JSON.stringify({
  id: String(id),
  kanji: kanji.map((text) => ({ common: true, text, tags: [] })),
  kana: kana.map((text) => ({ common: true, text, tags: [], appliesToKanji: ["*"] })),
  sense: [{ partOfSpeech: ["n"], appliesToKanji: ["*"], appliesToKana: ["*"], misc, info: [], field: [], dialect: [], gloss: [{ text: gloss }] }],
});

function addWords(db: DB) {
  const entry = db.prepare(`INSERT INTO dict_entries (id, common, data, jlpt, freq_rank) VALUES (?,?,?,?,?)`);
  const form = db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,?,1,?)`);
  const add = (id: number, kanji: string[], kana: string[], gloss: string, jlpt: number | null, freq: number | null, misc: string[] = []) => {
    entry.run(id, 1, word(id, kanji, kana, gloss, misc), jlpt, freq);
    kanji.forEach((k, i) => form.run(id, k, "kanji", i));
    kana.forEach((k, i) => form.run(id, k, "kana", i));
  };
  add(2001, [], ["コーヒー"], "coffee", 5, 900);
  add(2002, [], ["テレビ"], "television", 5, 70);
  add(2003, [], ["コンピューター"], "computer", 4, 300);
  add(2004, [], ["シャツ"], "shirt", null, 2000);
  add(2005, ["煙草"], ["タバコ", "たばこ"], "tobacco", 5, 4000, ["uk"]);
  add(2006, ["珈琲"], ["コーヒー"], "coffee (kanji spelling)", null, null); // has kanji, not uk: excluded
  add(2007, [], ["ここ"], "here", 5, 50);
  add(2008, [], ["シャープ"], "sharp", null, null);
}

async function call(app: ReturnType<typeof api>, method: string, path: string, body?: unknown) {
  const res = await app.request(path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json() };
}

describe("kana study and drills", () => {
  let db: DB;
  beforeEach(() => { db = fixtureDb(); addWords(db); });

  it("checkRef accepts kana from the table only", () => {
    expect(() => checkRef(db, "kana", "シ")).not.toThrow();
    expect(() => checkRef(db, "kana", "きゃ")).not.toThrow();
    expect(() => checkRef(db, "kana", "x")).toThrow(/Unknown kana/);
    expect(() => checkRef(db, "kana", "漢")).toThrow();
  });

  it("POST /kana/study creates a reading and a listening card per kana", async () => {
    const app = api(db);
    const row = KANA.filter((k) => k.script === "hiragana" && k.group === "basic" && k.row === "k").map((k) => k.kana);
    const r = await call(app, "POST", "/kana/study", { kana: row });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ added: 5, total: 5 });
    expect(itemCards(db, "kana", "か").map((c) => c.dimension).sort()).toEqual(["kana_listening", "kana_reading"]);
    expect((await call(app, "POST", "/kana/study", { kana: ["か"] })).json.added).toBe(0); // idempotent
    expect((await call(app, "POST", "/kana/study", { kana: ["x"] })).status).toBe(400);
    expect((await call(app, "POST", "/kana/study", { kana: ["ー"] })).status).toBe(400);

    // The queue serves reading cards first; listening waits until reading was seen once.
    const q = queue(db, { limit: 50 });
    expect(q.cards.map((c) => c.dimension)).toEqual(Array(5).fill("kana_reading"));
    expect(q.cards.map((c) => c.ref).sort()).toEqual([...row].sort()); // shown shuffled
    submitReview(db, { id: uid(), cardId: q.cards.find((c) => c.ref === "か")!.id, rating: 3, reviewedAt: Date.now() });
    expect(queue(db, { limit: 50 }).cards.some((c) => c.dimension === "kana_listening" && c.ref === "か")).toBe(true);

    const p = kanaProgress(db);
    expect(p.kana["か"]).toMatchObject({ reading: "learning", listening: "new" });
    expect(p.groups.find((g) => g.script === "hiragana" && g.group === "basic")).toMatchObject({ total: 46, studying: 5 });
  });

  it("logs drill answers and reports accuracy and weak kana", async () => {
    const app = api(db);
    const r = await call(app, "POST", "/kana/log", { entries: [
      { drill: "kana", key: "シ", correct: false, answer: "tsu", expected: "shi", ms: 2100 },
      { drill: "kana", key: "シ", correct: true, answer: "shi", expected: "shi", ms: 900 },
      { drill: "kana", key: "ア", correct: true, answer: "a", expected: "a", ms: 500 },
      { drill: "kana_word", key: "2001", correct: true, answer: "koohii", expected: "kōhī", ms: 3000 },
    ] });
    expect(r.json).toEqual({ logged: 4 });
    expect((await call(app, "POST", "/kana/log", { drill: "nope", key: "a", correct: true })).status).toBe(400);
    const p = (await call(app, "GET", "/kana/progress")).json as ReturnType<typeof kanaProgress>;
    expect(p.kana["シ"].drill).toEqual({ n: 2, correct: 1, avgMs: 1500 });
    expect(p.weak.map((w) => w.kana)).toEqual(["シ"]);
    expect(p.words).toMatchObject({ n: 1, correct: 1 });
  });

  it("finds katakana words in JLPT/frequency order, solved words last", () => {
    const ids = kanaWords(db, { script: "katakana" }).map((w) => w.id);
    expect(ids).toEqual([2002, 2001, 2005, 2003, 2004, 2008]); // N5 by frequency, N4, then unlisted
    expect(kanaWords(db, { script: "katakana", level: 4 }).map((w) => w.text)).toEqual(["コンピューター"]);
    const ins = db.prepare(`INSERT INTO practice_log (drill, key, correct, at) VALUES ('kana_word', ?, 1, ?)`);
    ins.run("2002", Date.now()); ins.run("2002", Date.now());
    expect(kanaWords(db, { script: "katakana" }).map((w) => w.id).at(-1)).toBe(2002);
    expect(kanaWords(db, { script: "hiragana" }).map((w) => w.text)).toEqual(["ここ"]);
  });

  it("gives example words that start with (else contain) the kana", () => {
    expect(exampleWords(db, "シ", 3).map((w) => w.text)).toEqual(["シャツ", "シャープ"]);
    expect(exampleWords(db, "ー", 2).map((w) => w.text)).toEqual(["コーヒー", "コンピューター"]);
    expect(exampleWords(db, "ヒ", 2).map((w) => w.text)).toEqual(["コーヒー"]);
    expect(exampleWords(db, "x")).toEqual([]);
  });
});
