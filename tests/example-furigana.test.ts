// Automatic furigana on Tatoeba examples (server/exampleFurigana.ts): readings that used to be wrong,
// words left bare because they can be read two ways, and the settings and cards around it.
import { describe, it, expect } from "vitest";
import { exampleFurigana } from "../server/exampleFurigana.ts";
import { grammarCardContent } from "../server/grammar.ts";
import { api } from "../server/api.ts";
import { addItem, itemCards } from "../server/srs.ts";
import { fixtureDb } from "./fixture.ts";

const db = fixtureDb();
const read = async (t: string) => (await exampleFurigana(db, t)).map((p) => (p.rt ? `${p.text}[${p.rt}]` : p.text)).join("");

describe("example furigana", () => {
  it.each([
    // settled by the words around it
    ["学校に行った。", "学校[がっこう]に行[い]った。"], ["会議を行った。", "会議[かいぎ]を行[おこな]った。"], ["もう行ってもいいですか。", "もう行[い]ってもいいですか。"],
    ["窓が開いている。", "窓[まど]が開[あ]いている。"], ["本を開いた。", "本[ほん]を開[ひら]いた。"],
    ["何を食べましたか。", "何[なに]を食[た]べましたか。"], ["何してるの？何読んでる？", "何[なに]してるの？何[なに]読[よ]んでる？"], ["これは何ですか。", "これは何[なん]ですか。"], ["何時に起きますか。", "何時[なんじ]に起[お]きますか。"],
    ["仕事の後で、食べた後で", "仕事[しごと]の後[あと]で、食[た]べた後[あと]で"], ["部屋の中にいる。", "部屋[へや]の中[なか]にいる。"],
    // the checked list wins over the tokenizer
    ["日本に来てから一人です。", "日本[にほん]に来[き]てから一人[ひとり]です。"], ["七時に起きて、二人で行く。", "七時[しちじ]に起[お]きて、二人[ふたり]で行[い]く。"], ["明日は一日中雨だ。", "明日[あした]は一日中[いちにちじゅう]雨[あめ]だ。"],
    // one-kanji words the tokenizer reads as the end of a compound
    ["日が当たらない。", "日[ひ]が当[あ]たらない。"], ["今すぐに他に", "今[いま]すぐに他[ほか]に"], ["コップを割る。割れた。", "コップを割[わ]る。割[わ]れた。"], ["服が破れた。", "服[ふく]が破[やぶ]れた。"], ["雪道で", "雪道[ゆきみち]で"], ["食べ物を買い物で", "食[た]べ物[もの]を買[か]い物[もの]で"],
  ])("%s", async (text, want) => { expect(await read(text)).toBe(want); });

  it.each(["何時か", "辛い", "止めて", "生", "三百本", "六本", "3本", "1人", "10分", "4日", "大汗", "十分", "分がある"])("leaves %s bare", async (w) => {
    expect((await exampleFurigana(db, w)).some((p) => p.rt && !/[ぁ-ん]/.test(p.text) && p.text !== "汗")).toBe(false);
  });

  it("never changes the text, and keeps counters that don't change", async () => {
    for (const t of ["彼は1日に8時間働く。\nそれで？", "５人で３回、20歳", "図書館は午前九時から午後八時までです。", "ABC！"]) {
      expect((await exampleFurigana(db, t)).map((p) => p.text).join("")).toBe(t);
    }
    expect(await read("５人で３回、20歳")).toBe("５人[にん]で３回[かい]、20歳[さい]");
  });

  it("is served in batches", async () => {
    const r = await api(db).request("/grammar/example-furigana", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texts: ["雨だ。", "水"] }) });
    expect(await r.json()).toEqual([[{ text: "雨", rt: "あめ" }, { text: "だ。" }], [{ text: "水", rt: "みず" }]]);
  });
});

describe("cards for lessons about a whole system", () => {
  it("ask about the title; other grammar cards still use a sentence, and the card itself is unchanged", () => {
    const d = fixtureDb();
    const ins = d.prepare(`INSERT INTO grammar_points (id, level, data, source_kind) VALUES (?, 5, ?, 'ai')`);
    const g = { level: 5, meaning: "m", formation: [], explanation: "e", match: "走った" };
    ins.run("n5-verb-types", JSON.stringify({ ...g, id: "n5-verb-types", pattern: "Verb types" }));
    ins.run("n5-ta-form", JSON.stringify({ ...g, id: "n5-ta-form", pattern: "〜た" }));
    d.prepare(`INSERT INTO sentences (id, jp, en) VALUES (1, '彼は走った。', 'He ran.')`).run();
    for (const id of ["n5-verb-types", "n5-ta-form"]) { d.prepare(`INSERT INTO grammar_examples (grammar_id, sentence_id) VALUES (?, 1)`).run(id); addItem(d, "grammar", id); }
    const before = JSON.stringify(itemCards(d, "grammar", "n5-verb-types"));
    expect(grammarCardContent(d, "n5-verb-types")!.example?.jp).toBe("彼は走った。");
    d.prepare(`UPDATE grammar_points SET data = json_set(data, '$.ask', 'title') WHERE id = 'n5-verb-types'`).run();
    expect(grammarCardContent(d, "n5-verb-types")).toMatchObject({ ask: "title", example: null });
    expect(grammarCardContent(d, "n5-ta-form")).toMatchObject({ ask: null, example: { jp: "彼は走った。" } });
    expect(JSON.stringify(itemCards(d, "grammar", "n5-verb-types"))).toBe(before);
  });
});
