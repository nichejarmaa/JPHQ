// Look-alike kanji, taught through their parts. Two modes:
//   word:  a word with one kanji blanked (＿つ まつ "to wait"); pick it from its family: kanji that
//          share its sound part (待 持 特 時 all have 寺) or look like it (Kanjium's look-alike list).
//   guess: a kanji you may not know, shown as meaning part + sound part (清 = 氵 water + 青 セイ);
//          guess what it means, against kanji with the same sound part, so the meaning part decides.
// Every answer shows each choice broken into its parts, so the radicals become the way you tell
// them apart (and later, guess new ones). Meaning parts are a hint worked out from the data
// (see kanjiMeaning.ts), not a rule.
import { json, type DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { radicalName } from "../kanjiMeaning.ts";
import { radicalIndex } from "../radicals.ts";
import { logPractice, rng, shuffle } from "./log.ts";
import { fromLevel, levelSql } from "../pathWords.ts";

interface KanjiRow { literal: string; freq: number | null; data: string }
export interface Parts {
  literal: string; meanings: string[]; on: string[]; kun: string[];
  radical: string | null; meaningPart: string | null; meaningName: string | null;
  soundPart: string | null; soundReadings: string[];
}

// Kanji worth drilling: in the newspaper top 2,500 or used in common words.
const USEFUL = `(k.freq IS NOT NULL OR k.common_words > 0)`;

export function partsOf(db: DB, literal: string): Parts | null {
  const k = db.prepare(`SELECT literal, freq, data FROM kanji WHERE literal = ?`).get(literal) as KanjiRow | undefined;
  if (!k) return null;
  const d = json<{ meanings: string[]; on: string[]; kun: string[] }>(k.data);
  const comps = db.prepare(`SELECT component, role FROM kanji_components WHERE kanji = ?`).all(literal) as { component: string; role: string }[];
  const radical = comps.find((c) => c.role === "classical_radical")?.component ?? null;
  const sound = comps.filter((c) => c.role === "phonetic").map((c) => c.component);
  // Same rule as the Radicals page (server/radicals.ts); a kanji that is its own radical has no part to point at.
  const of = radicalIndex(db).ofKanji.get(literal);
  const mp = of && of.radical !== literal ? of.form : null;
  const soundPart = sound[0] ?? null;
  const readings = soundPart
    ? json<string[] | null>((db.prepare(`SELECT readings FROM phonetic_components WHERE component = ?`).get(soundPart) as { readings: string } | undefined)?.readings) ?? []
    : [];
  return {
    literal, meanings: d.meanings.slice(0, 3), on: d.on.slice(0, 3), kun: d.kun.slice(0, 3),
    radical, meaningPart: mp, meaningName: radical ? radicalName(radical) : null, soundPart, soundReadings: readings,
  };
}

// Kanji easily confused with `literal`: same sound part first, then Kanjium's look-alikes, most frequent first.
export function family(db: DB, literal: string, limit = 3): string[] {
  const rows = db.prepare(
    `SELECT DISTINCT other, src FROM (
       SELECT c2.kanji other, 0 src, k.freq FROM kanji_components c1 JOIN kanji_components c2 ON c2.component = c1.component AND c2.role = 'phonetic'
         JOIN kanji k ON k.literal = c2.kanji WHERE c1.kanji = ? AND c1.role = 'phonetic' AND c2.kanji != c1.kanji AND ${USEFUL}
       UNION ALL
       SELECT l.other, 1 src, k.freq FROM kanji_lookalikes l JOIN kanji k ON k.literal = l.other WHERE l.kanji = ? AND ${USEFUL}
       UNION ALL
       SELECT l.kanji, 1 src, k.freq FROM kanji_lookalikes l JOIN kanji k ON k.literal = l.kanji WHERE l.other = ? AND ${USEFUL}
     ) ORDER BY src, freq IS NULL, freq`,
  ).all(literal, literal, literal) as { other: string }[];
  return [...new Set(rows.map((r) => r.other))].slice(0, limit);
}

export const LOOKALIKE_MODES = ["word", "guess"] as const;
export type LookalikeMode = (typeof LOOKALIKE_MODES)[number];

interface WordRow { entry_id: number; kanji: string; text: string; reading: string; gloss: string }

// A word (yours first, else N5–N3) with a kanji that has at least two look-alikes.
function pickWord(db: DB, rand: () => number, only?: string[]): { w: WordRow; options: string[] } {
  const words = db.prepare(
    `SELECT kw.entry_id, kw.kanji, json_extract(e.data, '$.kanji[0].text') text, json_extract(e.data, '$.kana[0].text') reading,
            json_extract(e.data, '$.sense[0].gloss[0].text') gloss,
            EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT)) mine
     FROM kanji_words kw JOIN dict_entries e ON e.id = kw.entry_id
     WHERE e.common = 1 AND (${fromLevel(3)} OR EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT)))
       AND instr(json_extract(e.data, '$.kanji[0].text'), kw.kanji) > 0 AND json_extract(e.data, '$.sense[0].misc') NOT LIKE '%"uk"%'
       AND length(json_extract(e.data, '$.kanji[0].text')) >= 2
       ${only?.length ? `AND kw.kanji IN (${only.map(() => "?").join(",")})` : ""}
     ORDER BY mine DESC, ${levelSql()} DESC, e.freq_rank LIMIT 1500`,
  ).all(...(only ?? [])) as (WordRow & { mine: number })[];
  if (!words.length) throw new HttpError(404, "No words found with those kanji");
  const mine = words.filter((w) => w.mine);
  const sameReading = db.prepare(
    `SELECT 1 FROM dict_forms k JOIN dict_forms r ON r.entry_id = k.entry_id AND r.kind = 'kana' WHERE k.kind = 'kanji' AND k.text = ? AND r.text = ? LIMIT 1`,
  );
  for (let i = 0; i < 40; i++) {
    const from = mine.length && rand() < 0.6 ? mine : words;
    const w = from[Math.floor(rand() * Math.min(from.length, 400))];
    // The others must not fit the word just as well (another real word read the same way).
    const options = family(db, w.kanji, 6).filter((x) => !sameReading.get(w.text.replace(w.kanji, x), w.reading)).slice(0, 3);
    if (options.length >= 2) return { w, options };
  }
  throw new HttpError(404, "No look-alike kanji found for these words");
}

export function lookalikeQuestion(db: DB, o: { seed?: number; mode?: LookalikeMode; kanji?: string[] } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  if ((o.mode ?? "word") === "word") {
    const { w, options } = pickWord(db, rand, o.kanji);
    const at = w.text.indexOf(w.kanji);
    return {
      seed, mode: "word" as const, target: w.kanji, entryId: w.entry_id,
      before: w.text.slice(0, at), after: w.text.slice(at + 1), reading: w.reading, gloss: w.gloss,
      choices: shuffle([w.kanji, ...options], rand),
    };
  }
  // guess: a kanji with a known meaning part and sound part, among others with the same sound part.
  const cands = db.prepare(
    `SELECT DISTINCT c.kanji, c.component FROM kanji_components c JOIN kanji k ON k.literal = c.kanji
     WHERE c.role = 'phonetic' AND k.freq IS NOT NULL ${o.kanji?.length ? `AND c.kanji IN (${o.kanji.map(() => "?").join(",")})` : ""}
     ORDER BY k.freq IS NULL, k.freq LIMIT 1200`,
  ).all(...(o.kanji ?? [])) as { kanji: string; component: string }[];
  const frequent = db.prepare(`SELECT 1 FROM kanji WHERE literal = ? AND freq IS NOT NULL`);
  for (let i = 0; i < 60 && cands.length; i++) {
    const c = cands[Math.floor(rand() * cands.length)];
    const parts = partsOf(db, c.kanji);
    if (!parts?.meaningPart || !parts.meanings.length) continue;
    const others = family(db, c.kanji, 6).filter((x) => frequent.get(x)).map((x) => partsOf(db, x)).filter((p): p is Parts => !!p?.meanings.length);
    if (others.length < 2) continue;
    const picked = shuffle(others, rand).slice(0, 3);
    return {
      seed, mode: "guess" as const, target: c.kanji, parts,
      choices: shuffle([parts, ...picked], rand).map((p) => ({ literal: p.literal, meaning: p.meanings.slice(0, 2).join(", ") })),
    };
  }
  throw new HttpError(404, "No kanji found to guess");
}

export function answerLookalike(db: DB, a: { mode: LookalikeMode; target: string; choice: string; options: string[]; entryId?: number; ms?: number }) {
  const valid = new Set([a.target, ...family(db, a.target, 6)]);
  if (!a.options.every((x) => valid.has(x)) || !a.options.includes(a.choice)) throw new HttpError(400, "Those kanji aren't a look-alike set");
  const correct = a.choice === a.target;
  logPractice(db, { drill: "lookalike", key: a.target, correct, answer: a.choice, expected: a.target, ms: a.ms });
  const word = a.entryId
    ? db.prepare(`SELECT json_extract(data, '$.kanji[0].text') text, json_extract(data, '$.kana[0].text') reading FROM dict_entries WHERE id = ?`).get(a.entryId) as { text: string; reading: string } | undefined
    : undefined;
  return { correct, target: a.target, word: word ?? null, parts: a.options.map((x) => partsOf(db, x)).filter((p): p is Parts => !!p) };
}
