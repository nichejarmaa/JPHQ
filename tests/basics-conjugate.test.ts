// Conjugation engine: a table of known-correct forms for every verb class, every irregular and both
// adjective types, plus accepted variants and answers that must be rejected.
import { describe, it, expect } from "vitest";
import { FORMS, classOf, conjugate, explain, formsFor, groupOf, type ConjClass, type Form } from "../server/basics/conjugate.ts";
import { acceptedAnswers, checkAnswer, toConjWord } from "../server/basics/conjugation.ts";
import type { JmdictWord } from "../shared/model.ts";

type Table = Partial<Record<Form, string>>;
const V = (d: string, p: string, pn: string, pp: string, ppn: string, te: string, ta: string, nai: string, nakatta: string,
  potential: string, volitional: string, ba: string, passive: string, causative: string): Table =>
  ({ dict: d, polite: p, polite_neg: pn, polite_past: pp, polite_past_neg: ppn, te, ta, nai, nakatta, potential, volitional, ba, passive, causative });

const CASES: [string, ConjClass, Table][] = [
  // ichidan
  ["食べる", "v1", V("食べる", "食べます", "食べません", "食べました", "食べませんでした", "食べて", "食べた", "食べない", "食べなかった", "食べられる", "食べよう", "食べれば", "食べられる", "食べさせる")],
  ["みる", "v1", V("みる", "みます", "みません", "みました", "みませんでした", "みて", "みた", "みない", "みなかった", "みられる", "みよう", "みれば", "みられる", "みさせる")],
  ["起きる", "v1", V("起きる", "起きます", "起きません", "起きました", "起きませんでした", "起きて", "起きた", "起きない", "起きなかった", "起きられる", "起きよう", "起きれば", "起きられる", "起きさせる")],
  ["くれる", "v1-s", { dict: "くれる", polite: "くれます", polite_neg: "くれません", polite_past: "くれました", polite_past_neg: "くれませんでした", te: "くれて", ta: "くれた", nai: "くれない", nakatta: "くれなかった", ba: "くれれば" }],
  // godan, one per ending
  ["買う", "v5u", V("買う", "買います", "買いません", "買いました", "買いませんでした", "買って", "買った", "買わない", "買わなかった", "買える", "買おう", "買えば", "買われる", "買わせる")],
  ["書く", "v5k", V("書く", "書きます", "書きません", "書きました", "書きませんでした", "書いて", "書いた", "書かない", "書かなかった", "書ける", "書こう", "書けば", "書かれる", "書かせる")],
  ["泳ぐ", "v5g", V("泳ぐ", "泳ぎます", "泳ぎません", "泳ぎました", "泳ぎませんでした", "泳いで", "泳いだ", "泳がない", "泳がなかった", "泳げる", "泳ごう", "泳げば", "泳がれる", "泳がせる")],
  ["話す", "v5s", V("話す", "話します", "話しません", "話しました", "話しませんでした", "話して", "話した", "話さない", "話さなかった", "話せる", "話そう", "話せば", "話される", "話させる")],
  ["待つ", "v5t", V("待つ", "待ちます", "待ちません", "待ちました", "待ちませんでした", "待って", "待った", "待たない", "待たなかった", "待てる", "待とう", "待てば", "待たれる", "待たせる")],
  ["死ぬ", "v5n", V("死ぬ", "死にます", "死にません", "死にました", "死にませんでした", "死んで", "死んだ", "死なない", "死ななかった", "死ねる", "死のう", "死ねば", "死なれる", "死なせる")],
  ["遊ぶ", "v5b", V("遊ぶ", "遊びます", "遊びません", "遊びました", "遊びませんでした", "遊んで", "遊んだ", "遊ばない", "遊ばなかった", "遊べる", "遊ぼう", "遊べば", "遊ばれる", "遊ばせる")],
  ["読む", "v5m", V("読む", "読みます", "読みません", "読みました", "読みませんでした", "読んで", "読んだ", "読まない", "読まなかった", "読める", "読もう", "読めば", "読まれる", "読ませる")],
  ["帰る", "v5r", V("帰る", "帰ります", "帰りません", "帰りました", "帰りませんでした", "帰って", "帰った", "帰らない", "帰らなかった", "帰れる", "帰ろう", "帰れば", "帰られる", "帰らせる")],
  ["かえる", "v5r", V("かえる", "かえります", "かえりません", "かえりました", "かえりませんでした", "かえって", "かえった", "かえらない", "かえらなかった", "かえれる", "かえろう", "かえれば", "かえられる", "かえらせる")],
  // godan with exceptional forms
  ["行く", "v5k-s", V("行く", "行きます", "行きません", "行きました", "行きませんでした", "行って", "行った", "行かない", "行かなかった", "行ける", "行こう", "行けば", "行かれる", "行かせる")],
  ["いく", "v5k-s", V("いく", "いきます", "いきません", "いきました", "いきませんでした", "いって", "いった", "いかない", "いかなかった", "いける", "いこう", "いけば", "いかれる", "いかせる")],
  ["問う", "v5u-s", V("問う", "問います", "問いません", "問いました", "問いませんでした", "問うて", "問うた", "問わない", "問わなかった", "問える", "問おう", "問えば", "問われる", "問わせる")],
  ["ある", "v5r-i", { dict: "ある", polite: "あります", polite_neg: "ありません", polite_past: "ありました", polite_past_neg: "ありませんでした", te: "あって", ta: "あった", nai: "ない", nakatta: "なかった", volitional: "あろう", ba: "あれば" }],
  ["いらっしゃる", "v5aru", { dict: "いらっしゃる", polite: "いらっしゃいます", polite_neg: "いらっしゃいません", polite_past: "いらっしゃいました", polite_past_neg: "いらっしゃいませんでした", te: "いらっしゃって", ta: "いらっしゃった", nai: "いらっしゃらない", nakatta: "いらっしゃらなかった", ba: "いらっしゃれば" }],
  ["なさる", "v5aru", { polite: "なさいます", te: "なさって", nai: "なさらない" }],
  ["くださる", "v5aru", { polite: "くださいます", ta: "くださった" }],
  ["おっしゃる", "v5aru", { polite: "おっしゃいます", te: "おっしゃって" }],
  // する, する-nouns, 来る, ずる
  ["する", "vs-i", V("する", "します", "しません", "しました", "しませんでした", "して", "した", "しない", "しなかった", "できる", "しよう", "すれば", "される", "させる")],
  ["勉強", "vs", V("勉強する", "勉強します", "勉強しません", "勉強しました", "勉強しませんでした", "勉強して", "勉強した", "勉強しない", "勉強しなかった", "勉強できる", "勉強しよう", "勉強すれば", "勉強される", "勉強させる")],
  ["くる", "vk", V("くる", "きます", "きません", "きました", "きませんでした", "きて", "きた", "こない", "こなかった", "こられる", "こよう", "くれば", "こられる", "こさせる")],
  ["来る", "vk", V("来る", "来ます", "来ません", "来ました", "来ませんでした", "来て", "来た", "来ない", "来なかった", "来られる", "来よう", "来れば", "来られる", "来させる")],
  ["持って来る", "vk", { te: "持って来て", nai: "持って来ない" }],
  ["信ずる", "vz", V("信ずる", "信じます", "信じません", "信じました", "信じませんでした", "信じて", "信じた", "信じない", "信じなかった", "信じられる", "信じよう", "信ずれば", "信じられる", "信じさせる")],
  // adjectives
  ["高い", "adj-i", { dict: "高い", polite: "高いです", polite_neg: "高くないです", polite_past: "高かったです", polite_past_neg: "高くなかったです", te: "高くて", ta: "高かった", nai: "高くない", nakatta: "高くなかった", ba: "高ければ" }],
  ["良い", "adj-i", { nai: "良くない", ta: "良かった", te: "良くて", ba: "良ければ" }],
  ["いい", "adj-ix", { dict: "いい", polite: "いいです", polite_neg: "よくないです", polite_past: "よかったです", polite_past_neg: "よくなかったです", te: "よくて", ta: "よかった", nai: "よくない", nakatta: "よくなかった", ba: "よければ" }],
  ["かっこいい", "adj-ix", { nai: "かっこよくない", ta: "かっこよかった", te: "かっこよくて" }],
  ["静か", "adj-na", { dict: "静かだ", polite: "静かです", polite_neg: "静かじゃありません", polite_past: "静かでした", polite_past_neg: "静かじゃありませんでした", te: "静かで", ta: "静かだった", nai: "静かじゃない", nakatta: "静かじゃなかった", ba: "静かなら" }],
  ["ハンサム", "adj-na", { nai: "ハンサムじゃない", ta: "ハンサムだった" }],
];

describe("conjugation table", () => {
  for (const [dict, cls, table] of CASES) {
    for (const [form, expected] of Object.entries(table) as [Form, string][]) {
      it(`${dict} (${cls}) ${form} = ${expected}`, () => expect(conjugate(dict, cls, form)[0]).toBe(expected));
    }
  }
});

describe("accepted variants", () => {
  const has = (d: string, c: ConjClass, f: Form, v: string) => expect(conjugate(d, c, f)).toContain(v);
  it("ら抜き potential is accepted for ichidan and 来る", () => {
    has("食べる", "v1", "potential", "食べれる");
    has("くる", "vk", "potential", "これる");
  });
  it("する potential also in kanji", () => has("勉強", "vs", "potential", "勉強出来る"));
  it("ずる verbs accept classical and じる forms", () => {
    has("信ずる", "vz", "volitional", "信ぜよう");
    has("信ずる", "vz", "ba", "信じれば");
    has("信ずる", "vz", "passive", "信ぜられる");
  });
  it("adjective negatives in both styles", () => {
    has("高い", "adj-i", "polite_neg", "高くありません");
    has("高い", "adj-i", "polite_past_neg", "高くありませんでした");
    has("静か", "adj-na", "nai", "静かではない");
    has("静か", "adj-na", "polite_neg", "静かではありません");
    has("静か", "adj-na", "polite_neg", "静かじゃないです");
    has("静か", "adj-na", "ba", "静かであれば");
    has("静か", "adj-na", "dict", "静か");
  });
  it("いい's dictionary form accepts よい", () => has("いい", "adj-ix", "dict", "よい"));
  it("ある's negative may be written 無い", () => has("ある", "v5r-i", "nai", "無い"));
});

describe("wrong answers are never accepted", () => {
  const not = (d: string, c: ConjClass, f: Form, v: string) => expect(conjugate(d, c, f)).not.toContain(v);
  it.each([
    ["行く", "v5k-s", "te", "行いて"], ["行く", "v5k-s", "ta", "行いた"], ["ある", "v5r-i", "nai", "あらない"], ["問う", "v5u-s", "te", "問って"],
    ["いい", "adj-ix", "nai", "いくない"], ["いい", "adj-ix", "ta", "いかった"], ["くる", "vk", "nai", "くない"], ["する", "vs-i", "potential", "される"],
    ["帰る", "v5r", "nai", "帰ない"], ["買う", "v5u", "nai", "買あない"], ["書く", "v5k", "potential", "書かれる"], ["食べる", "v1", "volitional", "食べろう"],
  ] as [string, ConjClass, Form, string][])("%s %s %s ≠ %s", (d, c, f, v) => not(d, c, f, v));
});

describe("classes and forms", () => {
  it.each([
    [["v5k-s", "vi"], "v5k-s"], [["n", "vs", "vt"], "vs"], [["adj-na", "n"], "adj-na"], [["adj-i"], "adj-i"], [["vk", "vi"], "vk"],
    [["vs-i"], "vs-i"], [["v5r-i", "vi"], "v5r-i"], [["n"], null], [["n", "adj-no"], null], [["adj-pn"], null], [["vs-s", "vt"], null],
  ] as [string[], ConjClass | null][])("%j → %s", (pos, cls) => expect(classOf(pos)).toBe(cls));
  it("groups", () => {
    expect(groupOf("v5k-s")).toBe("godan");
    expect(groupOf("vz")).toBe("ichidan");
    expect(groupOf("vk")).toBe("irregular");
    expect(groupOf("adj-ix")).toBe("i-adj");
  });
  it("くれる is only asked in its everyday forms", () => expect(formsFor("v1-s")).not.toContain("causative"));
  it("adjectives have no potential, volitional, passive or causative", () => {
    for (const c of ["adj-i", "adj-na", "adj-ix"] as ConjClass[]) {
      for (const f of ["potential", "volitional", "passive", "causative"] as Form[]) {
        expect(formsFor(c)).not.toContain(f);
        expect(() => conjugate("高い", c, f)).toThrow();
      }
    }
  });
  it("every class conjugates every form it offers, and explains it", () => {
    const sample: Record<ConjClass, string> = {
      v1: "食べる", "v1-s": "くれる", v5u: "買う", v5k: "書く", v5g: "泳ぐ", v5s: "話す", v5t: "待つ", v5n: "死ぬ", v5b: "遊ぶ", v5m: "読む", v5r: "帰る",
      "v5k-s": "行く", "v5r-i": "ある", v5aru: "なさる", "v5u-s": "問う", "vs-i": "する", vs: "勉強", vk: "来る", vz: "信ずる",
      "adj-i": "高い", "adj-ix": "いい", "adj-na": "静か",
    };
    for (const [c, d] of Object.entries(sample) as [ConjClass, string][]) {
      for (const f of formsFor(c)) {
        expect(conjugate(d, c, f)[0].length).toBeGreaterThan(0);
        expect(explain(d, c, f)).toContain(conjugate(d, c, f)[0]);
      }
    }
    expect(FORMS.length).toBe(14);
  });
  it("rejects words that don't fit their class", () => {
    expect(() => conjugate("食べ", "v1", "te")).toThrow();
    expect(() => conjugate("書る", "v5k", "te")).toThrow();
  });
});

const word = (id: number, kanji: string[], kana: string[], pos: string[], kanaTags: string[][] = []): JmdictWord => ({
  id: String(id),
  kanji: kanji.map((text) => ({ common: true, text, tags: [] })),
  kana: kana.map((text, i) => ({ common: true, text, tags: kanaTags[i] ?? [], appliesToKanji: ["*"] })),
  sense: [{ partOfSpeech: pos, appliesToKanji: ["*"], appliesToKana: ["*"], misc: [], info: [], field: [], dialect: [], gloss: [{ text: "x" }] }],
});

describe("checking typed answers", () => {
  const iku = toConjWord(1578850, word(1578850, ["行く"], ["いく", "ゆく", "イク"], ["v5k-s", "vi"], [[], [], ["sk"]]))!;
  it("accepts kana, romaji, and the kanji spelling with okurigana", () => {
    expect(checkAnswer(iku, "te", "いって")).toBe(true);
    expect(checkAnswer(iku, "te", "itte")).toBe(true);
    expect(checkAnswer(iku, "te", "行って")).toBe(true);
    expect(checkAnswer(iku, "te", "ゆって")).toBe(true);   // the ゆく reading
    expect(checkAnswer(iku, "te", "イッテ")).toBe(true);   // katakana typed by mistake still reads the same
    expect(checkAnswer(iku, "te", "いいて")).toBe(false);
    expect(checkAnswer(iku, "te", "行いて")).toBe(false);
  });
  it("shows the headword's form and its reading", () => {
    expect(acceptedAnswers(iku, "nai")).toMatchObject({ main: "行かない", mainReading: "いかない" });
  });
  it("conjugates する nouns with する", () => {
    const w = toConjWord(1512670, word(1512670, ["勉強"], ["べんきょう"], ["n", "vs", "vt"]))!;
    expect(w.cls).toBe("vs");
    expect(checkAnswer(w, "polite", "benkyoushimasu")).toBe(true);
    expect(checkAnswer(w, "polite", "勉強します")).toBe(true);
  });
  it("katakana な-adjectives compare in either script", () => {
    const w = toConjWord(1, word(1, [], ["ハンサム"], ["adj-na", "n"]))!;
    expect(checkAnswer(w, "nai", "はんさむじゃない")).toBe(true);
    expect(checkAnswer(w, "nai", "ハンサムじゃない")).toBe(true);
  });
  it("skips words with no conjugation class", () => {
    expect(toConjWord(2, word(2, ["山"], ["やま"], ["n"]))).toBeNull();
  });
});
