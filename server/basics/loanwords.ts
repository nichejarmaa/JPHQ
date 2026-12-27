// Loanwords (外来語): a common word written in katakana; pick (or type) the English it means.
// Reading katakana is drilled on the Kana page; this is about recognising the word behind it
// (コンピューター → computer), which is most of what makes katakana slow to read. Easiest first:
// Waller JLPT level, then Wikipedia frequency; words you got right lately come round less.
import { ON_NO_LIST, commonWord, levelSql, pathLevel } from "../pathWords.ts";
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { wordAudioFor } from "../audio.ts";
import { logPractice, rng, shuffle } from "./log.ts";

interface Sense { partOfSpeech: string[]; misc: string[]; gloss: { text: string }[] }
interface Loan { id: number; text: string; glosses: string[]; jlpt: number | null; level: number | null }

const cache = new WeakMap<DB, Loan[]>();

// Strip what dictionary glosses add around the word: "(of a car) brake" → "brake", "to drive" stays.
const tidy = (g: string) => g.replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();

export function loanwords(db: DB): Loan[] {
  const hit = cache.get(db);
  if (hit) return hit;
  const rows = db.prepare(
    `SELECT e.id, f.text, e.jlpt, e.data FROM dict_entries e JOIN dict_forms f ON f.entry_id = e.id AND f.kind = 'kana' AND f.position = 0
     WHERE e.common = 1 AND f.text NOT GLOB '*[^ァ-ヺー・]*' AND length(f.text) >= 2
       AND NOT EXISTS (SELECT 1 FROM dict_forms k WHERE k.entry_id = e.id AND k.kind = 'kanji')
     ORDER BY ${levelSql()} DESC NULLS LAST, e.freq_rank IS NULL, e.freq_rank, e.id LIMIT 3000`,
  ).all() as { id: number; text: string; jlpt: number | null; data: string }[];
  const out: Loan[] = [];
  for (const r of rows) {
    const sense = (JSON.parse(r.data) as { sense: Sense[] }).sense[0];
    // Words, not names, sounds or abbreviations of phrases.
    if (!sense || sense.misc.some((m) => ["on-mim", "abbr", "surname", "place", "given", "company", "product"].includes(m))) continue;
    if (sense.partOfSpeech.some((p) => p === "int" || p === "exp")) continue;
    const glosses = sense.gloss.map((g) => tidy(g.text)).filter((g) => g && g.length <= 24);
    if (glosses.length) out.push({ id: r.id, text: r.text, glosses, jlpt: r.jlpt, level: pathLevel(r.id, r.jlpt) });
  }
  cache.set(db, out);
  return out;
}

// Lowercase letters and digits only, without "to " / "a " / "the " in front: "The Internet" → "internet".
export const normalize = (s: string) =>
  s.toLowerCase().replace(/^(to|a|an|the) /, "").replace(/[^a-z0-9]/g, "");

function distance(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}

// A typed answer counts if it is one of the glosses (spaces, case and "to"/"the" in front don't
// matter), allowing one typo in words of five letters or more.
export function matches(typed: string, glosses: string[]) {
  const t = normalize(typed);
  if (!t) return false;
  return glosses.map(normalize).filter(Boolean).some((g) => g === t || (t.length >= 5 && distance(g, t) <= 1));
}

export function loanQuestion(db: DB, o: { seed?: number; level?: number; mode?: "choose" | "type"; now?: number } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const now = o.now ?? Date.now();
  const all = loanwords(db);
  const pool = o.level ? all.filter((w) => w.level === o.level) : all;
  if (!pool.length) throw new HttpError(404, "No loanwords at that level");
  // Right twice in the last 30 days: sent to the back.
  const solved = new Set((db.prepare(
    `SELECT key FROM practice_log WHERE drill = 'loanword' AND correct = 1 AND at >= ? GROUP BY key HAVING count(*) >= 2`,
  ).all(now - 30 * 86_400_000) as { key: string }[]).map((r) => Number(r.key)));
  const fresh = pool.filter((w) => !solved.has(w.id));
  const from = fresh.length >= 8 ? fresh : pool;
  // The front of the list (easiest), with some reach further in.
  const word = from[Math.floor(Math.min(from.length, 60 + from.length * rand() ** 3) * rand())];
  // Wrong answers from the easier words too, so they're words you might also know.
  const others = shuffle(all.slice(0, 500).filter((w) => w.id !== word.id && !w.glosses.some((g) => word.glosses.includes(g))), rand).slice(0, 3);
  return {
    seed, id: word.id, text: word.text, jlpt: word.jlpt, note: word.jlpt === null && commonWord(word.id) ? ON_NO_LIST : null, mode: o.mode ?? "choose",
    choices: o.mode === "type" ? [] : shuffle([word, ...others], rand).map((w) => ({ id: w.id, gloss: w.glosses[0] })),
  };
}

export function answerLoan(db: DB, a: { id: number; choice?: number; typed?: string; ms?: number }) {
  const word = loanwords(db).find((w) => w.id === a.id);
  if (!word) throw new HttpError(404, "Unknown word");
  const correct = a.typed != null ? matches(a.typed, word.glosses) : a.choice === word.id;
  const chosen = a.choice != null && a.choice !== word.id ? loanwords(db).find((w) => w.id === a.choice) : null;
  logPractice(db, {
    drill: "loanword", key: String(word.id), correct,
    answer: a.typed ?? chosen?.glosses[0] ?? word.glosses[0], expected: word.glosses[0], ms: a.ms,
  });
  return { correct, text: word.text, glosses: word.glosses, jlpt: word.jlpt, chosen: chosen ? { text: chosen.text, gloss: chosen.glosses[0] } : null, audio: wordAudioFor(db, word.id, word.text) };
}
