// Exam sections (JFT-Basic, the SSW1 car mechanic exam): what you answered, finished mocks and which
// deck words are in your reviews. The questions themselves live in shared/exams/ and are marked by
// the page. Answers go to practice_log, so nothing here ever changes a review; finished mocks are
// settings rows (exam.result:<id>), which sync like saved drills do.
import type { DB } from "./core/db.ts";
import { tx } from "./core/db.ts";
import { createNote } from "./custom.ts";
import { studyWord } from "./learn.ts";
import { HttpError } from "./srs.ts";
import { WORDS, type AutoWord } from "../shared/exams/autoWords.ts";
import type { ExamId, ExamResult } from "../shared/exams/types.ts";

export const EXAM_DRILLS = ["auto_lesson", "auto_word", "auto_tf", "auto_pic", "auto_mock", "jft_vocab", "jft_expr", "jft_listen", "jft_read", "jft_mock"] as const;
export interface ExamAnswer { drill: (typeof EXAM_DRILLS)[number]; key: string; correct: boolean; ms?: number; at?: number }

export function logAnswers(db: DB, list: ExamAnswer[], now = Date.now()) {
  const ins = db.prepare(`INSERT INTO practice_log (drill, key, correct, ms, at) VALUES (?,?,?,?,?)`);
  tx(db, () => { for (const e of list) ins.run(e.drill, e.key, e.correct ? 1 : 0, e.ms ?? null, e.at ?? now); });
  return { logged: list.length };
}

/** Per question: how often it was answered, how often right, and whether the last answer was. */
export function examProgress(db: DB, exam: ExamId) {
  const rows = db.prepare(`SELECT drill, key, correct, at FROM practice_log WHERE drill LIKE ? ORDER BY at, id`).all(`${exam}%`) as { drill: string; key: string; correct: number; at: number }[];
  const out: Record<string, { n: number; right: number; last: boolean; at: number }> = {};
  for (const r of rows) {
    const k = r.drill === "auto_word" || r.drill === "auto_pic" ? `${r.drill}:${r.key}` : r.key;
    const e = (out[k] ??= { n: 0, right: 0, last: false, at: 0 });
    e.n++; e.right += r.correct; e.last = !!r.correct; e.at = r.at;
  }
  return out;
}

const PREFIX = "exam.result:";
export function saveResult(db: DB, r: ExamResult) {
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(PREFIX + r.id, JSON.stringify(r));
  return r;
}
export function examResults(db: DB, exam?: ExamId): ExamResult[] {
  return (db.prepare(`SELECT value FROM settings WHERE key LIKE '${PREFIX}%'`).all() as { value: string }[])
    .map((r) => JSON.parse(r.value) as ExamResult).filter((r) => !exam || r.exam === exam).sort((a, b) => b.at - a.at);
}

// ---------- Deck words in your reviews: only ever added when asked to ----------

// Words whose everyday dictionary meaning would mislead here (ブーツ, リレー, 遊び...), which become one of your own cards.
const OWN = new Set(["ブーツ", "リフト", "リレー", "バルブ", "遊び", "振れ", "シャシ", "ホイール", "ボルト", "溝", "整備", "端子", "スタータ", "ヘッドランプ", "異音", "規定値", "変形"]);

function dictEntry(db: DB, w: AutoWord): number | null {
  if (OWN.has(w.jp)) return null;
  const row = db.prepare(
    `SELECT e.id FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
     WHERE f.text = ? AND EXISTS (SELECT 1 FROM dict_forms k WHERE k.entry_id = e.id AND k.kind = 'kana' AND k.text = ?)
     ORDER BY e.common DESC, f.position, e.freq_rank IS NULL, e.freq_rank, e.id LIMIT 1`,
  ).get(w.jp, w.reading) as { id: number } | undefined;
  return row?.id ?? null;
}
const inReviews = (db: DB, w: AutoWord, entry: number | null) =>
  !!(entry && db.prepare(`SELECT 1 FROM items WHERE kind = 'vocab' AND ref = ?`).get(String(entry)))
  || !!db.prepare(`SELECT 1 FROM items WHERE kind = 'note' AND json_extract(notes, '$.front') = ?`).get(w.jp);

/** Ids of the deck words already in your reviews. */
export const addedWords = (db: DB) => WORDS.filter((w) => inReviews(db, w, dictEntry(db, w))).map((w) => w.id);

export function addDeckWords(db: DB, ids: string[], now = Date.now()) {
  const words = [...new Set(ids)].map((id) => {
    const w = WORDS.find((x) => x.id === id);
    if (!w) throw new HttpError(404, `No deck word ${id}`);
    return w;
  });
  let added = 0;
  tx(db, () => {
    words.forEach((w, i) => {
      const entry = dictEntry(db, w), at = now + i * 10; // spaced, so new cards come in deck order
      if (inReviews(db, w, entry)) return;
      added++;
      if (entry) studyWord(db, entry, { now: at });
      else createNote(db, { type: "basic", front: w.jp, back: [w.reading !== w.jp ? w.reading : "", w.en, `${w.ex} ${w.exEn}`].filter(Boolean).join("\n") }, at);
    });
  });
  return { added, words: addedWords(db) };
}
