// Native recordings of Tatoeba sentences. Audio is streamed from tatoeba.org when played (never
// copied or redistributed); each recording is credited to its speaker with its licence.
import type { DB } from "./core/db.ts";

export interface NativeAudio {
  audioId: number;
  author: string | null;
  license: string | null; // null = no licence chosen (Tatoeba-only); used here for personal study
  url: string;
}

export function audioUrl(audioId: number) {
  return `https://tatoeba.org/audio/download/${audioId}`;
}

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
