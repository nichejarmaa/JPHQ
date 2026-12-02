// こそあど words and question words, each linked to its JMdict entry (looked up by spelling, so the
// meanings shown are the dictionary's, not hand-written).
import { json, type DB } from "../core/db.ts";
import { headword } from "../dict.ts";
import type { JmdictWord } from "../../shared/model.ts";

export const KOSOADO_ROWS = [
  { prefix: "こ", en: "near me (the speaker)" },
  { prefix: "そ", en: "near you (the listener)" },
  { prefix: "あ", en: "over there (away from both)" },
  { prefix: "ど", en: "which? (question)" },
];
// pos = the JMdict part of speech of the word meant (あの the pre-noun word, not the filler あの).
export const KOSOADO_COLUMNS = [
  { suffix: "れ", en: "thing (stands alone)", pos: "pn" },
  { suffix: "の", en: "this/that … (before a noun)", pos: "adj-pn" },
  { suffix: "こ", en: "place", pos: "pn" },
  { suffix: "ちら", en: "direction; polite “this one / this person”", pos: "pn" },
  { suffix: "んな", en: "this kind of … (before a noun)", pos: "adj-pn" },
];
// あそこ, not あこ: the one irregular cell.
const cell = (p: string, s: string) => (p === "あ" && s === "こ" ? "あそこ" : p + s);
export const QUESTION_WORDS: [string, string][] = [
  ["なに", "pn"], ["だれ", "pn"], ["どこ", "pn"], ["いつ", "pn"], ["どう", "adv"], ["どうして", "adv"], ["いくつ", "adv"], ["いくら", "adv"],
];

export interface RefWord { text: string; id: number | null; headword: string | null; gloss: string | null }

// The JMdict entry for a kana word: with the expected part of speech, where it is the main reading
// (この → 此の, not 九; どう → 如何, not 銅), then common, JLPT-listed, frequent.
export function lookupWord(db: DB, text: string, pos: string): RefWord {
  const r = db.prepare(
    `SELECT e.id, e.data FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
     WHERE f.text = ? AND f.kind = 'kana'
     ORDER BY instr(json_extract(e.data, '$.sense[0].partOfSpeech'), ?) = 0, f.position, e.common DESC, e.jlpt IS NULL, e.jlpt DESC,
              coalesce(e.freq_rank, 1e9) LIMIT 1`,
  ).get(text, `"${pos}"`) as { id: number; data: string } | undefined;
  if (!r) return { text, id: null, headword: null, gloss: null };
  const w = json<JmdictWord>(r.data);
  return { text, id: r.id, headword: headword(w), gloss: w.sense[0]?.gloss.slice(0, 3).map((g) => g.text).join(", ") ?? null };
}

export function reference(db: DB) {
  return {
    rows: KOSOADO_ROWS.map((r) => ({ ...r, words: KOSOADO_COLUMNS.map((c) => lookupWord(db, cell(r.prefix, c.suffix), c.pos)) })),
    columns: KOSOADO_COLUMNS.map(({ suffix, en }) => ({ suffix, en })),
    questions: QUESTION_WORDS.map(([q, pos]) => lookupWord(db, q, pos)),
  };
}
