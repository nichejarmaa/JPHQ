// How words are used: "Word choice" (which verb or adjective goes with a word: シャワーを浴びる, 傘をさす;
// and near-synonyms: 知る or 分かる) and "Sound words" (擬音語・擬態語: ワクワク, ペコペコ). Fixed questions in
// content/usage, each solved without its key before it shipped: real Tatoeba sentences where one fits,
// AI-written ones otherwise (src: null). Practice only: answers go to practice_log, never to cards.
import collocations from "../../content/usage/collocations.json" with { type: "json" };
import synonyms from "../../content/usage/synonyms.json" with { type: "json" };
import soundWords from "../../content/usage/sound-words.json" with { type: "json" };
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { KNOWN, tokenize } from "../reader.ts";
import { exampleFurigana, type RubyPiece } from "../exampleFurigana.ts";
import { parseMarked } from "../../shared/markedText.ts";
import { logPractice, rng, shuffle } from "./log.ts";
import { fromLevel, levelSql } from "../pathWords.ts";

export type UsageKind = "collocation" | "synonym" | "sound";
export type UsageDrill = "wordchoice" | "soundword";
export const USAGE_LEVELS = [5, 4, 3, 2] as const;
// Readings in brackets: 傘[かさ]を{さして}. src: Tatoeba id; reworded: its English translation was improved.
interface Sentence { jp: string; en: string; src: number | null; reworded?: boolean }
export interface UsageItem {
  id: string; kind: UsageKind; level: number; key: string; en: string; note: string;
  words: { w: string; r: string; en: string; ex?: Sentence }[];
  questions: (Sentence & { wrong: { t: string; note: string }[] })[]; // {…} in jp is the answer
}
export const USAGE: Record<UsageDrill, UsageItem[]> = {
  wordchoice: [...(collocations as UsageItem[]), ...(synonyms as UsageItem[])],
  soundword: soundWords as UsageItem[],
};

export const plain = (marked: string) => parseMarked(marked.replace(/[{}]/g, "")).text;
/** The sentence as plain text, with where its answer stands. */
export function answerOf(marked: string) {
  const m = /^(.*)\{(.+)\}(.*)$/s.exec(marked)!;
  return { text: plain(marked), start: plain(m[1]).length, answer: plain(m[2]) };
}

// Text in pieces with its written readings; `known` when the learner can already read the word.
async function ruby(db: DB, marked: string): Promise<RubyPiece[]> {
  const m = parseMarked(marked.replace(/[{}]/g, ""));
  return (await tokenize(db, m.text, m.runs)).flatMap((s) => s.tokens).flatMap((t) => {
    const known = KNOWN.includes(t.readingMastery);
    return (t.ruby ?? [[t.surface, null] as [string, string | null]]).map(([text, rt]) => (rt ? { text, rt, known } : { text }));
  });
}
/** An explanation in English with Japanese in it: the Japanese gets automatic readings, like example sentences. */
export async function mixed(db: DB, text: string): Promise<RubyPiece[]> {
  const parts = text.split(/([々〜ぁ-ヺー㐀-鿿、。]*[㐀-鿿][々〜ぁ-ヺー㐀-鿿、。]*)/);
  return (await Promise.all(parts.map((p, i) => (i % 2 ? exampleFurigana(db, p) : p ? [{ text: p }] : [])))).flat();
}
function cut(pieces: RubyPiece[], from: number, to: number): RubyPiece[] {
  let at = 0;
  return pieces.flatMap((p) => {
    const a = Math.max(from - at, 0), b = Math.min(to - at, p.text.length);
    at += p.text.length;
    return a >= b ? [] : a === 0 && b === p.text.length ? [p] : [{ text: p.text.slice(a, b) }];
  });
}
const source = (s: Sentence) => (s.src ? { id: s.src, url: `https://tatoeba.org/en/sentences/show/${s.src}`, reworded: !!s.reworded } : null);

// The dictionary entries behind an item's words, to know whether the learner studies one of them.
const entryCache = new WeakMap<DB, Map<string, number[]>>();
function entries(db: DB): Map<string, number[]> {
  const hit = entryCache.get(db);
  if (hit) return hit;
  const find = db.prepare(`SELECT DISTINCT a.entry_id id FROM dict_forms a JOIN dict_forms r ON r.entry_id = a.entry_id AND r.kind = 'kana' WHERE a.text = ? AND r.text = ?`);
  const out = new Map(Object.values(USAGE).flat().map((it) => [it.id, it.words.flatMap((w) => (find.all(w.w, w.r) as { id: number }[]).map((x) => x.id))]));
  entryCache.set(db, out);
  return out;
}

const REST = 3 * 86_400_000; // an item answered right rests this long while there are others
const RECENT = 5;            // and nothing comes back within this many questions

/** The items in the order to ask them: not answered lately; then words you study, your level on the
 *  word path, easier ones, harder ones; then the ones answered longest ago. */
export function usageOrder(db: DB, drill: UsageDrill, pool: UsageItem[], rand: () => number, now = Date.now()) {
  const studied = new Set((db.prepare(`SELECT ref FROM items WHERE kind = 'vocab'`).all() as { ref: string }[]).map((r) => Number(r.ref)));
  const mine = (db.prepare(`SELECT max(${levelSql()}) l FROM dict_entries e WHERE ${fromLevel(1)} AND NOT EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT))`).get() as { l: number | null }).l ?? 1;
  const last = new Map<string, { at: number; correct: number }>();
  const recent = new Set<string>();
  for (const r of db.prepare(`SELECT key, correct, at FROM practice_log WHERE drill = ? ORDER BY at DESC, id DESC`).all(drill) as { key: string; correct: number; at: number }[]) {
    if (!last.has(r.key)) { last.set(r.key, r); if (recent.size < Math.min(RECENT, pool.length - 1)) recent.add(r.key); }
  }
  const ids = entries(db);
  const rank = (it: UsageItem) => {
    const l = last.get(it.key);
    const tier = ids.get(it.id)!.some((id) => studied.has(id)) ? 0 : it.level === mine ? 1 : it.level > mine ? 2 : 2 + mine - it.level;
    return { it, group: (recent.has(it.key) ? 200 : l?.correct && now - l.at < REST ? 100 : 0) + tier, at: l?.at ?? 0 };
  };
  return shuffle(pool, rand).map(rank).sort((a, b) => a.group - b.group || a.at - b.at);
}

export async function usageQuestion(db: DB, drill: UsageDrill, o: { seed?: number; levels?: number[]; kinds?: UsageKind[]; keys?: string[] } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31), rand = rng(seed);
  const pool = USAGE[drill].filter((it) => (o.keys?.length ? o.keys.includes(it.key) : (!o.levels?.length || o.levels.includes(it.level)) && (!o.kinds?.length || o.kinds.includes(it.kind))));
  if (!pool.length) throw new HttpError(404, "No questions with these options");
  const { it } = usageOrder(db, drill, pool, rand)[0];
  const index = Math.floor(rand() * it.questions.length), q = it.questions[index];
  const { text, start, answer } = answerOf(q.jp), pieces = await ruby(db, q.jp);
  const marked = [/\{(.+)\}/.exec(q.jp)![1], ...q.wrong.map((w) => w.t)];
  return {
    seed, id: it.id, index, kind: it.kind, level: it.level, en: q.en, source: source(q),
    before: cut(pieces, 0, start), after: cut(pieces, start + answer.length, text.length),
    choices: shuffle(await Promise.all(marked.map(async (m) => ({ text: plain(m), ruby: await ruby(db, m) }))), rand),
  };
}

export async function answerUsage(db: DB, drill: UsageDrill, a: { id: string; index: number; choice: string; ms?: number }) {
  const it = USAGE[drill].find((x) => x.id === a.id), q = it?.questions[a.index];
  if (!it || !q) throw new HttpError(404, "Unknown question");
  const { answer } = answerOf(q.jp);
  if (a.choice !== answer && !q.wrong.some((w) => plain(w.t) === a.choice)) throw new HttpError(400, "That isn't one of the choices");
  const correct = a.choice === answer;
  logPractice(db, { drill, key: it.key, correct, answer: a.choice, expected: answer, ms: a.ms });
  return {
    correct, answer, answerRuby: await ruby(db, /\{(.+)\}/.exec(q.jp)![1]), key: await mixed(db, it.key), meaning: it.en, note: await mixed(db, it.note),
    others: await Promise.all(q.wrong.map(async (w) => ({ text: plain(w.t), ruby: await ruby(db, w.t), note: await mixed(db, w.note) }))),
    words: await Promise.all(it.words.map(async (w) => ({
      text: w.w, reading: w.r, en: w.en, example: w.ex ? { ruby: await ruby(db, w.ex.jp), en: w.ex.en, source: source(w.ex) } : null,
    }))),
  };
}
