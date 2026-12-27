// N5 grammar text for someone who can read kana but no kanji: plain labels, and furigana from the
// checked list (server/grammarReadings.ts). A wrong reading is worse than none, so these pin the
// ones that are easy to get wrong and make sure nothing in N5 is left uncovered or half matched.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { align, furigana, KANJI } from "../shared/furigana.ts";
import { detailReadings, grammarTexts, N5_ALL, readingsIn } from "../server/grammarReadings.ts";
import { grammarCardContent, grammarDetail, type GrammarData } from "../server/grammar.ts";
import { addItem } from "../server/srs.ts";
import { api } from "../server/api.ts";
import { fixtureDb } from "./fixture.ts";

const n5 = JSON.parse(readFileSync(join(import.meta.dirname, "..", "content", "grammar", "n5.json"), "utf8")) as GrammarData[];
/** The text as it is read: each kanji replaced by its furigana. */
const read = (t: string) => furigana(t, N5_ALL).map((p) => p.rt ?? p.text).join("");

describe("N5 readings", () => {
  it("line up with their words, in kana", () => {
    for (const [w, { r }] of Object.entries(N5_ALL)) {
      const p = align(w, r);
      expect(p, `${w} / ${r}`).not.toBeNull();
      for (const x of p!) if (x.rt && x.rt !== x.text) expect(x.rt, w).toMatch(/^[ぁ-ゖ]+$/);
    }
  });

  it("cover every kanji in every N5 lesson", () => {
    for (const g of n5) for (const t of grammarTexts(g)) for (const p of furigana(t, N5_ALL)) {
      expect(!p.rt && KANJI.test(p.text), `${g.id}: no reading for ${p.text} in “${t.slice(0, 60)}”`).toBe(false);
    }
    // Only the 中 lesson leaves a kanji bare: the suffix has two readings, both written beside it.
    const bare = n5.flatMap((g) => grammarTexts(g).flatMap((t) => furigana(t, N5_ALL).filter((p) => p.rt === p.text).map(() => g.id)));
    expect(new Set(bare)).toEqual(new Set(["n5-juu-chuu"]));
  });

  it.each([
    ["来る / 来て / 来た / 来ない / 来なかった / 来ます", "くる / きて / きた / こない / こなかった / きます"],
    ["行く → 行って, 行いて ✗", "いく → いって, いいて ✗"], ["東京にも大阪にも行った", "とうきょうにもおおさかにもいった"],
    ["帰る, 入る, 切る, 知る, 走る, 要る", "かえる, はいる, きる, しる, はしる, いる"], ["切る 'cut' and 着る 'wear'", "きる 'cut' and きる 'wear'"], ["駅に着く", "えきにつく"],
    ["何を, 何が, 何も, 何か", "なにを, なにが, なにも, なにか"], ["何ですか, 何でも, 何人, 何枚, 何本, 何時ごろ", "なんですか, なんでも, なんにん, なんまい, なんぼん, なんじごろ"],
    ["一人, 二人, 三人の学生, 百人", "ひとり, ふたり, さんにんのがくせい, ひゃくにん"], ["一本, 三本, 五本, 高い本", "いっぽん, さんぼん, ごほん, たかいほん"],
    ["一日中, 世界中, 会議中", "いちにちじゅう, せかいじゅう, かいぎちゅう"], ["一日に三回薬を飲みます", "いちにちにさんかいくすりをのみます"], ["七時ごろ起きます", "しちじごろおきます"],
    ["窓が開いている / 窓が開けてある", "まどがあいている / まどがあけてある"], ["雨が降って / 電車を降りる", "あめがふって / でんしゃをおりる"], ["出る / 出して", "でる / だして"],
    ["昨日買った本, 本を二冊買った", "きのうかったほん, ほんをにさつかった"], ["上手, 下手, 上がったり下がったり", "じょうず, へた, あがったりさがったり"], ["先生方, あの人", "せんせいがた, あのひと"],
    ["辞書形, 五段, 一段, 不規則", "じしょけい, ごだん, いちだん, ふきそく"],
  ])("%s", (text, kana) => { expect(read(text)).toBe(kana); });

  it("leave a compound that isn't listed bare rather than guess from its parts", () => {
    for (const w of ["人口", "本日", "食料品", "買物", "来年", "入学", "一人前"]) expect(furigana(w, N5_ALL), w).toEqual([{ text: w }]);
  });

  it("put furigana over the kanji only", () => {
    expect(furigana("好きな食べ物", N5_ALL).map((p) => [p.text, p.rt])).toEqual([["好", "す"], ["き", undefined], ["な", undefined], ["食", "た"], ["べ", undefined], ["物", "もの"]]);
  });
});

describe("N5 wording", () => {
  it("says things in English or kana before any grammar term in kanji", () => {
    for (const g of n5) for (const t of grammarTexts(g)) {
      expect(t, g.id).not.toMatch(/イA|ナA|V[ぁ-んな]|(?<![A-Za-z'])[NVS][0-9]?(?= ?\+|の|を|が)|普通形|丁寧形|疑問詞|丁寧語|Adj\b/);
      for (const term of ["五段", "一段", "不規則", "辞書形", "動詞の種類", "い形容詞", "な形容詞"]) {
        for (let i = t.indexOf(term); i >= 0; i = t.indexOf(term, i + 1)) expect(t[i - 1], `${g.id}: ${term} should follow its English name in brackets`).toBe("(");
      }
    }
    expect(n5.find((g) => g.id === "n5-verb-types")!.pattern).toMatch(/^Verb types/);
    expect(n5.find((g) => g.id === "n5-plain-form")!.pattern).toMatch(/^Plain form/);
  });
});

describe("furigana in the app", () => {
  const setup = () => {
    const db = fixtureDb();
    const ins = db.prepare(`INSERT INTO grammar_points (id, level, data, source_kind) VALUES (?, ?, ?, 'ai')`);
    n5.forEach((g, order) => ins.run(g.id, 5, JSON.stringify({ ...g, order })));
    ins.run("n4-x", 4, JSON.stringify({ id: "n4-x", level: 4, pattern: "食べ方", meaning: "way", formation: [], explanation: "食べる", similar: ["n5-plain-form"] }));
    return db;
  };
  const WORD = { id: "1358280", kanji: [{ common: true, text: "食べる", tags: [] }], kana: [{ common: true, text: "たべる", tags: [], appliesToKanji: ["*"] }],
    sense: [{ partOfSpeech: ["v1"], gloss: [{ lang: "eng", text: "to eat" }], field: [], misc: [], dialect: [] }] };

  it("marks the words you can already read, for the “unknown words only” setting", () => {
    const db = setup();
    db.prepare(`INSERT INTO dict_entries (id, common, data) VALUES (1358280, 1, ?)`).run(JSON.stringify(WORD));
    db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (1358280, '食べる', 'kanji', 1, 0)`).run();
    expect(readingsIn(db, 5, ["食べて, 飲んで"])).toEqual({ 食べ: { r: "たべ" }, 飲: { r: "の" } });
    addItem(db, "vocab", "1358280");
    expect(readingsIn(db, 5, ["食べて"]).食べ.known).toBeUndefined(); // only started
    db.exec(`UPDATE cards SET status = 'known'`);
    expect(readingsIn(db, 5, ["食べて, 飲んで"])).toEqual({ 食べ: { r: "たべ", known: true }, 飲: { r: "の" } });
  });

  it("reaches the page, the list and review cards, and leaves the text itself plain (MCP, vault, labels)", async () => {
    const db = setup(), app = api(db);
    const page = await (await app.request("/grammar/n5-te-form")).json() as GrammarData & { readings: Record<string, { r: string }> };
    expect(page.readings["来て"]).toEqual({ r: "きて" });
    expect(page.formation).toEqual(n5.find((g) => g.id === "n5-te-form")!.formation);
    expect(await (await app.request("/grammar/readings?level=5")).json()).toMatchObject({ 辞書形: { r: "じしょけい" }, 誰: { r: "だれ" } });
    expect(await (await app.request("/grammar/readings?level=4")).json()).toEqual({});
    expect(grammarCardContent(db, "n5-masu")!.readings["帰"]).toEqual({ r: "かえ" });
    expect(grammarDetail(db, "n5-masu")).not.toHaveProperty("readings");
  });

  it("gives other levels no unchecked readings, only the N5 points they link to", () => {
    const db = setup();
    expect(grammarCardContent(db, "n4-x")!.readings).toEqual({});
    const r = detailReadings(db, grammarDetail(db, "n4-x")!);
    expect(Object.keys(r).sort()).toEqual(["行", "辞書形", "食べ"].sort());
  });
});
