// Native recordings of Tatoeba sentences. Audio is streamed from tatoeba.org when played, or saved on
// the learner's own device if they turn that on (never redistributed); each recording is credited to
// its speaker with its licence.
import type { DB } from "./core/db.ts";

export interface NativeAudio {
  audioId: number;
  author: string | null;
  license: string | null; // null = no licence chosen (Tatoeba-only); used here for personal study
  url: string;
}

// The final address: /audio/download/<id> answers with a redirect here, and each request to
// Tatoeba can take seconds, so skipping the hop halves the wait.
export function audioUrl(audioId: number) {
  return `https://tatoeba.org/en/audio/download/${audioId}`;
}

// ---- Single words: native recordings on Wikimedia Commons (Lingua Libre and others) and by Tofugu / WaniKani (GitHub) ----

export interface WordAudio {
  key: string; // "w<Commons page id>" or "t<git blob id prefix>": stable, also names a copy saved for offline use
  reading: string; // what the speaker says
  speaker: string | null;
  license: string;
  source: "lingualibre" | "commons" | "tofugu";
  url: string; // the file on upload.wikimedia.org or raw.githubusercontent.com (streamed)
  page: string; // its Commons or GitHub page (credit link)
}

// The key of a word recording, as stored and as named in the offline store.
export const WORD_KEY = /^(?:w\d+|t[0-9a-f]{12})$/;
// Hosts a word recording may be downloaded from for offline use.
export const WORD_AUDIO_HOSTS = ["https://upload.wikimedia.org/", "https://raw.githubusercontent.com/tofugu/japanese-vocabulary-pronunciation-audio/"];
export const wordAudioHostOk = (url: string) => WORD_AUDIO_HOSTS.some((h) => url.startsWith(h));

// Reference files built before word recordings existed have no word_audio table, or an earlier
// shape of it (without audio_key): both mean "no recordings".
const hasWordAudio = new WeakMap<DB, boolean>();
function wordAudioReady(db: DB) {
  let ok = hasWordAudio.get(db);
  if (ok === undefined) {
    try { db.prepare(`SELECT audio_key, page FROM word_audio LIMIT 1`).get(); ok = true; } catch { ok = false; }
    hasWordAudio.set(db, ok);
  }
  return ok;
}

interface WordAudioRow { entry_id: number; audio_key: string; reading: string; url: string; page: string; speaker: string | null; license: string; source: WordAudio["source"] }
const toWordAudio = (r: WordAudioRow): WordAudio => ({
  key: r.audio_key, reading: r.reading, speaker: r.speaker, license: r.license, source: r.source, url: r.url, page: r.page,
});

// Which recording a word plays: one of `preferReading` (the reading the app shows first), then the
// Tofugu / WaniKani one (spelling and reading named exactly, mostly a professional voice), then the
// oldest Commons file. Returns true when a beats b.
function better(a: WordAudioRow, b: WordAudioRow, prefer: string) {
  if ((a.reading === prefer) !== (b.reading === prefer)) return a.reading === prefer;
  if ((a.source === "tofugu") !== (b.source === "tofugu")) return a.source === "tofugu";
  return a.audio_key < b.audio_key;
}

export function wordAudioFor(db: DB, entryId: number, preferReading?: string): WordAudio | null {
  return wordAudioForMany(db, [{ id: entryId, reading: preferReading }]).get(entryId) ?? null;
}

// The same choice for many words at once (entry id → recording).
export function wordAudioForMany(db: DB, words: { id: number; reading?: string }[]): Map<number, WordAudio> {
  const out = new Map<number, WordAudio>();
  if (!wordAudioReady(db) || !words.length) return out;
  const prefer = new Map(words.map((w) => [w.id, w.reading ?? ""]));
  const ids = [...prefer.keys()];
  const best = new Map<number, WordAudioRow>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = db.prepare(`SELECT * FROM word_audio WHERE entry_id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as WordAudioRow[];
    for (const r of rows) {
      const have = best.get(r.entry_id);
      if (!have || better(r, have, prefer.get(r.entry_id)!)) best.set(r.entry_id, r);
    }
  }
  for (const [id, r] of best) out.set(id, toWordAudio(r));
  return out;
}

export interface RecordedWord { entryId: number; key: string; reading: string; source: WordAudio["source"]; speaker: string | null; text: string; common: number; jlpt: number | null }

// Every word recording, briefly: for picking words by sound (server/kanaListen.ts).
export function recordedWords(db: DB): RecordedWord[] {
  if (!wordAudioReady(db)) return [];
  return db.prepare(
    `SELECT a.entry_id AS entryId, a.audio_key AS key, a.reading, a.source, a.speaker, a.text, e.common, e.jlpt
     FROM word_audio a JOIN dict_entries e ON e.id = a.entry_id`,
  ).all() as RecordedWord[];
}
export function wordAudioByKey(db: DB, entryId: number, key: string): WordAudio {
  return toWordAudio(db.prepare(`SELECT * FROM word_audio WHERE entry_id = ? AND audio_key = ?`).get(entryId, key) as WordAudioRow);
}

// Where a recording saved for offline use is downloaded from (desktop store).
export function wordAudioUrl(db: DB, key: string): string | null {
  if (!wordAudioReady(db)) return null;
  return (db.prepare(`SELECT url FROM word_audio WHERE audio_key = ? LIMIT 1`).get(key) as { url: string } | undefined)?.url ?? null;
}

// ---- Sentences ----

// First recording per sentence (a sentence can have several speakers).
export function audioFor(db: DB, sentenceIds: number[]): Map<number, NativeAudio> {
  const out = new Map<number, NativeAudio>();
  const ids = [...new Set(sentenceIds)].filter(Boolean);
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = db.prepare(
      `SELECT sentence_id, audio_id, author, license FROM sentence_audio WHERE sentence_id IN (${chunk.map(() => "?").join(",")}) ORDER BY audio_id`,
    ).all(...chunk) as { sentence_id: number; audio_id: number; author: string | null; license: string | null }[];
    for (const r of rows) {
      if (!out.has(r.sentence_id)) out.set(r.sentence_id, { audioId: r.audio_id, author: r.author, license: r.license, url: audioUrl(r.audio_id) });
    }
  }
  return out;
}
