// Writing: draw a kana or kanji stroke by stroke; each stroke is checked against KanjiVG's stroke
// paths (order, direction, rough place) in the browser (src/pages/Writing.tsx). The server picks
// what to write and logs the result. Kanji come from what you study (your kanji, then the kanji of
// your words), shown with their meaning, parts and a word you know that uses them. Characters you
// wrote cleanly lately come round less. Not SRS: nothing here changes your reviews.
import { json, type DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { KANA } from "../../shared/kana.ts";
import { partsOf } from "./lookalike.ts";
import { logPractice, rng } from "./log.ts";
import { levelSql } from "../pathWords.ts";

export const WRITING_SOURCES = ["hiragana", "katakana", "kanji"] as const;
export type WritingSource = (typeof WRITING_SOURCES)[number];

const strokes = (db: DB, ch: string) =>
  json<string[] | null>((db.prepare(`SELECT paths FROM kanji_strokes WHERE literal = ?`).get(ch) as { paths: string } | undefined)?.paths);

// Kanji to write: yours first (kanji items, then the kanji in your words), else the most frequent.
function kanjiPool(db: DB): string[] {
  const own = (db.prepare(`SELECT ref FROM items WHERE kind = 'kanji' ORDER BY created_at`).all() as { ref: string }[]).map((r) => r.ref);
  const inWords = (db.prepare(
    `SELECT DISTINCT kw.kanji FROM items i JOIN kanji_words kw ON kw.entry_id = CAST(i.ref AS INTEGER) WHERE i.kind = 'vocab'`,
  ).all() as { kanji: string }[]).map((r) => r.kanji);
  const pool = [...new Set([...own, ...inWords])];
  if (pool.length >= 5) return pool;
  return [...new Set([...pool, ...(db.prepare(`SELECT literal FROM kanji WHERE freq IS NOT NULL ORDER BY freq LIMIT 100`).all() as { literal: string }[]).map((r) => r.literal)])];
}

export function writingQuestion(db: DB, o: { seed?: number; source?: WritingSource; chars?: string[]; now?: number } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const now = o.now ?? Date.now();
  const source = o.source ?? "hiragana";
  let pool = o.chars?.length ? o.chars
    : source === "kanji" ? kanjiPool(db)
    : KANA.filter((k) => k.script === source && [...k.kana].length === 1 && k.kana !== "ー").map((k) => k.kana);
  pool = pool.filter((c) => strokes(db, c)?.length);
  if (!pool.length) throw new HttpError(404, "Nothing to write here yet");
  // Written cleanly in the last two weeks: to the back of the pool.
  const clean = new Set((db.prepare(`SELECT DISTINCT key FROM practice_log WHERE drill = 'writing' AND correct = 1 AND at >= ?`).all(now - 14 * 86_400_000) as { key: string }[]).map((r) => r.key));
  const fresh = pool.filter((c) => !clean.has(c));
  const from = fresh.length ? fresh : pool;
  // Kana and your own kanji in order of the pool's front (what you met first), with some spread.
  const ch = from[Math.floor(rand() * Math.min(from.length, source === "kanji" ? 12 : 10))];
  const kana = KANA.find((k) => k.kana === ch);
  const parts = kana ? null : partsOf(db, ch);
  const word = kana ? null : db.prepare(
    `SELECT json_extract(e.data, '$.kanji[0].text') text, json_extract(e.data, '$.kana[0].text') reading, json_extract(e.data, '$.sense[0].gloss[0].text') gloss,
            EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT)) mine
     FROM kanji_words kw JOIN dict_entries e ON e.id = kw.entry_id
     WHERE kw.kanji = ? AND e.common = 1 AND instr(json_extract(e.data, '$.kanji[0].text'), ?) > 0
     ORDER BY mine DESC, ${levelSql()} DESC NULLS LAST, e.freq_rank LIMIT 1`,
  ).get(ch, ch) as { text: string; reading: string; gloss: string } | undefined;
  return {
    seed, char: ch, source, paths: strokes(db, ch)!,
    romaji: kana?.romaji ?? null, parts, word: word ?? null,
    credit: "Stroke order: KanjiVG (CC BY-SA 3.0, Ulrich Apel)",
  };
}

export function answerWriting(db: DB, a: { char: string; mistakes: number; ms?: number }) {
  const paths = strokes(db, a.char);
  if (!paths) throw new HttpError(404, "Unknown character");
  const correct = a.mistakes === 0;
  logPractice(db, { drill: "writing", key: a.char, correct, answer: `${a.mistakes} mistake${a.mistakes === 1 ? "" : "s"}`, expected: `${paths.length} strokes`, ms: a.ms });
  return { correct, strokes: paths.length };
}
