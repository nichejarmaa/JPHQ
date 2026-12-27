// Speaking drills (src/pages/speak/): say a word you study, shadow any word or short sentence, and
// pitch accent. Like every drill they only write practice_log (drills "sayword", "shadow" and
// "pitch", keyed by the word or sentence itself) and never touch the review schedule.
import { json, type DB } from "./core/db.ts";
import { headword } from "./dict.ts";
import { wordAudioForMany, type WordAudio, type NativeAudio } from "./audio.ts";
import { listeningSentences } from "./reader.ts";
import { compareSpoken, type SpokenCheck } from "./speech.ts";
import { logPractice } from "./basics/log.ts";
import { HttpError } from "./srs.ts";
import type { JmdictWord } from "../shared/model.ts";
import { atLevel } from "./pathWords.ts";

export interface SpeakWord {
  id: number;
  text: string;              // headword
  reading: string;           // kana, for that headword
  gloss: string;             // first sense, short
  audio: WordAudio | null;   // native recording
  patterns: number[];        // pitch accent (Kanjium): mora after which pitch drops, 0 = flat; empty = not known
  studied: boolean;          // false: an N5 word picked because too few studied words have pitch data
}

// The reading that goes with the headword (JMdict lists readings for specific spellings).
export function readingFor(w: JmdictWord, head: string) {
  return (w.kana.find((k) => k.appliesToKanji.includes("*") || k.appliesToKanji.includes(head)) ?? w.kana[0])?.text ?? "";
}

function toWords(db: DB, ids: number[], studied: boolean): SpeakWord[] {
  if (!ids.length) return [];
  const rows = db.prepare(`SELECT id, data FROM dict_entries WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { id: number; data: string }[];
  const byId = new Map(rows.map((r) => [r.id, json<JmdictWord>(r.data)]));
  const pitchQ = db.prepare(`SELECT patterns FROM pitch WHERE form = ? AND reading = ?`);
  const base = ids.flatMap((id) => {
    const w = byId.get(id);
    if (!w) return [];
    const text = headword(w), reading = readingFor(w, text);
    if (!reading) return [];
    const row = (pitchQ.get(text, reading) ?? pitchQ.get(reading, reading)) as { patterns: string } | undefined;
    const patterns = row ? row.patterns.split(",").map(Number).filter((n) => Number.isInteger(n) && n >= 0) : [];
    const gloss = (w.sense[0]?.gloss ?? []).slice(0, 3).map((g) => g.text).join(", ");
    return [{ id, text, reading, gloss, patterns, studied }];
  });
  const audio = wordAudioForMany(db, base.map((w) => ({ id: w.id, reading: w.reading })));
  return base.map((w) => ({ ...w, audio: audio.get(w.id) ?? null }));
}

// Words you study, most in need first: weak ones (often answered Again) and ones due soon, with
// some randomness so rounds differ. Words not seen in review yet come last.
export function speakWords(db: DB, o: { limit?: number; rand?: () => number; now?: number } = {}): SpeakWord[] {
  const rand = o.rand ?? Math.random, now = o.now ?? Date.now();
  const rows = db.prepare(
    `SELECT CAST(i.ref AS INTEGER) id,
            min(CASE WHEN c.state != 0 AND c.status = 'active' THEN c.due_at END) due,
            (SELECT count(*) FROM review_logs r JOIN cards x ON x.id = r.card_id WHERE x.item_id = i.id AND r.mode = 'scheduled' AND r.rating = 1) agains,
            (SELECT count(*) FROM review_logs r JOIN cards x ON x.id = r.card_id WHERE x.item_id = i.id AND r.mode = 'scheduled') reviews
     FROM items i JOIN cards c ON c.item_id = i.id
     WHERE i.kind = 'vocab' AND c.status != 'suspended'
     GROUP BY i.id`,
  ).all() as { id: number; due: number | null; agains: number; reviews: number }[];
  const ranked = rows.map((r) => ({
    id: r.id,
    score: (2 * r.agains) / Math.max(r.reviews, 1) + (r.due !== null && r.due < now + 2 * 86_400_000 ? 1 : 0) - (r.due === null ? 0.7 : 0) + rand() * 0.8,
  })).sort((a, b) => b.score - a.score);
  return toWords(db, ranked.slice(0, Math.min(o.limit ?? 20, 100)).map((r) => r.id), true);
}

// Pitch accent drill: studied words with known pitch first; topped up with common N5 words that
// have pitch data when you study too few. Studied words without pitch data are included only when
// `withoutPitch` (the desktop can ask VOICEVOX for their accent).
export function pitchWords(db: DB, o: { limit?: number; withoutPitch?: boolean; rand?: () => number } = {}): SpeakWord[] {
  const limit = Math.min(o.limit ?? 15, 60), rand = o.rand ?? Math.random;
  const mine = speakWords(db, { limit: 200, rand }).filter((w) => w.patterns.length || o.withoutPitch);
  mine.sort((a, b) => Number(!!b.patterns.length) - Number(!!a.patterns.length));
  const out = mine.slice(0, limit);
  if (out.length < limit) {
    const have = new Set(out.map((w) => w.id));
    const ids = (db.prepare(
      `SELECT e.id FROM dict_entries e WHERE ${atLevel(5)} AND e.freq_rank IS NOT NULL ORDER BY e.freq_rank LIMIT 400`,
    ).all() as { id: number }[]).map((r) => r.id).filter((id) => !have.has(id));
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    out.push(...toWords(db, ids.slice(0, 120), false).filter((w) => w.patterns.length).slice(0, limit - out.length));
  }
  return out;
}

export type ShadowItem =
  | ({ kind: "word" } & SpeakWord)
  | { kind: "sentence"; id: number; text: string; reading: string; gloss: string | null; audio: NativeAudio | null; patterns: number[] };

// Shadowing: words you study and short sentences made of them, alternating, with or without a native recording.
export async function shadowItems(db: DB, o: { limit?: number; rand?: () => number } = {}): Promise<ShadowItem[]> {
  const limit = Math.min(o.limit ?? 10, 40);
  const words = speakWords(db, { limit: Math.ceil(limit / 2), rand: o.rand });
  const sentences = await listeningSentences(db, { limit: Math.ceil(limit / 2), maxLength: 25 });
  const out: ShadowItem[] = [];
  for (let i = 0; out.length < limit && (i < words.length || i < sentences.length); i++) {
    if (i < words.length) out.push({ kind: "word", ...words[i] });
    const s = sentences[i];
    if (s && out.length < limit) out.push({ kind: "sentence", id: s.id, text: s.jp, reading: s.reading, gloss: s.en, audio: s.audio, patterns: [] });
  }
  return out;
}

function wordById(db: DB, id: number) {
  const w = toWords(db, [id], true)[0];
  if (!w) throw new HttpError(404, "No such word");
  return w;
}

// Say the word: what the recogniser heard, checked by reading. Right only when the whole reading
// matches; `log` is false for retries, so only the first try counts toward accuracy.
export async function answerSay(db: DB, b: { wordId: number; heard: string[]; mode: "ja" | "en"; log: boolean; ms?: number }): Promise<SpokenCheck & { correct: boolean; reading: string }> {
  const w = wordById(db, b.wordId);
  const check = await compareSpoken(b.heard, w.reading);
  const correct = check.score === 100;
  if (b.log && check.heard) {
    logPractice(db, { drill: "sayword", key: w.text, correct, answer: `${b.mode === "en" ? "from English: " : ""}${check.heard}`, expected: w.reading, ms: b.ms });
  }
  return { ...check, correct, reading: w.reading };
}

// Shadowing: how you rated your attempt (and the rough pitch shape match, if there was a chart).
export function logShadow(db: DB, b: { kind: "word" | "sentence"; id: number; ok: boolean; score: number | null }) {
  const key = b.kind === "word" ? wordById(db, b.id).text
    : (db.prepare(`SELECT jp FROM sentences WHERE id = ?`).get(b.id) as { jp: string } | undefined)?.jp;
  if (!key) throw new HttpError(404, "No such sentence");
  logPractice(db, { drill: "shadow", key, correct: b.ok, answer: b.score == null ? null : `pitch match ${b.score}%`, expected: null });
}

// Pitch accent: the page judges the recording (src/lib/pitch.ts) and reports where it heard the drop.
export function logPitch(db: DB, b: { wordId: number; expected: number[]; heardDrop: number; verdict: "match" | "close" | "different" }) {
  const w = wordById(db, b.wordId);
  logPractice(db, {
    drill: "pitch", key: w.text, correct: b.verdict === "match",
    answer: b.heardDrop === 0 ? "no drop" : `drop after mora ${b.heardDrop}`, expected: b.expected.join(","),
  });
}
