// Japanese definitions from Japanese Wiktionary: gloss clean-up, pointers, matching blocks to JMdict
// entries (direct, through 「Xの漢字表記」, homonyms split or skipped), the import, and the word page
// (built in first, imported dictionaries after; nothing from a reference file without the table).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import type { DB } from "../server/db.ts";
import type { JmdictWord } from "../shared/model.ts";
import { buildWiktionary, cleanGloss, englishTerms, importWiktionary, pointerOf, posFits, readDump, toBlock, type RawEntry } from "../server/import/wiktionary.ts";
import { getWord, wiktionaryDefinitions, wordDetail } from "../server/dict.ts";
import { fixtureDb } from "./fixture.ts";

type Kana = [text: string, tags?: string[], appliesTo?: string[]];
const entry = (id: number, kanji: string[], kana: (string | Kana)[], gloss: string, pos = ["n"], misc: string[] = []): JmdictWord => ({
  id: String(id),
  kanji: kanji.map((text) => ({ text, common: true, tags: [] })),
  kana: kana.map((k) => (typeof k === "string" ? [k] as Kana : k)).map(([text, tags = [], appliesToKanji = ["*"]]) => ({ text, common: true, tags, appliesToKanji })),
  sense: [{ partOfSpeech: pos, appliesToKanji: ["*"], appliesToKana: ["*"], misc, info: [], field: [], dialect: [], gloss: [{ text: gloss }] }] as JmdictWord["sense"],
});

// Modelled on the real JMdict entries and Japanese Wiktionary pages.
const DICT = [
  entry(1206730, ["学校"], ["がっこう"], "school"),
  entry(1358280, ["食べる"], ["たべる"], "to eat", ["v1", "vt"]),
  entry(1257720, ["懸念"], ["けねん"], "worry; fear", ["n", "vs"]),
  entry(1237410, ["橋"], ["はし"], "bridge"),
  entry(1476410, ["箸"], ["はし"], "chopsticks"),
  entry(1581610, ["端"], ["はし"], "end; edge"),
  entry(1601080, ["端"], ["はた"], "edge; side"),
  entry(2575170, ["梯"], ["はし"], "ladder"),
  entry(1565560, ["嘴"], ["くちばし", "はし"], "beak; bill"),
  entry(1012840, [], ["やばい"], "dangerous; risky", ["adj-i"]),
  entry(1098390, [], ["バス"], "bus"),
  entry(2845312, [], ["バス"], "bath"),
  entry(2845314, [], ["バス"], "bass"),
  entry(2845315, [], ["バス"], "bass (fish; esp. black bass)"),
  entry(1582710, ["日本"], ["にほん", "にっぽん"], "Japan"),
];

const RAW: RawEntry[] = [
  { word: "学校", lang_code: "ja", pos: "noun", pos_title: "名詞", forms: [{ form: "がっこう", tags: ["transliteration"] }, { form: "學校", tags: ["kyūjitai"] }],
    senses: [{ glosses: ["何らかの教育が体系的に行われる組織又はその設備。学舎、まなびや。"] }, { glosses: ["授業。"] }] },
  // 食べる is only a pointer; the senses live on たべる, which names 食べる as its kanji spelling.
  { word: "食べる", lang_code: "ja", pos: "character", pos_title: "和語の漢字表記", forms: [{ form: "たべる", tags: ["transliteration"] }],
    senses: [{ glosses: ["たべるの漢字表記。"], form_of: [{ word: "たべる" }] }] },
  { word: "たべる", lang_code: "ja", pos: "verb", pos_title: "動詞", forms: [{ form: "食べる", tags: ["kanji"] }, { form: "たべない", tags: ["negative"] }],
    senses: [{ glosses: ["何かを、口から嚙んで飲み込む。食うの丁寧語"] }, { glosses: ["生計を立てる。くらす。"] }] },
  // A noun block with senses, and a サ変 verb block without.
  { word: "懸念", lang_code: "ja", pos: "noun", pos_title: "名詞", forms: [{ form: "けねん", tags: ["transliteration"] }], senses: [{ glosses: ["気になって不安に思うこと。"] }] },
  { word: "懸念", lang_code: "ja", pos: "verb", pos_title: "動詞", forms: [{ form: "懸念する", tags: ["conclusive"] }], senses: [{}] },
  // はし: one block per word, each naming its spelling; one names none (嘴).
  { word: "はし", lang_code: "ja", pos: "noun", pos_title: "名詞", forms: [{ form: "橋", tags: ["kanji"] }], senses: [{ glosses: ["川などの両岸を結ぶ構築物。"] }] },
  { word: "はし", lang_code: "ja", pos: "noun", pos_title: "名詞", forms: [{ form: "箸", tags: ["kanji"] }], senses: [{ glosses: ["食物を挟む二本の棒。"] }] },
  { word: "はし", lang_code: "ja", pos: "noun", pos_title: "名詞", senses: [{ glosses: ["鳥類のくちばし。"] }] },
  { word: "はし", lang_code: "ja", pos: "noun", pos_title: "名詞", forms: [{ form: "梯", tags: ["kanji"] }], senses: [{ glosses: ["はしご。"] }] },
  // 端 (a single kanji): senses marked with their reading; the unmarked one can't be placed.
  { word: "端", lang_code: "ja", pos: "noun", pos_title: "名詞",
    forms: ["タン", "はし", "は", "はた"].map((form) => ({ form, tags: ["transliteration"] })),
    senses: [{ glosses: ["（はし）全体の中で、中央から最も離れた位置。"] }, { glosses: ["（タン）始まり。"] }, { glosses: ["物のふち。"] }] },
  // やばい: an adjective, a noun homonym (thieves' cant) and a proper noun; JMdict has the adjective.
  { word: "やばい", lang_code: "ja", pos: "adj", pos_title: "形容詞", senses: [{ glosses: ["あやうい。あぶない。"] }] },
  { word: "やばい", lang_code: "ja", pos: "noun", pos_title: "名詞", senses: [{ glosses: ["看守。"] }] },
  { word: "やばい", lang_code: "ja", pos: "name", pos_title: "固有名詞", senses: [{ glosses: ["大阪の方面。"] }] },
  // バス: homonyms told apart by their English translations; two blocks both say "bass".
  { word: "バス", lang_code: "ja", pos: "noun", pos_title: "名詞", senses: [{ glosses: ["多くの人を運ぶ自動車。"] }], translations: [{ lang_code: "en", word: "bus" }] },
  { word: "バス", lang_code: "ja", pos: "noun", pos_title: "名詞", senses: [{ glosses: ["浴室。"] }], translations: [{ lang_code: "en", word: "bath" }, { lang_code: "de", word: "Bad" }] },
  { word: "バス", lang_code: "ja", pos: "noun", pos_title: "名詞", senses: [{ glosses: ["男声の低音域パート。"] }], translations: [{ lang_code: "en", word: "bass" }] },
  { word: "バス", lang_code: "ja", pos: "noun", pos_title: "名詞", senses: [{ glosses: ["スズキ目の魚。"] }], translations: [{ lang_code: "en", word: "bass" }] },
  // 日本: a proper noun in JMdict ("Japan"), so the proper-noun block comes first.
  { word: "日本", lang_code: "ja", pos: "noun", pos_title: "名詞", forms: [{ form: "にほん", tags: ["transliteration"] }], senses: [{ glosses: ["位相空間のある性質。"] }] },
  { word: "日本", lang_code: "ja", pos: "name", pos_title: "固有名詞", forms: [{ form: "にほん", tags: ["transliteration"] }, { form: "にっぽん", tags: ["transliteration"] }],
    senses: [{ glosses: ["(にっぽん、にほん) 極東の島々。およびその国。"] }, { glosses: ["(にっぽん、にほん) 極東の島々。およびその国。", "(狭義) 列島の呼称。"] }] },
];

const match = () => {
  const m = buildWiktionary(RAW.map(toBlock), DICT);
  return (id: number) => m(DICT.find((w) => w.id === String(id))!);
};

describe("Wiktionary glosses", () => {
  it("strips wiki leftovers, footnotes and dates, and cuts long glosses at a sentence end", () => {
    expect(cleanGloss("地下の水脈まで穿った穴。井戸。[720年～]")).toBe("地下の水脈まで穿った穴。井戸。");
    expect(cleanGloss("オートバイの通称。^([要出典])")).toBe("オートバイの通称。");
    expect(cleanGloss("[うら|浦]]、入り江。")).toBe("浦、入り江。");
    expect(cleanGloss("[[方程式]]が成り立つ値。。")).toBe("方程式が成り立つ値。");
    expect(cleanGloss("'''強調'''する。 <ref>x</ref>")).toBe("強調する。 x");
    const long = `${"あ".repeat(100)}。${"い".repeat(100)}。`;
    expect(cleanGloss(long)).toBe(`${"あ".repeat(100)}。`);
    expect(cleanGloss("う".repeat(200))).toHaveLength(160);
  });

  it("recognises pointers to another page", () => {
    expect(pointerOf("たべるの漢字表記。")).toBe("たべる");
    expect(pointerOf("「なにもの」の漢字表記。")).toBe("なにもの");
    expect(pointerOf("かな（カナ）の漢字表記。")).toBe("かな");
    expect(pointerOf("珪素を参照。")).toBe("珪素");
    expect(pointerOf("おゆ 参照。")).toBe("おゆ");
    expect(pointerOf("「ドーナツ」の表記ゆれ。")).toBe("ドーナツ");
    expect(pointerOf("ふうふうの異表記。")).toBe("ふうふう");
    expect(pointerOf("弁当の略。")).toBeNull(); // an abbreviation is a definition
    expect(pointerOf("気になって不安に思うこと。")).toBeNull();
  });

  it("shows a repeated parent sense once, and takes reading marks off", () => {
    const b = toBlock(RAW.find((r) => r.word === "日本" && r.pos === "name")!);
    expect(b.readings).toEqual(["にほん", "にっぽん"]);
    expect(b.senses.map((s) => [s.text, s.readings])).toEqual([
      ["極東の島々。およびその国。", ["にっぽん", "にほん"]],
      ["(狭義) 列島の呼称。", null],
    ]);
    expect(englishTerms("to eat; to have (a meal), the bus")).toEqual(["eat", "have", "bus"]);
  });

  it("fits parts of speech", () => {
    expect(posFits("verb", ["n", "vs"])).toBe(true); // 懸念する
    expect(posFits("verb", ["n"])).toBe(false);
    expect(posFits("noun", ["adj-i"])).toBe(false);
    expect(posFits("adj", ["adj-i"])).toBe(true);
    expect(posFits("phrase", ["v5k"])).toBe(true);
  });
});

describe("matching Wiktionary to JMdict", () => {
  const m = match();

  it("matches a kanji page by spelling and reading", () => {
    expect(m(1206730)).toMatchObject({ page: "学校", reading: "がっこう", pos: "名詞", glosses: ["何らかの教育が体系的に行われる組織又はその設備。学舎、まなびや。", "授業。"] });
    expect(m(1257720)).toMatchObject({ page: "懸念", pos: "名詞", glosses: ["気になって不安に思うこと。"] }); // the empty verb block adds nothing
  });

  it("follows 「Xの漢字表記」 to the kana page that names the spelling", () => {
    expect(m(1358280)).toMatchObject({ page: "たべる", reading: "たべる", pos: "動詞", rule: "kanji-pointer", glosses: ["何かを、口から嚙んで飲み込む。食うの丁寧語", "生計を立てる。くらす。"] });
  });

  it("splits a kana page's homonyms by the spelling each block names", () => {
    expect(m(1237410)?.glosses).toEqual(["川などの両岸を結ぶ構築物。"]);
    expect(m(1476410)?.glosses).toEqual(["食物を挟む二本の棒。"]);
    expect(m(2575170)?.glosses).toEqual(["はしご。"]);
  });

  it("keeps only the senses marked with the reading, and skips what it can't place", () => {
    expect(m(1581610)?.glosses).toEqual(["全体の中で、中央から最も離れた位置。"]); // not （タン）, not the unmarked one
    // くちばし has no page; the はし block without a spelling could be any of five words: none.
    expect(m(1565560)).toBeNull();
  });

  it("uses the block whose part of speech fits, and a proper noun's own block first", () => {
    expect(m(1012840)).toMatchObject({ pos: "形容詞", glosses: ["あやうい。あぶない。"] });
    expect(m(1582710)).toMatchObject({ pos: "固有名詞", glosses: ["極東の島々。およびその国。", "(狭義) 列島の呼称。"] });
  });

  it("tells homonyms apart by English translations, and skips them when two say the same", () => {
    expect(m(1098390)?.glosses).toEqual(["多くの人を運ぶ自動車。"]);
    expect(m(2845312)?.glosses).toEqual(["浴室。"]);
    expect(m(2845314)).toBeNull();
    expect(m(2845315)).toBeNull();
  });
});

describe("Wiktionary import and the word page", () => {
  let db: DB;
  let raw: string;
  beforeEach(() => {
    db = fixtureDb();
    raw = mkdtempSync(join(tmpdir(), "jhq-wikt-"));
    // The dump holds other languages too: only "ja" lines are read.
    const lines = [
      { word: "school", lang_code: "en", pos: "noun", senses: [{ glosses: ["学校。"] }] },
      { word: "火山", lang_code: "ja", pos: "noun", pos_title: "名詞", forms: [{ form: "かざん", tags: ["transliteration"] }],
        senses: [{ glosses: ["地下のマグマが地表に噴出してできた山。"] }, { glosses: ["噴火する山。"] }] },
      { word: "山", lang_code: "ja", pos: "character", pos_title: "和語の漢字表記", forms: [{ form: "やま", tags: ["transliteration"] }],
        senses: [{ glosses: ["やまの漢字表記。"], form_of: [{ word: "やま" }] }] },
      { word: "やま", lang_code: "ja", pos: "noun", pos_title: "名詞", forms: [{ form: "山", tags: ["kanji"] }], senses: [{ glosses: ["周囲より著しく高く盛り上がった地形。"] }] },
    ];
    writeFileSync(join(raw, "jawiktionary.jsonl.gz"), gzipSync(lines.map((l) => JSON.stringify(l)).join("\n") + "\n"));
    writeFileSync(join(raw, "jawiktionary.json"), JSON.stringify({ dumpDate: "2026-11-01" }));
    const words = (db.prepare(`SELECT data FROM dict_entries`).all() as { data: string }[]).map((r) => JSON.parse(r.data) as JmdictWord);
    importWiktionary(db, raw, words, () => {});
  });
  afterEach(() => rmSync(raw, { recursive: true, force: true }));

  it("reads only the Japanese lines of the dump", () => {
    expect(readDump(join(raw, "jawiktionary.jsonl.gz")).map((b) => b.page)).toEqual(["火山", "山", "やま"]);
  });

  it("stores the matched definitions with their page, and a source row with the licence", () => {
    expect(db.prepare(`SELECT entry_id, reading, pos, page, glosses FROM wikt_ja ORDER BY entry_id`).all()).toEqual([
      { entry_id: 1000001, reading: "やま", pos: "名詞", page: "やま", glosses: JSON.stringify(["周囲より著しく高く盛り上がった地形。"]) },
      { entry_id: 1193910, reading: "かざん", pos: "名詞", page: "火山", glosses: JSON.stringify(["地下のマグマが地表に噴出してできた山。", "噴火する山。"]) },
    ]);
    expect(db.prepare(`SELECT kind, version, url, license FROM sources WHERE id = 'wiktionary-ja'`).get()).toEqual({
      kind: "dataset", version: "dump 2026-11-01", url: "https://ja.wiktionary.org/",
      license: expect.stringContaining("CC BY-SA 4.0 — Wiktionary contributors (日本語版ウィクショナリー)"),
    });
  });

  it("puts them first in the word's Japanese definitions, credited and linked, before imported dictionaries", () => {
    const { lastInsertRowid } = db.prepare(`INSERT INTO user_dictionaries (title, target_language, imported_at) VALUES ('大辞林', 'ja', 0)`).run();
    db.prepare(`INSERT INTO user_dict_terms (dict_id, term, reading, definitions, score) VALUES (?, '火山', 'かざん', ?, 0)`)
      .run(Number(lastInsertRowid), JSON.stringify(["マグマが噴出してできた山。"]));
    const w = getWord(db, 1193910)!;
    const defs = wordDetail(db, 1193910, w.word, w.common).userDefinitions;
    expect(defs).toEqual([
      {
        dictionary: "ウィクショナリー日本語版 · 名詞", dictionaryId: null, language: "ja", reading: "かざん",
        definitions: ["① 地下のマグマが地表に噴出してできた山。", "② 噴火する山。"],
        credit: "ウィクショナリー「火山」より (CC BY-SA 4.0, Wiktionary contributors)",
        url: "https://ja.wiktionary.org/wiki/%E7%81%AB%E5%B1%B1",
      },
      { dictionary: "大辞林", dictionaryId: Number(lastInsertRowid), language: "ja", reading: "かざん", definitions: ["マグマが噴出してできた山。"] },
    ]);
    // One sense: no number.
    expect(wiktionaryDefinitions(db, 1000001)[0].definitions).toEqual(["周囲より著しく高く盛り上がった地形。"]);
    expect(wiktionaryDefinitions(db, 1000002)).toEqual([]);
  });

  it("imports nothing, and keeps going, without the download", () => {
    rmSync(join(raw, "jawiktionary.jsonl.gz"));
    const words = (db.prepare(`SELECT data FROM dict_entries`).all() as { data: string }[]).map((r) => JSON.parse(r.data) as JmdictWord);
    const log: string[] = [];
    importWiktionary(db, raw, words, (s) => log.push(s));
    expect(db.prepare(`SELECT count(*) n FROM wikt_ja`).get()).toEqual({ n: 0 });
    expect(log[0]).toMatch(/No jawiktionary\.jsonl\.gz/);
  });

  it("treats a reference file built before the table as having no Japanese definitions", () => {
    const old = new DatabaseSync(":memory:") as unknown as DB;
    expect(wiktionaryDefinitions(old, 1193910)).toEqual([]);
    const fresh = fixtureDb();
    fresh.exec("DROP TABLE wikt_ja");
    const w = getWord(fresh, 1193910)!;
    expect(wordDetail(fresh, 1193910, w.word, w.common).userDefinitions).toEqual([]);
  });
});
