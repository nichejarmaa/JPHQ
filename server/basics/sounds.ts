// Sound pairs (聞き分け): two real words that differ only by a long vowel (おばさん / おばあさん),
// a small っ (きて / きって), a small ゃゅょ (びょういん / びよういん) or voicing (かいけい / がいけい).
// You hear one and pick which it was. Pairs are found in the dictionary itself: every common word's
// reading is varied by those four rules and kept when the variant is also a common word, so both
// sides are always real. A native recording plays when the word has one, else the device's voice.
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { wordAudioFor } from "../audio.ts";
import { logPractice, rng, shuffle } from "./log.ts";
import { pathLevel } from "../pathWords.ts";

export const SOUND_KINDS = ["long", "sokuon", "yoon", "voicing"] as const;
export type SoundKind = (typeof SOUND_KINDS)[number];
export const SOUND_LABEL: Record<SoundKind, string> = {
  long: "Long vowels", sokuon: "Small っ", yoon: "Small ゃゅょ", voicing: "Voicing (゛)",
};

interface Word { id: number; reading: string; text: string; gloss: string; rank: number }
export interface SoundPair { kind: SoundKind; a: Word; b: Word }

const SMALL = "ゃゅょぁぃぅぇぉ";
const VOWEL: Record<string, string> = {};
for (const [v, row] of Object.entries({
  a: "あかさたなはまやらわがざだばぱ", i: "いきしちにひみりぎじぢびぴ", u: "うくすつぬふむゆるぐずづぶぷ",
  e: "えけせてねへめれげぜでべぺ", o: "おこそとのほもよろをごぞどぼぽ",
})) for (const k of row) VOWEL[k] = v;
// The vowel a mora ends with (きゃ → a).
function vowelOf(mora: string) {
  const last = mora.at(-1)!;
  if ("ゃぁ".includes(last)) return "a";
  if ("ゅぅ".includes(last)) return "u";
  if ("ょぉ".includes(last)) return "o";
  if (last === "ぃ") return "i";
  if (last === "ぇ") return "e";
  return VOWEL[last] ?? null;
}
// Long vowels as they are written in hiragana: あ after a, い after i and e, う after u and o (and え / お, rarer).
const LENGTHEN: Record<string, string[]> = { a: ["あ"], i: ["い"], u: ["う"], e: ["い", "え"], o: ["う", "お"] };
const VOICE: Record<string, string> = Object.fromEntries(
  [..."かきくけこさしすせそたちつてとはひふへほ"].map((k, i) => [k, "がぎぐげござじずぜぞだぢづでどばびぶべぼ"[i]]),
);
const GEMINATE_BEFORE = /^[かきくけこさしすせそたちつてとぱぴぷぺぽ]/;
const BIG: Record<string, string> = { ゃ: "や", ゅ: "ゆ", ょ: "よ" };

function morae(s: string): string[] {
  const out: string[] = [];
  for (const ch of s) {
    if (SMALL.includes(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

// Every spelling one rule away from `reading`, in the direction that adds something (length, っ,
// the big kana, the voicing mark): each pair is found once, from its plainer side.
export function variants(reading: string): { kind: SoundKind; text: string }[] {
  const m = morae(reading);
  const out: { kind: SoundKind; text: string }[] = [];
  const join = (xs: string[]) => xs.join("");
  for (let i = 0; i < m.length; i++) {
    const v = vowelOf(m[i]);
    const next = m[i + 1];
    if (v && next !== "っ" && m[i] !== "ん") {
      for (const add of LENGTHEN[v]) if (next !== add) out.push({ kind: "long", text: join([...m.slice(0, i + 1), add, ...m.slice(i + 1)]) });
    }
    if (i > 0 && m[i - 1] !== "っ" && m[i - 1] !== "ん" && GEMINATE_BEFORE.test(m[i])) {
      out.push({ kind: "sokuon", text: join([...m.slice(0, i), "っ", ...m.slice(i)]) });
    }
    if (m[i].length === 2 && BIG[m[i][1]]) out.push({ kind: "yoon", text: join([...m.slice(0, i), m[i][0] + BIG[m[i][1]], ...m.slice(i + 1)]) });
    if (m[i].length === 1 && VOICE[m[i]]) out.push({ kind: "voicing", text: join([...m.slice(0, i), VOICE[m[i]], ...m.slice(i + 1)]) });
  }
  return out;
}

const cache = new WeakMap<DB, SoundPair[]>();

// Common words with a hiragana reading (the most common word for each reading), and every pair
// among them. Built once per database (a second or so) and kept.
export function soundPairs(db: DB): SoundPair[] {
  const hit = cache.get(db);
  if (hit) return hit;
  const rows = db.prepare(
    `SELECT e.id, f.text reading, e.jlpt, e.freq_rank, e.data FROM dict_entries e JOIN dict_forms f ON f.entry_id = e.id
     WHERE f.kind = 'kana' AND f.position = 0 AND f.text NOT GLOB '*[^ぁ-ゖー]*' AND length(f.text) >= 2
       AND (e.jlpt IS NOT NULL OR (e.common = 1 AND e.freq_rank <= 20000))`,
  ).all() as { id: number; reading: string; jlpt: number | null; freq_rank: number | null; data: string }[];
  const byReading = new Map<string, Word>();
  for (const r of rows) {
    const level = pathLevel(r.id, r.jlpt), rank = (level ? (6 - level) * 10_000 : 60_000) + (r.freq_rank ?? 50_000);
    const prev = byReading.get(r.reading);
    if (prev && prev.rank <= rank) continue;
    const d = JSON.parse(r.data) as { kanji: { text: string }[]; sense: { misc: string[]; gloss: { text: string }[] }[] };
    const kanaOnly = d.sense[0]?.misc?.includes("uk") || !d.kanji.length;
    byReading.set(r.reading, {
      id: r.id, reading: r.reading, text: kanaOnly ? r.reading : d.kanji[0].text,
      gloss: d.sense.slice(0, 2).flatMap((s) => s.gloss.slice(0, 2).map((g) => g.text)).join("; "), rank,
    });
  }
  const pairs: SoundPair[] = [];
  const seen = new Set<string>();
  for (const a of byReading.values()) {
    for (const v of variants(a.reading)) {
      const b = byReading.get(v.text);
      if (!b || b.id === a.id) continue;
      const key = [a.reading, b.reading].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ kind: v.kind, a, b });
    }
  }
  pairs.sort((x, y) => Math.max(x.a.rank, x.b.rank) - Math.max(y.a.rank, y.b.rank));
  cache.set(db, pairs);
  return pairs;
}

// One question: a pair (easier words more often), and which of the two is said.
export function soundQuestion(db: DB, o: { seed?: number; kinds?: SoundKind[] } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  // Each kind equally often (voicing pairs alone outnumber the rest), then the easier pairs: the
  // first 150 of a kind (both words N5–N3 or very common), skewed toward the front.
  const kinds = (o.kinds?.length ? o.kinds : SOUND_KINDS).filter((k) => soundPairs(db).some((p) => p.kind === k));
  if (!kinds.length) throw new HttpError(404, "No word pairs of that kind");
  const kind = kinds[Math.floor(rand() * kinds.length)];
  const pool = soundPairs(db).filter((p) => p.kind === kind).slice(0, 150);
  const pair = pool[Math.floor(pool.length * rand() ** 1.5)];
  const [first, second] = shuffle([pair.a, pair.b], rand);
  const said = rand() < 0.5 ? first : second;
  const audio = wordAudioFor(db, said.id, said.reading);
  return {
    seed, kind: pair.kind,
    choices: [first, second].map((w) => ({ id: w.id, reading: w.reading })),
    said: said.id,
    // Only a recording of exactly this reading will do: another reading would be the other word.
    audio: audio && audio.reading === said.reading ? audio : null,
    speak: said.reading,
  };
}

export function answerSound(db: DB, a: { kind: SoundKind; said: number; choice: number; other: number; ms?: number }) {
  const pair = soundPairs(db).find((p) => (p.a.id === a.said && p.b.id === a.other) || (p.b.id === a.said && p.a.id === a.other));
  if (!pair || (a.choice !== a.said && a.choice !== a.other)) throw new HttpError(400, "Unknown word pair");
  const said = pair.a.id === a.said ? pair.a : pair.b;
  const other = said === pair.a ? pair.b : pair.a;
  const correct = a.choice === a.said;
  logPractice(db, { drill: "sounds", key: pair.kind, correct, answer: (correct ? said : other).reading, expected: said.reading, ms: a.ms });
  return { correct, kind: pair.kind, said: { ...said, rank: undefined }, other: { ...other, rank: undefined } };
}
