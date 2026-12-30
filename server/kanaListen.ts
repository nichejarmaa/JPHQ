// Kana listening cards: native recordings of real words that start with a kana. One kana spoken
// alone lasts about a tenth of a second, too short to tell べ from ぺ, so the card plays a word and
// asks what it starts with. The recordings are the word_audio table's (server/audio.ts); hiragana
// and katakana cards share them, since the sound is the same.
//
// Kana that words don't start with:
//  - ぢ, づ, ヂ, ヅ and ヲ sound exactly like じ, ず and オ, so they aren't asked (kanaAsked.ts) and have no
//    words here.
//  - ん ends words instead (ほん): the card asks what the word ends with.
//  - を is a particle: the card plays a phrase (はをみがく) and asks which particle is in it.
// The rest (にゃ, ひゅ, ヴ...) have no recording and stay with the synthetic voice.
import type { DB } from "./core/db.ts";
import type { JmdictWord } from "../shared/model.ts";
import { KANA, NO_LISTENING, kanaInfo } from "../shared/kana.ts";
import { PARTICLE_RECORDINGS } from "./kanaAsked.ts";
import { headword } from "./dict.ts";
import { recordedWords, wordAudioByKey, type RecordedWord, type WordAudio } from "./audio.ts";
import { pathLevel } from "./pathWords.ts";

export interface HeardWord {
  id: number;
  reading: string; // in kana, as the dictionary writes it
  text: string; // how it is usually written; the same as reading when that is kana
  gloss: string;
  part: string; // the piece of `reading` the card is about: its first kana, the last for ん, を in a phrase
  audio: WordAudio;
}
export interface HeardWords { at: "start" | "end" | "particle"; words: HeardWord[] }

const SMALL = "ゃゅょぁぃぅぇぉゎ";
const hira = (s: string) => [...s].map((c) => (c >= "ァ" && c <= "ヶ" ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c)).join("");
/** きょう → きょ, う. */
export function wordMorae(reading: string): string[] {
  const out: string[] = [];
  for (const c of reading) {
    if (SMALL.includes(hira(c)) && out.length) out[out.length - 1] += c;
    else out.push(c);
  }
  return out;
}

const KANA_TEXT = /^[ぁ-ゖァ-ヺー]+$/;
const VOICELESS = /^[かきくけこさしすせそたちつてとはひふへほぱぴぷぺぽっ]/;
const WHISPERS = new Set([..."きくしすちつひふぴぷ", "きゅ", "しゅ", "ちゅ", "ひゅ", "ぴゅ"]);

/** The first sound is hard to hear: an i or u that is usually whispered (した, すき, きって), or the う of うま ("mma"). */
export function unclearStart(reading: string): boolean {
  const [first, second] = wordMorae(hira(reading));
  if (!second) return false;
  return (WHISPERS.has(first) && VOICELESS.test(second)) || (first === "う" && /^[まみむめも]/.test(second));
}
// Dictionary words that don't belong on a beginner's card.
const RUDE = new Set(["vulg", "X", "derog", "sens"]);
const GRIM = /\b(rape|massacre|slaughter|suicide|murder|sexual|penis|vagina|prostitut\w*|brassi[eè]re)\b/i;

// Recordings whose first sound a speech recogniser took for another one (らん as "なん", ぞう as "そう")
// in a check of about 300 of them: played only when there is little else, like whispered starts.
const MISHEARD = new Set([
  "ta3cc8c66a5d3", // にく
  "t54d65cffe4f8", // ほそい
  "td47e5f6e4100", // らん
  "t38d3101bbd90", // れきし
  "t0c6e822ac89d", // ろうか
  "t0336c29e4e0d", // きょねん
  "t83a743d2d02f", // じしょ
  "te5544255e49f", // ぞう
  "t84e91bebe25f", // みょう
  "tb485020046e6", // みょうやく
  "tcfa9c2bba7a3", // ぎゅうにゅう
  "w203086769", // ペンキ, as 便器 (べんき)
]);

// A speaker whose recordings sound poor (パン most of all: muffled, with the silence cut out). Theirs are
// played only when there is little else, whichever end of the word the card asks about.
const MUFFLED = new Set(["葵心"]);
const muffled = (r: Row) => MUFFLED.has(r.speaker ?? "");

/** Said with another first sound than it is written with: 言う (いう) is "yuu". */
const misleading = (reading: string) => /^いう/.test(hira(reading));

const POOL = 16; // words kept per kana: enough that a word rarely comes back
// Tofugu's recordings come first: small files, and Wikimedia soon limits how often it is asked. Some
// Commons ones are kept in all the same: ぱ-row words have only those, so if the others never did, the
// speaker's voice would give the answer away. Most of all in the ば row, which is told from ぱ.
const baRow = (mora: string) => /^[ばびぶべぼ]/.test(mora);
const commonsShare = (mora: string) => (baRow(mora) ? 8 : 4);
const FEW = 6; // rare or long words (プロメチウム) only fill up to this
const ENOUGH = 3; // fewer clear words than this: words with a whispered start fill up to it

const LOOK = 90; // candidates looked at closely, best first

type Row = RecordedWord & { morae: string[] };
const cache = new WeakMap<DB, Map<string, Row[]>>();

// Every usable recording by the first kana of its word, plus the words ending in ん under "ん".
function byKana(db: DB) {
  const hit = cache.get(db);
  if (hit) return hit;
  const out = new Map<string, Row[]>();
  const put = (k: string, r: Row) => (out.get(k) ?? out.set(k, []).get(k)!).push(r);
  for (const r of recordedWords(db)) {
    const morae = wordMorae(hira(r.reading));
    if (morae.length < 2 || misleading(r.reading)) continue;
    const row = { ...r, morae };
    if (morae[0] !== "ん") put(morae[0], row);
    if (morae.at(-1) === "ん") put("ん", row);
  }
  cache.set(db, out);
  return out;
}

const entry = (db: DB, r: RecordedWord) => JSON.parse((db.prepare(`SELECT data FROM dict_entries WHERE id = ?`).get(r.entryId) as { data: string }).data) as JmdictWord;
const heardWord = (db: DB, r: RecordedWord, w: JmdictWord, part: string): HeardWord => ({
  id: r.entryId, reading: r.reading, text: headword(w) || r.reading, gloss: w.sense[0].gloss.slice(0, 3).map((g) => g.text).join(", "),
  part, audio: wordAudioByKey(db, r.entryId, r.key),
});

// The entry of a recording fit for the card, else null: no rude or grim words, and no Commons file
// titled with a kanji spelling that can also be read with another first kana (the speaker may have
// said that one).
function entryFor(db: DB, r: Row): JmdictWord | null {
  const w = entry(db, r);
  const s = w.sense[0];
  if (!s || s.misc.some((m) => RUDE.has(m)) || GRIM.test(s.gloss.map((g) => g.text).join(" "))) return null;
  if (r.source === "tofugu" || KANA_TEXT.test(r.text)) return w;
  const other = db.prepare(
    `SELECT f.text FROM dict_forms k JOIN dict_forms f ON f.entry_id = k.entry_id AND f.kind = 'kana' WHERE k.text = ? AND k.kind = 'kanji'`,
  ).all(r.text) as { text: string }[];
  return other.some((o) => wordMorae(hira(o.text))[0] !== r.morae[0]) ? null : w;
}

const pools = new WeakMap<DB, Map<string, HeardWords>>();

/** The words a kana's listening card can play, easiest and clearest first. */
export function heardWords(db: DB, kana: string): HeardWords {
  const known = pools.get(db) ?? pools.set(db, new Map()).get(db)!;
  const hit = known.get(kana);
  if (hit) return hit;
  const info = kanaInfo(kana), h = hira(kana), at = h === "ん" ? "end" as const : "start" as const;
  if (!info || kana === "ー" || NO_LISTENING.includes(kana)) return { at, words: [] };
  if (kana === "を") {
    const words = recordedWords(db).filter((r) => PARTICLE_RECORDINGS.includes(r.key)).map((r) => heardWord(db, r, entry(db, r), "を"));
    known.set(kana, { at: "particle", words });
    return { at: "particle", words };
  }
  const all = byKana(db);
  const rows = all.get(h) ?? [];
  const same = (r: Row) => (info.script === "katakana") === /^[ァ-ヶー]+$/.test(r.reading);
  // Lower is better: everyday words written in the card's own script, two to four morae long.
  const score = (r: Row) => (muffled(r) ? 1000 : 0) + (same(r) ? 0 : 6) + (r.common ? 0 : 20) + Math.max(0, r.morae.length - 4) * 5
    + 5 - (pathLevel(r.entryId, r.jlpt) ?? 0);
  const sorted = rows.map((r) => ({ r, s: score(r) })).sort((a, b) => a.s - b.s || (a.r.key < b.r.key ? -1 : 1)).slice(0, LOOK)
    .flatMap(({ r }) => { const w = entryFor(db, r); return w ? [{ ...r, w }] : []; });
  // Another recording of a word already in only counts when there are few words, or in the ば row,
  // where few of the words are on Commons alone (べ).
  const seen = new Set<string>(), again: typeof sorted = [], first: typeof sorted = [];
  for (const r of sorted) {
    const k = hira(r.reading);
    (seen.has(k) ? again : first).push(r);
    seen.add(k);
  }
  const ordered = first.length >= POOL / 2 && !baRow(h) ? first : [...first, ...again];
  // How a word starts doesn't matter to a card about its end.
  const clear = ordered.filter((r) => !muffled(r) && (at === "end" || (!unclearStart(r.reading) && !MISHEARD.has(r.key))));
  const chosen = clear.length >= ENOUGH ? clear : [...clear, ...ordered.filter((r) => !clear.includes(r))].slice(0, ENOUGH);
  const good = chosen.filter((r, i) => i < FEW || (r.common && r.morae.length <= 5));
  const tofugu = good.filter((r) => r.source === "tofugu"), commons = good.filter((r) => r.source !== "tofugu");
  const share = Math.max(POOL - tofugu.length, Math.min(commons.length, commonsShare(good[0]?.morae[0] ?? "")));
  const kept = new Set([...commons.slice(0, share), ...tofugu.slice(0, POOL - Math.min(share, commons.length))]);
  const words = good.filter((r) => kept.has(r)).map((r) => heardWord(db, r, r.w, wordMorae(r.reading).at(at === "end" ? -1 : 0)!));
  const result = { at, words };
  known.set(kana, result);
  return result;
}

const OFFLINE_EACH = 3;

/** Recordings to keep for offline study: a few words for each kana you study. */
export function wantedKanaAudio(db: DB): WordAudio[] {
  const refs = (db.prepare(`SELECT ref FROM items WHERE kind = 'kana'`).all() as { ref: string }[]).map((r) => r.ref);
  return refs.flatMap((k) => {
    const all = heardWords(db, k).words.map((w) => w.audio);
    return [...all.filter((a) => a.source === "tofugu"), ...all.filter((a) => a.source !== "tofugu")].slice(0, OFFLINE_EACH);
  });
}

/** Kana whose listening card still uses the synthetic voice. */
export const withoutRecording = (db: DB) => KANA.filter((k) => k.kana !== "ー" && !heardWords(db, k.kana).words.length).map((k) => k.kana);
