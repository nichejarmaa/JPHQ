// Which kana listening cards are asked. A card left out here keeps its row, schedule, history and
// sync (devices on older versions still use it); it is only never shown and never counted.
import type { DB } from "./core/db.ts";
import { NO_LISTENING } from "../shared/kana.ts";

// を is only ever a particle, so its card plays a phrase and asks which particle is in it. These are
// the recordings of phrases with を in which a speech recogniser clearly heard it. (気を付けて is left
// out: its を is over in a moment.) None of them holds a sound from PARTICLE_OPTIONS.
export const PARTICLE_RECORDINGS = [
  "t7a406637145f", // はをみがく
  "t6764cab3eb5d", // くちぶえをふく
  "w202893200", // うそをつく
  "w134792364", // あせをかく
];

const quoted = (list: readonly string[]) => list.map((x) => `'${x}'`).join(",");

const cache = new WeakMap<DB, string[]>();
/** Kana whose listening card isn't asked: ぢ づ ヂ ヅ ヲ, and を when this device's data has none of its phrases. */
export function unaskedKana(db: DB): string[] {
  let out = cache.get(db);
  if (!out) {
    let phrase = false;
    try { phrase = !!db.prepare(`SELECT 1 FROM word_audio WHERE audio_key IN (${quoted(PARTICLE_RECORDINGS)}) LIMIT 1`).get(); } catch { /* reference data without recordings */ }
    cache.set(db, out = phrase ? [...NO_LISTENING] : [...NO_LISTENING, "を"]);
  }
  return out;
}

/** SQL condition that leaves those cards out. card: what the query calls the cards table. */
export const askedSql = (db: DB, card = "cards") =>
  `NOT (${card}.dimension = 'kana_listening' AND ${card}.item_id IN (SELECT id FROM items WHERE kind = 'kana' AND ref IN (${quoted(unaskedKana(db))})))`;
