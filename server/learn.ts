// What to study next, and what gets created when you start studying something.
// Word-first: the path is JLPT-listed words (N5 → N1) ordered by real-world frequency, with common
// words the lists miss mixed in (server/pathWords.ts). Adding a word
// also adds the meaning card of each of its kanji you aren't studying yet, created just before the
// word so the kanji is introduced first and you meet it again immediately inside the word.
import { json, tx, type DB } from "./core/db.ts";
import { addItem, HttpError } from "./srs.ts";
import { getSettings } from "./settings.ts";
import { wordSummaries, headword } from "./dict.ts";
import { isKanji } from "./import/components.ts";
import { knownRadicals, radicalFit } from "./radicals.ts";
import { COMMON_WORDS } from "./pathWords.ts";
import type { Dimension, JmdictWord, KanjiData } from "../shared/model.ts";

export function studyKanji(db: DB, literal: string, o: { origin?: string; now?: number; dimensions?: Dimension[] } = {}) {
  const row = db.prepare(`SELECT data FROM kanji WHERE literal = ?`).get(literal) as { data: string } | undefined;
  if (!row) throw new HttpError(404, `Unknown kanji ${literal}`);
  const k = json<KanjiData>(row.data);
  const s = getSettings(db);
  const dims: Dimension[] = o.dimensions ?? ["kanji_meaning", ...(s.kanjiReadingCards ? (["kanji_onyomi", "kanji_kunyomi"] as Dimension[]) : [])];
  const skip: Dimension[] = [];
  if (!k.on.length) skip.push("kanji_onyomi");
  if (!k.kun.length) skip.push("kanji_kunyomi");
  return addItem(db, "kanji", literal, { dimensions: dims, skip, origin: o.origin, now: o.now });
}

export function studyWord(db: DB, id: number, o: { origin?: string; now?: number; dimensions?: Dimension[]; withKanji?: boolean } = {}) {
  const row = db.prepare(`SELECT data FROM dict_entries WHERE id = ?`).get(id) as { data: string } | undefined;
  if (!row) throw new HttpError(404, `Unknown word ${id}`);
  const w = json<JmdictWord>(row.data);
  const now = o.now ?? Date.now();
  const addedKanji: string[] = [];
  return tx(db, () => {
    if (o.withKanji ?? getSettings(db).autoAddKanji) {
      const studied = db.prepare(`SELECT 1 FROM items WHERE kind = 'kanji' AND ref = ?`);
      // Only kanji of the spelling actually used (none for words usually written in kana).
      const chars = [...new Set([...headword(w)].filter(isKanji))];
      for (const ch of chars) {
        if (studied.get(ch) || !db.prepare(`SELECT 1 FROM kanji WHERE literal = ?`).get(ch)) continue;
        studyKanji(db, ch, { origin: o.origin, now: now - 1 });
        addedKanji.push(ch);
      }
    }
    const skip: Dimension[] = [...headword(w)].some(isKanji) ? [] : ["vocab_reading"]; // nothing to read in kana
    const itemId = addItem(db, "vocab", String(id), { dimensions: o.dimensions, skip, origin: o.origin, now });
    return { itemId, addedKanji };
  });
}

// ---------- The path ----------

// How far ahead on the path a word may be pulled forward for being built on radicals you know:
// words you'd meet within the next few sessions anyway, never words from much further down.
export const RADICAL_WINDOW = 30;

// The path: JLPT level (N5 first), then how common the word is. `level` is where a word comes on the
// path; `jlpt` is null for a common word on no list. Within the next RADICAL_WINDOW
// words of the same level, words whose new kanji are all built on radicals you know come first
// (server/radicals.ts); when none fit, it's plain frequency order.
export function nextWords(db: DB, o: { level?: number; limit?: number; offset?: number } = {}) {
  const limit = Math.min(o.limit ?? 20, 200);
  const offset = o.offset ?? 0;
  const known = knownKanji(db);
  const knownRad = knownRadicals(db);
  const need = Math.max(RADICAL_WINDOW, offset + limit);
  const listed = db.prepare(
    `SELECT e.id, e.jlpt, e.freq_rank, e.data FROM dict_entries e
     WHERE e.jlpt IS NOT NULL ${o.level ? "AND e.jlpt = ?" : ""}
       AND NOT EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT))
     ORDER BY e.jlpt DESC, e.freq_rank IS NULL, e.freq_rank, e.id LIMIT ?`,
  ).all(...(o.level ? [o.level] : []), need) as { id: number; jlpt: number | null; freq_rank: number | null; data: string }[];
  // Common words on no list, among the listed words of their level by the same frequency order.
  const extra = COMMON_WORDS.filter((w) => !o.level || w.level === o.level);
  const place = new Map(extra.map((w) => [w.id, w]));
  const unlisted = extra.length ? db.prepare(
    `SELECT e.id, e.jlpt, e.freq_rank, e.data FROM dict_entries e
     WHERE e.jlpt IS NULL AND e.id IN (${extra.map((w) => w.id).join(",")})
       AND NOT EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT))`,
  ).all() as typeof listed : [];
  const rows = [
    ...listed.map((r) => ({ ...r, level: r.jlpt!, rank: r.freq_rank })),
    ...unlisted.map((r) => ({ ...r, level: place.get(r.id)!.level, rank: place.get(r.id)!.rank })),
  ].sort((a, b) => b.level - a.level || (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.id - b.id).slice(0, need);
  const words = rows.map((r) => {
    const chars = [...new Set([...headword(json<JmdictWord>(r.data))].filter(isKanji))];
    const newKanji = chars.filter((c) => !known.has(c));
    const { fits, radicals } = radicalFit(db, newKanji, knownRad);
    return { id: r.id, jlpt: r.jlpt, level: r.level, freqRank: r.freq_rank, newKanji, radicals: fits ? radicals : [] };
  });
  // Stable: fitting words first, each group keeping its frequency order.
  const head = words.slice(0, RADICAL_WINDOW).filter((w) => w.level === words[0]?.level);
  const ordered = [...head.filter((w) => w.radicals.length), ...head.filter((w) => !w.radicals.length), ...words.slice(head.length)];
  const page = ordered.slice(offset, offset + limit);
  const summaries = new Map(wordSummaries(db, page.map((w) => w.id)).map((s) => [s.id, s]));
  return page.map((w) => ({ ...summaries.get(w.id)!, jlpt: w.jlpt, level: w.level, onNoList: w.jlpt === null, freqRank: w.freqRank, newKanji: w.newKanji, radicals: w.radicals }));
}

// Kanji whose meaning card exists (any state) or was marked known: these are "on your list".
function knownKanji(db: DB) {
  return new Set((db.prepare(`SELECT ref FROM items WHERE kind = 'kanji'`).all() as { ref: string }[]).map((r) => r.ref));
}

// How much of each JLPT list you have covered. "Known" = the word's meaning card has graduated to
// review (or was marked known); it is coverage, not an exam-readiness score.
export function coverage(db: DB) {
  const rows = db.prepare(
    `SELECT e.jlpt level, count(*) total,
       sum(EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT))) studying,
       sum(EXISTS (SELECT 1 FROM items i JOIN cards c ON c.item_id = i.id
                   WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT) AND c.dimension = 'vocab_meaning'
                     AND (c.status = 'known' OR c.state = 2))) known
     FROM dict_entries e WHERE e.jlpt IS NOT NULL GROUP BY e.jlpt ORDER BY e.jlpt DESC`,
  ).all() as { level: number; total: number; studying: number; known: number }[];
  return rows;
}

export function addNextWords(db: DB, count: number, o: { level?: number; origin?: string } = {}) {
  const words = nextWords(db, { level: o.level, limit: count });
  const now = Date.now();
  const kanji: string[] = [];
  // Space the creation times so introduction order follows the path order.
  words.forEach((w, i) => kanji.push(...studyWord(db, w.id, { origin: o.origin, now: now + i * 10 }).addedKanji));
  return { words: words.map((w) => w.text), kanji };
}
