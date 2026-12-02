// A tiny hand-made reference dataset in an in-memory database, so tests never touch data/jhq.db.
import { openDb, type DB } from "../server/db.ts";

const K = (literal: string, freq: number | null, meanings: string[], on: string[], kun: string[], commonWords = 0, reuse = 0) =>
  [literal, 4, 1, freq, 4, 1, commonWords, reuse, JSON.stringify({ meanings, on, kun, nanori: [] })] as const;

const word = (id: number, kanji: string[], kana: string[], gloss: string, common = true, kanaTags: string[] = []) => ({
  id: String(id),
  kanji: kanji.map((text) => ({ common, text, tags: [] })),
  kana: kana.map((text) => ({ common, text, tags: kanaTags, appliesToKanji: ["*"] })),
  sense: [{ partOfSpeech: ["n"], appliesToKanji: ["*"], appliesToKana: ["*"], misc: [], info: [], field: [], dialect: [], gloss: [{ text: gloss }] }],
});

export const WORDS = {
  kazan: word(1193910, ["火山"], ["かざん"], "volcano"),
  yama: word(1000001, ["山"], ["やま"], "mountain"),
  hi: word(1000002, ["火"], ["ひ"], "fire"),
  yasumi: word(1000003, ["休み"], ["やすみ"], "rest"),
  kyou: word(1579110, ["今日"], ["きょう"], "today", true, ["gikun"]),
  kaji: word(1000004, ["火事"], ["かじ"], "fire (conflagration)"),
};

export function fixtureDb(): DB {
  const db = openDb(":memory:");
  const now = new Date().toISOString();
  for (const id of ["jmdict", "kanjidic2", "kradfile", "unicode"]) {
    db.prepare(`INSERT INTO sources (id, name, kind, version, url, license, imported_at) VALUES (?,?,?,?,?,?,?)`)
      .run(id, id, "dataset", "test", "https://example.invalid", "CC BY-SA 4.0", now);
  }
  const ins = db.prepare(`INSERT INTO kanji (literal, strokes, grade, freq, jlpt_old, radical, common_words, reuse, data) VALUES (?,?,?,?,?,?,?,?,?)`);
  for (const k of [
    K("火", 574, ["fire"], ["カ"], ["ひ"], 3, 1),
    K("山", 131, ["mountain"], ["サン"], ["やま"], 2),
    K("木", 317, ["tree"], ["モク"], ["き"], 0, 2),
    K("休", 642, ["rest"], ["キュウ"], ["やす.む"], 1),
    K("本", 10, ["book"], ["ホン"], ["もと"], 0),
    K("事", 20, ["matter"], ["ジ"], ["こと"], 1),
    K("今", 49, ["now"], ["コン"], ["いま"], 1),
    K("日", 1, ["day"], ["ニチ"], ["ひ"], 1),
    K("炎", 900, ["flame"], ["エン"], ["ほのお"], 0),
    K("込", null, ["crowded"], [], ["こ.む"], 0),
  ]) ins.run(...k);
  const comp = db.prepare(`INSERT INTO kanji_components (kanji, component, role, source) VALUES (?,?,?,?)`);
  comp.run("休", "⺅", "element", "kradfile");
  comp.run("休", "木", "element", "kradfile");
  comp.run("本", "木", "element", "kradfile");
  comp.run("炎", "火", "element", "kradfile");

  const entry = db.prepare(`INSERT INTO dict_entries (id, common, data) VALUES (?,?,?)`);
  const form = db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,?,?,?)`);
  const kw = db.prepare(`INSERT INTO kanji_words (kanji, entry_id, common) VALUES (?,?,1)`);
  const fts = db.prepare(`INSERT INTO dict_gloss_fts (gloss, entry_id) VALUES (?,?)`);
  for (const w of Object.values(WORDS)) {
    const id = Number(w.id);
    entry.run(id, 1, JSON.stringify(w));
    w.kanji.forEach((k, i) => form.run(id, k.text, "kanji", 1, i));
    w.kana.forEach((k, i) => form.run(id, k.text, "kana", 1, i));
    fts.run(w.sense[0].gloss[0].text, id);
    for (const ch of new Set(w.kanji.flatMap((k) => [...k.text].filter((c) => /[一-鿿]/.test(c))))) kw.run(ch, id);
  }
  return db;
}

let n = 0;
export const uid = () => `test-review-${++n}-${Math.random().toString(36).slice(2)}`;
