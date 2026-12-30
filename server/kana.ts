// Kana: study items (one per kana, with reading + listening cards), example words from JMdict,
// real words for reading drills, the drill log and per-kana progress.
import type { DB } from "./core/db.ts";
import { addItem, masteryMap, HttpError } from "./srs.ts";
import { headword, summarize, recordedSentences } from "./dict.ts";
import { wordAudioFor } from "./audio.ts";
import { unaskedKana } from "./kanaAsked.ts";
import { KANA, kanaInfo, type KanaGroup, type KanaScript } from "../shared/kana.ts";
import type { Dimension, JmdictWord, Mastery } from "../shared/model.ts";
import { ON_NO_LIST, atLevel, commonWord, fromLevel, levelSql } from "./pathWords.ts";

// ー only lengthens the vowel before it: it has no reading or sound of its own, so it is taught by the
// chart note and the word drills rather than as a card.
export const STUDYABLE = KANA.filter((k) => k.kana !== "ー");

// Adds each kana as an item with its reading and listening cards (listening waits until the
// reading card has been seen once; ぢ, づ, ヂ, ヅ and ヲ have none). Returns how many kana were new.
export function studyKana(db: DB, list: string[], now = Date.now()) {
  const unknown = list.filter((k) => !kanaInfo(k) || k === "ー");
  if (unknown.length) throw new HttpError(400, `Not a studyable kana: ${unknown.join(" ")}`);
  const exists = db.prepare(`SELECT 1 FROM items WHERE kind = 'kana' AND ref = ?`);
  let added = 0;
  // Same order as the chart, so new cards are introduced row by row.
  const order = new Map(STUDYABLE.map((k, i) => [k.kana, i]));
  for (const k of [...new Set(list)].sort((a, b) => order.get(a)! - order.get(b)!)) {
    if (!exists.get(k)) added++;
    addItem(db, "kana", k, { now });
  }
  return { added, total: new Set(list).size };
}

const KATA_ONLY = `NOT GLOB '*[^ァ-ヺー]*'`;
const HIRA_ONLY = `NOT GLOB '*[^ぁ-ゖー]*'`;
// The entry is written in kana: no kanji spelling, or JMdict says it is usually written in kana.
const WRITTEN_IN_KANA = `(NOT EXISTS (SELECT 1 FROM dict_forms k WHERE k.entry_id = e.id AND k.kind = 'kanji')
  OR json_extract(e.data, '$.sense[0].misc') LIKE '%"uk"%')`;
const PATH_ORDER = `${levelSql()} DESC NULLS LAST, e.freq_rank IS NULL, e.freq_rank, e.id`;

const exampleCache = new Map<string, ReturnType<typeof summarize>[]>();

// A few common words that start with the kana (else contain it), easiest first (Waller JLPT level,
// then Wikipedia frequency). Katakana gets words written in katakana; hiragana gets any word whose
// reading starts with it.
export function exampleWords(db: DB, kana: string, limit = 3) {
  const info = kanaInfo(kana);
  if (!info) return [];
  const key = `${kana}:${limit}`;
  const hit = exampleCache.get(key);
  if (hit) return hit;
  const kata = info.script === "katakana";
  const q = (pattern: string, n: number, skip: number[]) => db.prepare(
    `SELECT e.id, e.common, e.data FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
     WHERE f.kind = 'kana' AND f.position = 0 AND f.text GLOB ? AND e.common = 1
       ${kata ? `AND f.text ${KATA_ONLY} AND ${WRITTEN_IN_KANA}` : `AND f.text ${HIRA_ONLY}`}
       ${skip.length ? `AND e.id NOT IN (${skip.join(",")})` : ""}
       AND length(f.text) > ${[...kana].length}
     ORDER BY ${PATH_ORDER} LIMIT ?`,
  ).all(pattern, n) as { id: number; common: number; data: string }[];
  // A small kana or ー can't start a word; ー examples should show it in the middle.
  // For し, prefer しお over しゃしん: a following small ゃ/ュ makes it a different sound.
  const notSmall = [...kana].length === 1 ? "[^ゃゅょぁぃぅぇぉャュョァィゥェォ]" : "";
  const starts = kana === "ー" ? [] : q(`${kana}${notSmall}*`, limit, []);
  const rows = starts.length >= limit ? starts : [...starts, ...q(`*${kana}*`, limit - starts.length, starts.map((r) => r.id))];
  const out = rows.map((r) => summarize(r.id, JSON.parse(r.data) as JmdictWord, r.common));
  exampleCache.set(key, out);
  return out;
}

// Real words written entirely in one script, for reading drills. Order: Waller JLPT level (N5 first),
// then Wikipedia frequency; words read correctly in the last 30 days go to the back (twice: further back).
export function kanaWords(db: DB, o: { script: KanaScript; level?: number; limit?: number; now?: number }) {
  const now = o.now ?? Date.now();
  const limit = Math.min(o.limit ?? 20, 100);
  const level = o.level && o.level >= 1 && o.level <= 5 ? o.level : null;
  const rows = db.prepare(
    `SELECT e.id, e.common, e.jlpt, e.freq_rank, e.data,
            (SELECT count(*) FROM practice_log p WHERE p.drill = 'kana_word' AND p.key = CAST(e.id AS TEXT) AND p.correct = 1 AND p.at >= ?) AS solved
     FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
     WHERE f.kind = 'kana' AND f.position = 0 AND e.common = 1
       AND f.text ${o.script === "katakana" ? KATA_ONLY : HIRA_ONLY} AND ${WRITTEN_IN_KANA}
       ${level ? `AND ${atLevel(level)}` : o.script === "hiragana" ? `AND ${fromLevel(4)}` : ""}
     ORDER BY min(solved, 2), ${PATH_ORDER} LIMIT ?`,
  ).all(now - 30 * 86_400_000, limit) as
    { id: number; common: number; jlpt: number | null; freq_rank: number | null; data: string }[];
  return rows.map((r) => {
    const w = JSON.parse(r.data) as JmdictWord;
    const s = summarize(r.id, w, r.common);
    // The headword is the kana spelling (checked above); fall back to the first kana form.
    const text = headword(w) || s.reading;
    return { id: r.id, text, gloss: s.gloss, jlpt: r.jlpt, note: r.jlpt === null && commonWord(r.id) ? ON_NO_LIST : null, freqRank: r.freq_rank, sentence: recordedSentences(db, r.id, 1)[0] ?? null, audio: wordAudioFor(db, r.id, text) };
  });
}

export interface PracticeEntry {
  drill: "kana" | "kana_word";
  key: string;
  correct: boolean;
  answer?: string;
  expected?: string;
  ms?: number;
  at?: number;
}

export function logPractice(db: DB, entries: PracticeEntry[], now = Date.now()) {
  const ins = db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES (?,?,?,?,?,?,?)`);
  for (const e of entries) ins.run(e.drill, e.key, e.correct ? 1 : 0, e.answer ?? null, e.expected ?? null, e.ms ?? null, e.at ?? now);
  return { logged: entries.length };
}

export interface DrillStat { n: number; correct: number; avgMs: number | null }

// Per-kana SRS mastery and drill accuracy (last 30 days), plus a summary per script and group.
export function kanaProgress(db: DB, now = Date.now()) {
  const since = now - 30 * 86_400_000;
  const mastery = masteryMap(db, "kana", STUDYABLE.map((k) => k.kana));
  const drill = new Map((db.prepare(
    `SELECT key, count(*) n, sum(correct) correct, avg(ms) avgMs FROM practice_log WHERE drill = 'kana' AND at >= ? GROUP BY key`,
  ).all(since) as { key: string; n: number; correct: number; avgMs: number | null }[])
    .map((r) => [r.key, { n: r.n, correct: r.correct, avgMs: r.avgMs == null ? null : Math.round(r.avgMs) }]));
  const words = db.prepare(
    `SELECT count(*) n, coalesce(sum(correct), 0) correct, avg(ms) avgMs FROM practice_log WHERE drill = 'kana_word' AND at >= ?`,
  ).get(since) as { n: number; correct: number; avgMs: number | null };

  const unasked = unaskedKana(db);
  const kana: Record<string, { reading?: Mastery; listening?: Mastery; drill?: DrillStat }> = {};
  for (const k of STUDYABLE) {
    const m = mastery.get(k.kana) as Partial<Record<Dimension, Mastery>> | undefined;
    const d = drill.get(k.kana);
    if (m || d) kana[k.kana] = { reading: m?.kana_reading, listening: unasked.includes(k.kana) ? undefined : m?.kana_listening, drill: d };
  }
  const learned = (m?: Mastery) => m === "young" || m === "mature" || m === "known";
  const groups: { script: KanaScript; group: KanaGroup; total: number; studying: number; learned: number; mature: number; drillN: number; drillCorrect: number }[] = [];
  for (const k of STUDYABLE) {
    let g = groups.find((x) => x.script === k.script && x.group === k.group);
    if (!g) groups.push(g = { script: k.script, group: k.group, total: 0, studying: 0, learned: 0, mature: 0, drillN: 0, drillCorrect: 0 });
    const p = kana[k.kana];
    g.total++;
    if (p?.reading) g.studying++;
    if (learned(p?.reading)) g.learned++;
    if (p?.reading === "mature" || p?.reading === "known") g.mature++;
    g.drillN += p?.drill?.n ?? 0;
    g.drillCorrect += p?.drill?.correct ?? 0;
  }
  // Kana you miss (or read slowly) in drills, worst first.
  const weak = [...drill.entries()]
    .filter(([, d]) => d.correct < d.n || (d.avgMs ?? 0) > 2500)
    .sort(([, a], [, b]) => a.correct / a.n - b.correct / b.n || (b.avgMs ?? 0) - (a.avgMs ?? 0))
    .slice(0, 15)
    .map(([k, d]) => ({ kana: k, ...d }));
  return { kana, unasked, groups, weak, words: { n: words.n, correct: words.correct, avgMs: words.avgMs == null ? null : Math.round(words.avgMs) } };
}
