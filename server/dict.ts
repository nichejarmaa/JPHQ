// Dictionary lookups over the imported JMdict data.
import { toHiragana, isRomaji } from "wanakana";
import { json, type DB } from "./core/db.ts";
import { masteryMap, itemCards, mastery } from "./srs.ts";
import { kanjiSummaries } from "./kanji.ts";
import { isKanji } from "./import/components.ts";
import { lookupUserDicts, type Definitions } from "./routes/userdict.ts";
import { audioFor, wordAudioFor } from "./audio.ts";
import { commonWord } from "./pathWords.ts";
import { NON_COMPOSITIONAL_TAGS, type JmdictWord, type WordSummary } from "../shared/model.ts";

// The spelling to show and teach. Words JMdict marks "usually written in kana" (uk) on their first
// sense — する, いる, もの — are shown in kana; rare, irregular and search-only kanji spellings are skipped.
const HIDDEN_KANJI_TAGS = new Set(["rK", "sK", "iK", "oK"]);
export function headword(w: JmdictWord) {
  if (usuallyKana(w)) return w.kana[0]?.text ?? "";
  return w.kanji.find((k) => !k.tags.some((t) => HIDDEN_KANJI_TAGS.has(t)))?.text ?? w.kana[0]?.text ?? "";
}
export function usuallyKana(w: JmdictWord) {
  return !w.kanji.length || (w.sense[0]?.misc ?? []).includes("uk");
}

export function summarize(id: number, w: JmdictWord, common: number): WordSummary {
  return {
    id,
    text: headword(w),
    reading: w.kana[0]?.text ?? "",
    common: common === 1,
    gloss: w.sense.slice(0, 3).map((s) => s.gloss.map((g) => g.text).join(", ")).join("; "),
  };
}

export function getWord(db: DB, id: number) {
  const row = db.prepare(`SELECT id, common, data FROM dict_entries WHERE id = ?`).get(id) as
    | { id: number; common: number; data: string }
    | undefined;
  if (!row) return null;
  return { word: json<JmdictWord>(row.data), common: row.common === 1 };
}

export function wordSummaries(db: DB, ids: number[]): WordSummary[] {
  if (!ids.length) return [];
  const rows = db.prepare(
    `SELECT id, common, data FROM dict_entries WHERE id IN (${ids.map(() => "?").join(",")})`,
  ).all(...ids) as { id: number; common: number; data: string }[];
  const byId = new Map(rows.map((r) => [r.id, summarize(r.id, json<JmdictWord>(r.data), r.common)]));
  const m = masteryMap(db, "vocab", ids.map(String));
  return ids.flatMap((id) => {
    const s = byId.get(id);
    return s ? [{ ...s, mastery: m.get(String(id)) ?? {} }] : [];
  });
}

// Japanese (kanji/kana, or romaji converted to kana) matches forms by exact then prefix;
// anything else searches English glosses. Common words rank first.
export function search(db: DB, q: string, limit = 30): WordSummary[] {
  q = q.trim();
  if (!q) return [];
  limit = Math.min(Math.max(limit, 1), 100);
  const japanese = /[぀-ヿ㐀-鿿]/.test(q);
  const kana = !japanese && isRomaji(q) ? toHiragana(q) : null;
  const ids: number[] = [];
  const seen = new Set<number>();
  const push = (rows: { id: number }[]) => rows.forEach((r) => !seen.has(r.id) && (seen.add(r.id), ids.push(r.id)));

  for (const form of [japanese ? q : null, kana].filter(Boolean) as string[]) {
    push(db.prepare(
      `SELECT DISTINCT f.entry_id id FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
       WHERE f.text = ? ORDER BY e.common DESC, f.position LIMIT ?`,
    ).all(form, limit) as { id: number }[]);
    // Prefix match via an index-friendly range.
    push(db.prepare(
      `SELECT f.entry_id id FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
       WHERE f.text >= ? AND f.text < ? GROUP BY f.entry_id ORDER BY max(e.common) DESC, min(length(f.text)) LIMIT ?`,
    ).all(form, form + "￿", limit) as { id: number }[]);
  }
  if (!japanese) {
    const fts = q.replace(/["*^():]/g, " ").trim().split(/\s+/).map((t) => `"${t}"`).join(" ");
    if (fts) {
      push(db.prepare(
        `SELECT f.entry_id id FROM dict_gloss_fts f JOIN dict_entries e ON e.id = f.entry_id
         WHERE dict_gloss_fts MATCH ? ORDER BY e.common DESC, bm25(dict_gloss_fts) LIMIT ?`,
      ).all(fts, limit) as { id: number }[]);
    }
  }
  return wordSummaries(db, ids.slice(0, limit));
}

// Everything the word page and review cards show about one entry.
export function wordDetail(db: DB, id: number, w: JmdictWord, common: boolean) {
  // Words usually written in kana get no kanji breakdown: their kanji spelling is rare in real text.
  const kanaWord = usuallyKana(w);
  const chars = kanaWord ? [] : [...new Set([...headword(w)].filter(isKanji))];
  const flags = new Set([...w.kanji.flatMap((k) => k.tags), ...w.kana.flatMap((k) => k.tags)]);
  const meta = db.prepare(`SELECT jlpt, freq_rank FROM dict_entries WHERE id = ?`).get(id) as { jlpt: number | null; freq_rank: number | null };
  const head = headword(w);
  // Pitch accent for the headword with each of its readings (Kanjium); several patterns can be valid.
  const pitchQ = db.prepare(`SELECT patterns FROM pitch WHERE form = ? AND reading = ?`);
  const pitch = w.kana.slice(0, 3).flatMap((k) => {
    const row = (pitchQ.get(head, k.text) ?? pitchQ.get(k.text, k.text)) as { patterns: string } | undefined;
    return row ? [{ reading: k.text, patterns: row.patterns.split(",").map(Number).filter((n) => !Number.isNaN(n)) }] : [];
  });
  const kanjiReadings = kanaWord ? [] : (db.prepare(`SELECT kanji, reading FROM kanji_words WHERE entry_id = ? AND reading IS NOT NULL`).all(id) as
    { kanji: string; reading: string }[]);
  return {
    id, common, headword: head, word: w,
    jlpt: meta?.jlpt ?? null,
    commonOnNoList: meta?.jlpt == null && commonWord(id) ? { pathLevel: commonWord(id)!.level } : null, // server/pathWords.ts
    freqRank: meta?.freq_rank ?? null,
    pitch, kanjiReadings,
    usuallyKana: kanaWord && w.kanji.length > 0, // has kanji spellings, but they're rarely used
    // Japanese definitions: the built-in ones (Wiktionary) first, then dictionaries the learner imported.
    userDefinitions: [...wiktionaryDefinitions(db, id), ...lookupUserDicts(db, head, w.kana[0]?.text)],
    // Native recordings, keyed by Tatoeba sentence id, for the examples above.
    exampleAudio: Object.fromEntries(audioFor(db, w.sense.flatMap((s) => (s.examples ?? []).map((e) => Number(e.source.value))))),
    // A native recording of the word itself (Wikimedia Commons), of the reading shown first.
    wordAudio: wordAudioFor(db, id, w.kana[0]?.text),
    // Other real sentences using this word that have a native recording (good for listening).
    recordedSentences: recordedSentences(db, id),
    kanji: kanjiSummaries(db, chars),
    compositionNotes: Object.entries(NON_COMPOSITIONAL_TAGS).filter(([t]) => flags.has(t)).map(([, note]) => note),
    cards: itemCards(db, "vocab", String(id)).map((x) => ({ id: x.id, dimension: x.dimension, status: x.status, mastery: mastery(x), dueAt: x.due_at })),
    notes: (db.prepare(`SELECT notes FROM items WHERE kind = 'vocab' AND ref = ?`).get(String(id)) as { notes: string } | undefined)?.notes ?? "",
    source: { id: "jmdict", entry: id, url: `https://www.edrdg.org/jmwsgi/entr.py?svc=jmdict&q=${id}` },
  };
}

// Japanese definitions from Japanese Wiktionary (matched at import, server/import/wiktionary.ts),
// credited and linked to their page. Reference files built before them have no wikt_ja table: none.
const hasWikt = new WeakMap<DB, boolean>();
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
export const WIKT_DICTIONARY = "ウィクショナリー日本語版";
export const wiktPage = (page: string) => `https://ja.wiktionary.org/wiki/${encodeURIComponent(page)}`;
export function wiktionaryDefinitions(db: DB, entryId: number): Definitions[] {
  let ok = hasWikt.get(db);
  if (ok === undefined) {
    try { db.prepare(`SELECT entry_id FROM wikt_ja LIMIT 1`).get(); ok = true; } catch { ok = false; }
    hasWikt.set(db, ok);
  }
  if (!ok) return [];
  const row = db.prepare(`SELECT reading, pos, page, glosses FROM wikt_ja WHERE entry_id = ?`).get(entryId) as
    { reading: string; pos: string; page: string; glosses: string } | undefined;
  if (!row) return [];
  const glosses = json<string[]>(row.glosses);
  return [{
    dictionary: `${WIKT_DICTIONARY}${row.pos ? ` · ${row.pos}` : ""}`, dictionaryId: null, language: "ja", reading: row.reading,
    definitions: glosses.length > 1 ? glosses.map((g, i) => `${CIRCLED[i] ?? `${i + 1}.`} ${g}`) : glosses,
    credit: `ウィクショナリー「${row.page}」より (CC BY-SA 4.0, Wiktionary contributors)`, url: wiktPage(row.page),
  }];
}

// Up to `limit` real sentences containing the word that have a native recording, shortest first.
export function recordedSentences(db: DB, entryId: number, limit = 6) {
  const rows = db.prepare(
    `SELECT s.id, s.jp, s.en, sw.form FROM sentence_words sw JOIN sentences s ON s.id = sw.sentence_id
     WHERE sw.entry_id = ? AND EXISTS (SELECT 1 FROM sentence_audio a WHERE a.sentence_id = s.id)
     ORDER BY length(s.jp) LIMIT ?`,
  ).all(entryId, limit) as { id: number; jp: string; en: string | null; form: string }[];
  const audio = audioFor(db, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, audio: audio.get(r.id)! }));
}
