// Which native recordings to keep on this device for offline study (opt-in, see
// src/lib/offlineAudio.ts): the ones the app plays for the words and grammar points you study
// (Tatoeba sentence recordings, and each studied word's own recording from Wikimedia Commons).
// The files themselves are stored by the host (desktop: server/audioStore.ts, phone: src/mobile/audioStore.ts).
import type { DB } from "./core/db.ts";
import { audioFor, wordAudioForMany } from "./audio.ts";
import { getWord, recordedSentences } from "./dict.ts";
import { wantedKanaAudio } from "./kanaListen.ts";
import { grammarExamples } from "./grammar.ts";

// Per word: the recordings of its dictionary examples plus the first few "real sentences" (what
// review cards and the word page play first). Per grammar point: its first recorded examples.
const SENTENCES_PER_WORD = 3;
const EXAMPLES_PER_GRAMMAR = 6;

export function wantedAudio(db: DB): number[] {
  const ids = new Set<number>();
  const refs = (kind: string) =>
    (db.prepare(`SELECT ref FROM items WHERE kind = ?`).all(kind) as { ref: string }[]).map((r) => r.ref);

  for (const ref of refs("vocab")) {
    const id = Number(ref);
    const w = getWord(db, id);
    if (!w) continue; // not in this device's dictionary
    const examples = w.word.sense.flatMap((s) => (s.examples ?? []).map((e) => Number(e.source.value)));
    for (const a of audioFor(db, examples).values()) ids.add(a.audioId);
    for (const s of recordedSentences(db, id, SENTENCES_PER_WORD)) ids.add(s.audio.audioId);
  }
  for (const ref of refs("grammar")) {
    for (const ex of grammarExamples(db, ref, EXAMPLES_PER_GRAMMAR)) if (ex.audio) ids.add(ex.audio.audioId);
  }
  return [...ids].sort((a, b) => a - b);
}

// The recording of each studied word itself (the one the word page and review cards play) and a few
// words for each studied kana (its listening cards), by
// its key ("w<Commons page id>" / "t<git blob id prefix>"), with the address it's downloaded from.
export function wantedWordAudio(db: DB): { key: string; url: string }[] {
  const words = (db.prepare(`SELECT ref FROM items WHERE kind = 'vocab'`).all() as { ref: string }[]).flatMap((r) => {
    const w = getWord(db, Number(r.ref));
    return w ? [{ id: Number(r.ref), reading: w.word.kana[0]?.text }] : [];
  });
  const byKey = new Map([...wordAudioForMany(db, words).values(), ...wantedKanaAudio(db)].map((a) => [a.key, a.url]));
  return [...byKey].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, url]) => ({ key, url }));
}
