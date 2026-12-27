// Reading: split Japanese text into words (kuromoji, IPADIC), map each to its JMdict entry and to
// what the learner knows about it, plus the texts library, mined sentences and listening material.
import kuromoji from "kuromoji";
import { json, tx, type DB } from "./core/db.ts";
import { masteryMap, HttpError } from "./srs.ts";
import { wordSummaries } from "./dict.ts";
import { studyWord } from "./learn.ts";
import type { Mastery, WordSummary } from "../shared/model.ts";
import { audioFor } from "./audio.ts";
import type { Run } from "../shared/markedText.ts";
import { fromLevel } from "./pathWords.ts";

type KToken = kuromoji.IpadicFeatures;
type Tokenizer = kuromoji.Tokenizer<KToken>;

export interface Token {
  surface: string;
  base: string;          // dictionary form (食べ → 食べる)
  reading: string;       // hiragana reading of the surface ("" when unknown)
  pos: string;           // IPADIC part of speech (名詞, 動詞, 助詞...)
  entryId: number | null;
  mastery: Mastery;          // the word's meaning card
  readingMastery: Mastery;   // the word's reading card (drives "furigana on unknown words")
  ruby?: [string, string | null][]; // furigana written with the text (graded texts); otherwise worked out from the reading
  isContent: boolean;        // a word worth highlighting (not a particle, auxiliary, symbol or number)
}
export interface Sentence { start: number; text: string; tokens: Token[]; breaks: number }
export interface TextStats {
  contentWords: number;      // unique dictionary words
  known: number;             // ... whose meaning card has graduated (young/mature) or is marked known
  studying: number;          // ... being learned but not known yet
  knownPct: number;
  unknown: (WordSummary & { count: number; mastery: Mastery })[];  // not known, most frequent in this text first
}

// ---------- Tokenizer (built once, ~170 ms) ----------

// Where kuromoji's dictionary files are: a folder on the desktop, a URL in the phone app.
let dicPathOverride: string | null = null;
export function setDictionaryPath(path: string) {
  dicPathOverride = path;
  building = null;
}
async function nodeDicPath() {
  const { createRequire } = await import("node:module");
  const { dirname, join } = await import("node:path");
  return join(dirname(createRequire(import.meta.url).resolve("kuromoji/package.json")), "dict");
}

let building: Promise<Tokenizer> | null = null;
function tokenizer(): Promise<Tokenizer> {
  building ??= (async () => {
    const dicPath = dicPathOverride ?? (await nodeDicPath());
    return new Promise<Tokenizer>((resolve, reject) => kuromoji.builder({ dicPath }).build((err, t) => (err ? reject(err) : resolve(t))));
  })();
  building.catch(() => { building = null; });
  return building;
}

export function kataToHira(s: string) {
  return [...s].map((c) => { const cp = c.codePointAt(0)!; return cp >= 0x30a1 && cp <= 0x30f6 ? String.fromCodePoint(cp - 0x60) : c; }).join("");
}
const KANA = /^[ぁ-ゖァ-ヺー]+$/;
const JAPANESE = /[぀-ヿ㐀-鿿々]/;
export const KNOWN: Mastery[] = ["young", "mature", "known"];

// POS (and sub-POS) that are words to learn; particles, auxiliaries, symbols, fillers and dependent
// forms (ている's いる, suffixes, numbers) are not highlighted.
const CONTENT_POS = new Set(["名詞", "動詞", "形容詞", "副詞", "連体詞", "接続詞", "感動詞"]);
const NON_CONTENT_DETAIL = new Set(["非自立", "接尾", "数"]);
function isContentToken(t: KToken) {
  return CONTENT_POS.has(t.pos) && !NON_CONTENT_DETAIL.has(t.pos_detail_1) && JAPANESE.test(t.surface_form);
}

// Reading of the dictionary form from the surface reading: 食べ/たべ → 食べる/たべる, 行っ/いっ → 行く/いく.
function baseReading(surface: string, base: string, reading: string) {
  if (!reading) return null;
  if (surface === base) return reading;
  let i = 0;
  while (i < surface.length && i < base.length && surface[i] === base[i]) i++;
  const tail = kataToHira(surface.slice(i));
  if (!KANA.test(base.slice(i) || "あ")) return null;
  if (tail && (!KANA.test(tail) || !reading.endsWith(tail))) return null;
  return reading.slice(0, reading.length - tail.length) + kataToHira(base.slice(i));
}

interface Candidate { id: number; common: number; fcommon: number; position: number; freq: number | null; uk: number; kana: string }

// One analysis = one set of prepared statements and a per-call cache of form → entry lookups.
function entryMatcher(db: DB) {
  const q = db.prepare(
    `SELECT f.entry_id id, e.common, f.common fcommon, f.position, e.freq_rank freq,
            instr(coalesce(json_extract(e.data, '$.sense[0].misc'), ''), '"uk"') > 0 uk,
            json_extract(e.data, '$.kana') kana
     FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id WHERE f.text = ? LIMIT 40`,
  );
  const cache = new Map<string, Candidate[]>();
  const candidates = (text: string) => {
    let c = cache.get(text);
    if (!c) cache.set(text, (c = q.all(text) as unknown as Candidate[]));
    return c;
  };
  const kanaOf = new Map<number, string[]>();
  const readings = (c: Candidate) => {
    let r = kanaOf.get(c.id);
    if (!r) kanaOf.set(c.id, (r = json<{ text: string }[]>(c.kana).map((k) => kataToHira(k.text))));
    return r;
  };
  // Prefer an entry whose kana includes the token's reading, then common, then "usually kana" for
  // kana text, then real-world frequency, then the form's position within the entry.
  const pick = (text: string, reading: string | null) => {
    const cs = candidates(text);
    if (!cs.length) return null;
    const kanaText = KANA.test(text);
    const score = (c: Candidate) => [
      reading && readings(c).includes(reading) ? 1 : 0, c.common, c.fcommon, kanaText ? c.uk : 0, -(c.freq ?? 1e9), -c.position,
    ];
    let best = cs[0], bs = score(best);
    for (const c of cs.slice(1)) {
      const s = score(c);
      const i = s.findIndex((v, k) => v !== bs[k]);
      if (i >= 0 && s[i] > bs[i]) { best = c; bs = s; }
    }
    return best.id;
  };
  return (t: KToken): number | null => {
    const reading = t.reading && t.reading !== "*" ? kataToHira(t.reading) : null;
    const base = t.basic_form && t.basic_form !== "*" ? t.basic_form : null;
    if (base) {
      const id = pick(base, baseReading(t.surface_form, base, reading ?? ""));
      if (id) return id;
    }
    return pick(t.surface_form, reading);
  };
}

// Split after 。！？ (and closing quotes that follow them) and at newlines; newlines are counted, not kept.
export function splitSentences(text: string) {
  const out: { start: number; text: string; breaks: number }[] = [];
  const END = "。！？!?", CLOSE = "」』）)", NL = "\r\n";
  let pos = 0;
  while (pos < text.length) {
    let end = pos;
    while (end < text.length && !END.includes(text[end]) && !NL.includes(text[end])) end++;
    while (end < text.length && END.includes(text[end])) end++;
    while (end < text.length && CLOSE.includes(text[end]) && END.includes(text[end - 1] ?? "")) end++;
    let next = end;
    let breaks = 0;
    while (next < text.length && NL.includes(text[next])) { if (text[next] === "\n") breaks++; next++; }
    if (end > pos) out.push({ start: pos, text: text.slice(pos, end), breaks });
    else if (out.length) out[out.length - 1].breaks += breaks;
    pos = Math.max(next, pos + 1);
  }
  return out;
}

// Readings written with the text (shared/markedText.ts) win over the tokenizer's. A word it split in
// the middle of a written reading (二|人 for ふたり) becomes one word again.
interface RawToken { t: KToken; ruby?: [string, string | null][] }
function applyReadings(tokens: KToken[], start: number, runs: Run[]): RawToken[] {
  const out: RawToken[] = [];
  let at = start;
  for (let i = 0; i < tokens.length;) {
    const from = at, group = [tokens[i++]];
    at += group[0].surface_form.length;
    while (i < tokens.length && runs.some((r) => r.start < at && r.end > at)) { at += tokens[i].surface_form.length; group.push(tokens[i++]); }
    const mine = runs.filter((r) => r.start >= from && r.end <= at);
    if (!mine.length) { out.push(...group.map((t) => ({ t }))); continue; }
    const surface = group.map((t) => t.surface_form).join("");
    const ruby: [string, string | null][] = [];
    let p = from;
    const plain = (to: number) => { if (to > p) ruby.push([surface.slice(p - from, to - from), null]); };
    for (const r of mine) { plain(r.start); ruby.push([surface.slice(r.start - from, r.end - from), r.rt]); p = r.end; }
    plain(at);
    const reading = ruby.map(([text, rt]) => rt ?? kataToHira(text)).join("");
    const main = group.find(isContentToken) ?? group[0];
    out.push({ ruby, t: group.length === 1 ? { ...main, reading } : { ...main, surface_form: surface, basic_form: surface, reading } });
  }
  return out;
}

export async function tokenize(db: DB, text: string, runs?: Run[]): Promise<Sentence[]> {
  const tk = await tokenizer();
  const match = entryMatcher(db);
  const sentences = splitSentences(text).map((s) => ({
    ...s,
    raw: (runs ? applyReadings(tk.tokenize(s.text), s.start, runs) : tk.tokenize(s.text).map((t): RawToken => ({ t })))
      .map(({ t, ruby }) => ({ t, ruby, entryId: isContentToken(t) || t.pos === "接頭詞" ? match(t) : null })),
  }));
  const ids = [...new Set(sentences.flatMap((s) => s.raw.flatMap((r) => (r.entryId ? [String(r.entryId)] : []))))];
  const m = masteryMap(db, "vocab", ids);
  return sentences.map(({ raw, ...s }) => ({
    ...s,
    tokens: raw.map(({ t, ruby, entryId }) => {
      const mm = entryId ? m.get(String(entryId)) : undefined;
      return {
        surface: t.surface_form,
        base: t.basic_form && t.basic_form !== "*" ? t.basic_form : t.surface_form,
        reading: t.reading && t.reading !== "*" ? kataToHira(t.reading) : "",
        pos: t.pos,
        entryId,
        mastery: mm?.vocab_meaning ?? (mm && Object.keys(mm).length ? "new" : "none"),
        readingMastery: mm?.vocab_reading ?? mm?.vocab_meaning ?? "none",
        isContent: isContentToken(t),
        ...(ruby ? { ruby } : {}),
      } satisfies Token;
    }),
  }));
}

// Hiragana reading of a whole text (punctuation and spaces dropped; unknown tokens kept as written).
export async function readingOf(text: string) {
  const tk = await tokenizer();
  return tk.tokenize(text).filter((t) => t.pos !== "記号").map((t) => (t.reading && t.reading !== "*" ? kataToHira(t.reading) : kataToHira(t.surface_form))).join("");
}

export function textStats(db: DB, sentences: Sentence[]): TextStats {
  const counts = new Map<number, { count: number; mastery: Mastery }>();
  for (const s of sentences) for (const t of s.tokens) {
    if (!t.isContent || !t.entryId) continue;
    const c = counts.get(t.entryId);
    if (c) c.count++;
    else counts.set(t.entryId, { count: 1, mastery: t.mastery });
  }
  const all = [...counts.entries()];
  const known = all.filter(([, c]) => KNOWN.includes(c.mastery)).length;
  const studying = all.filter(([, c]) => !KNOWN.includes(c.mastery) && c.mastery !== "none").length;
  const unknownIds = all.filter(([, c]) => !KNOWN.includes(c.mastery))
    .sort((a, b) => b[1].count - a[1].count).slice(0, 300).map(([id]) => id);
  const freq = new Map((unknownIds.length
    ? db.prepare(`SELECT id, freq_rank FROM dict_entries WHERE id IN (${unknownIds.map(() => "?").join(",")})`).all(...unknownIds) as { id: number; freq_rank: number | null }[]
    : []).map((r) => [r.id, r.freq_rank ?? 1e9]));
  unknownIds.sort((a, b) => counts.get(b)!.count - counts.get(a)!.count || freq.get(a)! - freq.get(b)!);
  return {
    contentWords: all.length, known, studying,
    knownPct: all.length ? Math.round((known / all.length) * 100) : 0,
    unknown: wordSummaries(db, unknownIds).map((w) => ({ ...w, count: counts.get(w.id)!.count, mastery: counts.get(w.id)!.mastery })),
  };
}

export async function analyze(db: DB, text: string, runs?: Run[]) {
  const sentences = await tokenize(db, text, runs);
  return { sentences, stats: textStats(db, sentences) };
}

// ---------- Texts library ----------

export interface TextRow {
  id: number; title: string; body: string; source: string | null; source_url: string | null;
  created_at: number; last_read_at: number | null; position: number; finished_at: number | null;
}

export function listTexts(db: DB) {
  return db.prepare(
    `SELECT id, title, source, source_url, created_at, last_read_at, position, finished_at, length(body) length
     FROM texts ORDER BY coalesce(last_read_at, created_at) DESC`,
  ).all() as unknown as (Omit<TextRow, "body"> & { length: number })[];
}

export function getText(db: DB, id: number) {
  const row = db.prepare(`SELECT * FROM texts WHERE id = ?`).get(id) as unknown as TextRow | undefined;
  if (!row) throw new HttpError(404, `No text ${id}`);
  return row;
}

export function addText(db: DB, t: { title: string; body: string; source?: string | null; source_url?: string | null }, now = Date.now()) {
  return Number(db.prepare(`INSERT INTO texts (title, body, source, source_url, created_at) VALUES (?,?,?,?,?)`)
    .run(t.title, t.body, t.source ?? null, t.source_url ?? null, now).lastInsertRowid);
}

export function updateText(db: DB, id: number, patch: Partial<Pick<TextRow, "title" | "body" | "source" | "source_url">>) {
  getText(db, id);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !["title", "body", "source", "source_url"].includes(k)) continue;
    db.prepare(`UPDATE texts SET ${k} = ? WHERE id = ?`).run(v, id);
  }
  return getText(db, id);
}

// Reading history: where you are (character offset) and when you last read it.
export function saveProgress(db: DB, id: number, p: { position: number; finished?: boolean }, now = Date.now()) {
  const t = getText(db, id);
  const position = Math.max(0, Math.min(p.position, t.body.length));
  const finished = p.finished === undefined ? t.finished_at : p.finished ? (t.finished_at ?? now) : null;
  db.prepare(`UPDATE texts SET position = ?, finished_at = ?, last_read_at = ? WHERE id = ?`).run(position, finished, now, id);
  return { position, finished_at: finished, last_read_at: now };
}

// ---------- Mined sentences ----------

export interface MineInput {
  text: string; translation?: string | null; source?: string | null; source_url?: string | null; context?: string | null; entryIds: number[];
}

// Saving the same sentence again only adds any new words to the existing row.
export function mineSentence(db: DB, m: MineInput, now = Date.now()) {
  const text = m.text.trim();
  return tx(db, () => {
    const prev = db.prepare(`SELECT id, entry_ids FROM mined_sentences WHERE text = ?`).get(text) as { id: number; entry_ids: string } | undefined;
    if (prev) {
      const ids = [...new Set([...json<number[]>(prev.entry_ids), ...m.entryIds])];
      db.prepare(`UPDATE mined_sentences SET entry_ids = ? WHERE id = ?`).run(JSON.stringify(ids), prev.id);
      return { id: prev.id, duplicate: true };
    }
    const id = Number(db.prepare(
      `INSERT INTO mined_sentences (text, translation, source, source_url, context, entry_ids, origin, created_at) VALUES (?,?,?,?,?,?, 'app', ?)`,
    ).run(text, m.translation ?? null, m.source ?? null, m.source_url ?? null, m.context ?? null, JSON.stringify([...new Set(m.entryIds)]), now).lastInsertRowid);
    return { id, duplicate: false };
  });
}

export function listMined(db: DB, limit = 500) {
  const rows = db.prepare(`SELECT * FROM mined_sentences ORDER BY created_at DESC, id DESC LIMIT ?`).all(limit) as {
    id: number; text: string; translation: string | null; source: string | null; source_url: string | null; context: string | null;
    entry_ids: string; origin: string; created_at: number;
  }[];
  const parsed = rows.map((r) => ({ ...r, ids: json<number[]>(r.entry_ids) ?? [] }));
  const words = new Map(wordSummaries(db, [...new Set(parsed.flatMap((r) => r.ids))]).map((w) => [w.id, w]));
  return parsed.map(({ entry_ids: _e, ids, context, ...r }) => {
    // Yomitan notes store {audio, tags} as context; reader notes store plain text.
    let tags: string[] = [];
    let text = context;
    if (context?.startsWith("{")) {
      try { tags = (JSON.parse(context) as { tags?: string[] }).tags ?? []; text = null; } catch { /* plain text */ }
    }
    return { ...r, context: text, tags, words: ids.flatMap((id) => (words.has(id) ? [words.get(id)!] : [])) };
  });
}

export function studyMinedWord(db: DB, minedId: number, entryId: number) {
  const row = db.prepare(`SELECT entry_ids FROM mined_sentences WHERE id = ?`).get(minedId) as { entry_ids: string } | undefined;
  if (!row) throw new HttpError(404, `No mined sentence ${minedId}`);
  const { addedKanji } = studyWord(db, entryId, { origin: "mining" });
  const ids = json<number[]>(row.entry_ids) ?? [];
  if (!ids.includes(entryId)) db.prepare(`UPDATE mined_sentences SET entry_ids = ? WHERE id = ?`).run(JSON.stringify([...ids, entryId]), minedId);
  return { addedKanji };
}

// ---------- Listening material ----------

// Real Tatoeba sentences containing words you study (short ones first in the random pick), with
// the reading the dictation check compares against.
export async function listeningSentences(db: DB, o: { limit?: number; entryId?: number; maxLength?: number; recordedOnly?: boolean } = {}) {
  // Easiest first: fewest words that are neither studied nor N5/N4 ("hard"), then recorded
  // sentences, then shorter ones (with a little randomness so rounds differ).
  const rows = db.prepare(
    `WITH known(id) AS MATERIALIZED (SELECT CAST(ref AS INTEGER) FROM items WHERE kind = 'vocab'),
     cand AS MATERIALIZED (
       SELECT sw.sentence_id id, group_concat(sw.entry_id) ids FROM sentence_words sw JOIN sentences s ON s.id = sw.sentence_id
       WHERE ${o.entryId ? "sw.entry_id = ?" : "sw.entry_id IN (SELECT id FROM known)"} AND length(s.jp) <= ?
         ${o.recordedOnly ? "AND EXISTS (SELECT 1 FROM sentence_audio a WHERE a.sentence_id = s.id)" : ""}
       GROUP BY sw.sentence_id),
     hard AS (
       SELECT x.sentence_id id, count(*) n FROM sentence_words x JOIN dict_entries e ON e.id = x.entry_id
       WHERE x.sentence_id IN (SELECT id FROM cand) AND NOT coalesce(${fromLevel(4)}, 0) AND x.entry_id NOT IN (SELECT id FROM known)
       GROUP BY x.sentence_id)
     SELECT s.id, s.jp, s.en, c.ids FROM cand c JOIN sentences s ON s.id = c.id LEFT JOIN hard h ON h.id = c.id
     ORDER BY coalesce(h.n, 0), EXISTS (SELECT 1 FROM sentence_audio a WHERE a.sentence_id = s.id) DESC,
              length(s.jp) + abs(random() % 8) LIMIT ?`,
  ).all(...(o.entryId ? [o.entryId] : []), o.maxLength ?? 40, Math.min(o.limit ?? 20, 100)) as { id: number; jp: string; en: string | null; ids: string }[];
  const words = new Map(wordSummaries(db, [...new Set(rows.flatMap((r) => r.ids.split(",").map(Number)))]).map((w) => [w.id, w]));
  const audio = audioFor(db, rows.map((r) => r.id));
  const out = [];
  for (const r of rows) {
    out.push({
      id: r.id, jp: r.jp, en: r.en, reading: await readingOf(r.jp), audio: audio.get(r.id) ?? null,
      words: [...new Set(r.ids.split(",").map(Number))].flatMap((id) => (words.has(id) ? [words.get(id)!] : [])),
      source: { name: "Tatoeba", url: `https://tatoeba.org/en/sentences/show/${r.id}` },
    });
  }
  return out;
}
