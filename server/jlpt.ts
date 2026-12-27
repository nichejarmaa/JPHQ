// JLPT-style practice: question generators, practice tests and a multi-signal readiness view.
// Questions are Japanese HQ originals built from JMdict words, Tatoeba sentences and the grammar
// curriculum, modelled on the official question TYPES (漢字読み, 表記, 文脈規定, 文法形式の判断).
// They are not official JLPT questions, and the raw percentages are not JLPT scaled scores.
import { toHiragana } from "wanakana";
import { json, tx, type DB } from "./core/db.ts";
import { HttpError } from "./srs.ts";
import { isKanji } from "./import/components.ts";
import { align, candidateReadings } from "./import/align.ts";
import type { JmdictWord, KanjiData } from "../shared/model.ts";
import { MOCK, MOCK_DISCLAIMER, type Scoring } from "./jlptMock.ts";
import { bySeen, countSeen, newSeenId, recordSeen, seenKey, seenQuestions, type Seen } from "./jlptSeen.ts";
import { OFFICIAL_INDEX, OFFICIAL_SETS, officialFiles, officialPapers, type OfficialSet } from "./jlptOfficial.ts";
import { CONTENT_LABEL, TYPES, VOICE_LABEL, contentItems, typeInfo, type Item, type Line, type Part as ContentPart } from "./jlptContent.ts";

export const SECTIONS = ["kanji_reading", "orthography", "context", "grammar", "language", "reading", "listening"] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_INFO: Record<Section, { jp: string; label: string; instruction: string; experimental?: boolean }> = {
  kanji_reading: { jp: "漢字読み", label: "Kanji reading", instruction: "下線のことばの読み方として、いちばんよいものを選んでください。 Choose the reading of the underlined word." },
  orthography: { jp: "表記", label: "Orthography", instruction: "下線のことばを漢字で書くと、どれがいちばんよいですか。 Choose the kanji spelling of the underlined word." },
  context: { jp: "文脈規定", label: "Word in context", instruction: "（　　）に入るいちばんよいことばを選んでください。 Choose the word that best fills the blank." },
  grammar: { jp: "文法形式の判断", label: "Grammar form", instruction: "（　　）に入るいちばんよいものを選んでください。 Choose the grammar form that best fills the blank.", experimental: true },
  language: { jp: "語彙・文法", label: "More vocabulary and grammar", instruction: "（　　）に入れるのに最もよいもの、または問いに最もよい答えを、1・2・3・4から一つえらんでください。 Choose the best answer." },
  reading: { jp: "読解", label: "Reading", instruction: "つぎの文章を読んで、質問に答えてください。答えは、1・2・3・4から最もよいものを一つえらんでください。 Read the text and answer the question." },
  listening: { jp: "聴解", label: "Listening", instruction: "問題を聞いて、1から4（または1から3）の中から、最もよいものを一つえらんでください。 Listen and choose the best answer." },
};

export const DISCLAIMER =
  "Japanese HQ original practice — not official JLPT questions; scores are raw percentages, not JLPT scaled scores.";
export const OFFICIAL_SAMPLES = "https://www.jlpt.jp/e/samples/forlearners.html";

export interface Part { text: string; mark?: "underline" | "blank" }
export interface Explain {
  headword?: string;
  readings?: string[];
  glosses?: string[];
  level?: number | null;
  pattern?: string;
  meaning?: string;
  grammarSourceKind?: string;
  sentence?: { id: number; jp: string; en: string | null; url: string };
  why?: string;                 // original items: why the answer is right
  typeJp?: string;              // original items: the question type (問題), e.g. 言い換え類義
  choiceNotes: (string | null)[];
  source: string;
}
// Reading and 文章の文法: the text(s) the question is about. Listening: the script the device reads aloud.
export interface Passage { itemId: string; type: string; typeJp: string; texts: NonNullable<Item["texts"]> }
export interface Listen {
  itemId: string; type: string; typeJp: string; scene: string | null; intro: Line[]; lines: Line[];
  spokenChoices: boolean; voice: string;
  questions: string[];   // every question of the talk: all are read after it (統合理解 has two)
}
export interface Question {
  id: string;
  section: Section;
  instruction: string;
  parts: Part[];
  choices: string[];
  answer: number;
  ref: { kind: "vocab"; id: number } | { kind: "grammar"; id: string } | { kind: "content"; id: string };
  explain: Explain;
  passage?: Passage;
  listen?: Listen;
  typeJp?: string;    // original items: the question type (問題)
  scoring?: Scoring;  // mock exams: the official scoring section the question counts toward
}
interface Answer { choice: number; ms: number; at: number }

// ---------- Seeded randomness (same seed + same data → same test) ----------

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rand = () => number;
function shuffle<T>(r: Rand, xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- Kana helpers ----------

const ROWS: Record<string, string> = {
  a: "あかさたなはまやらわがざだばぱゃぁ",
  i: "いきしちにひみりぎじぢびぴぃ",
  u: "うくすつぬふむゆるぐずづぶぷゅぅ",
  e: "えけせてねへめれげぜでべぺぇ",
  o: "おこそとのほもよろをごぞどぼぽょぉ",
};
const vowelOf = (ch: string) => Object.keys(ROWS).find((v) => ROWS[v].includes(ch));
const VOICE_PAIRS = ["かが", "きぎ", "くぐ", "けげ", "こご", "さざ", "しじ", "すず", "せぜ", "そぞ", "ただ", "てで", "とど",
  "はばぱ", "ひびぴ", "ふぶぷ", "へべぺ", "ほぼぽ"];
const GEMINABLE = new Set([..."かきくけこさしすせそたちつてとぱぴぷぺぽ"]);
const SMALL = new Set([..."ゃゅょぁぃぅぇぉっゎ"]);
const HIRAGANA = /^[ぁ-ゖ]+$/;

function wellFormed(s: string) {
  if (!HIRAGANA.test(s) || SMALL.has(s[0]) || s[0] === "ん" || s.endsWith("っ") || s.includes("っっ")) return false;
  for (let i = 0; i < s.length - 1; i++) if (s[i] === "っ" && !GEMINABLE.has(s[i + 1])) return false;
  return true;
}

// Misreadings learners actually make: long/short vowel, voicing, and gemination (small っ) changes.
export function kanaAlterations(r: string): { text: string; kind: string }[] {
  const out: { text: string; kind: string }[] = [];
  const add = (text: string, kind: string) => out.push({ text, kind });
  for (let i = 0; i < r.length; i++) {
    const ch = r[i], next = r[i + 1], v = vowelOf(ch);
    // Long ↔ short vowel.
    if ((v === "o" || v === "u") && next === "う") add(r.slice(0, i + 1) + r.slice(i + 2), "long vowel shortened");
    else if (v === "e" && next === "い") add(r.slice(0, i + 1) + r.slice(i + 2), "long vowel shortened");
    else if ((v === "o" || v === "u") && !"あいうえお".includes(ch) && !"あいうえおん".includes(next ?? "") && !SMALL.has(next ?? "")) add(r.slice(0, i + 1) + "う" + r.slice(i + 1), "vowel lengthened");
    // Voicing.
    for (const p of VOICE_PAIRS) {
      const at = p.indexOf(ch);
      if (at < 0) continue;
      for (const alt of p) if (alt !== ch) add(r.slice(0, i) + alt + r.slice(i + 1), at === 0 ? "voicing added" : "voicing changed");
    }
    // Gemination.
    if (ch === "っ") add(r.slice(0, i) + r.slice(i + 1), "small っ removed");
    else if (i > 0 && GEMINABLE.has(ch) && r[i - 1] !== "っ" && r[i - 1] !== "ん" && !SMALL.has(r[i - 1])) add(r.slice(0, i) + "っ" + r.slice(i), "small っ added");
  }
  return out.filter((x) => wellFormed(x.text));
}

// ---------- Word data ----------

interface Word { id: number; w: JmdictWord; level: number | null; common: boolean }
const RARE_FORM = ["rK", "iK", "oK", "sK", "ik", "ok", "rk", "sk"];

function loadWords(db: DB, ids: number[]): Map<number, Word> {
  const out = new Map<number, Word>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    if (!chunk.length) continue;
    for (const r of db.prepare(`SELECT id, common, jlpt, data FROM dict_entries WHERE id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as
      { id: number; common: number; jlpt: number | null; data: string }[]) {
      out.set(r.id, { id: r.id, w: json<JmdictWord>(r.data), level: r.jlpt, common: r.common === 1 });
    }
  }
  return out;
}

const glossesOf = (w: JmdictWord, n = 3) => w.sense.slice(0, n).map((s) => s.gloss.map((g) => g.text).join(", "));
const usuallyKana = (w: JmdictWord) => w.sense[0]?.misc.includes("uk") ?? false;
const kanaFor = (w: JmdictWord, kanji: string) =>
  w.kana.filter((k) => !k.tags.some((t) => RARE_FORM.includes(t)) && (k.appliesToKanji.includes("*") || k.appliesToKanji.includes(kanji)));
// The spelling a learner is expected to know: the first non-rare kanji form, unless the word is usually kana.
function mainKanji(w: JmdictWord) {
  if (usuallyKana(w)) return null;
  const k = w.kanji.find((x) => !x.tags.some((t) => RARE_FORM.includes(t)) && [...x.text].some(isKanji));
  return k?.text ?? null;
}

const STOP = new Set("a an the to of be in on at for with by from as or and one s o t someone something somebody oneself sth etc e g i.e up out off into it its is not no".split(" "));
function glossTokens(w: JmdictWord) {
  const t = new Set<string>();
  for (const s of w.sense.slice(0, 2)) for (const g of s.gloss) {
    for (const x of g.text.toLowerCase().replace(/\([^)]*\)/g, " ").split(/[^a-z]+/)) if (x.length > 1 && !STOP.has(x)) t.add(x);
  }
  return t;
}
const overlaps = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));

// Splits a spelling into its kanji stem and trailing okurigana: 食べる → 食べ + る.
function splitTail(s: string) {
  const chars = [...s];
  let i = chars.length;
  while (i > 0 && !isKanji(chars[i - 1]) && chars[i - 1] !== "々") i--;
  return { stem: chars.slice(0, i).join(""), tail: chars.slice(i).join("") };
}

// A sentence where the word appears as `form`, with that form's reading worked out from the
// dictionary spelling (handles inflected forms such as 食べた from 食べる/たべる).
interface Usage { sid: number; jp: string; en: string | null; form: string; formReading: string; tail: string; formTail: string }
function usages(db: DB, entryId: number, spelling: string, reading: string): Usage[] {
  const { stem, tail } = splitTail(spelling);
  if (!reading.endsWith(tail)) return [];
  const stemReading = reading.slice(0, reading.length - tail.length);
  const rows = db.prepare(
    `SELECT s.id, s.jp, s.en, sw.form FROM sentence_words sw JOIN sentences s ON s.id = sw.sentence_id WHERE sw.entry_id = ? ORDER BY s.id`,
  ).all(entryId) as { id: number; jp: string; en: string | null; form: string }[];
  return rows.flatMap((r) => {
    if (!r.form.startsWith(stem) || !r.jp.includes(r.form) || r.jp.length > 60) return [];
    const formTail = r.form.slice(stem.length);
    if (formTail && !HIRAGANA.test(formTail)) return [];
    return [{ sid: r.id, jp: r.jp, en: r.en, form: r.form, formReading: stemReading + formTail, tail, formTail }];
  });
}
// Re-inflects a dictionary-form alternative the same way the sentence inflects the answer.
function inflect(s: string, u: Pick<Usage, "tail" | "formTail">) {
  return s.endsWith(u.tail) ? s.slice(0, s.length - u.tail.length) + u.formTail : null;
}

function markIn(jp: string, form: string, replacement: string, mark: Part["mark"]): Part[] {
  const i = jp.indexOf(form);
  return [{ text: jp.slice(0, i) }, { text: replacement, mark }, { text: jp.slice(i + form.length) }].filter((p) => p.text || p.mark);
}
const sentenceRef = (u: { sid: number; jp: string; en: string | null }) =>
  ({ id: u.sid, jp: u.jp, en: u.en, url: `https://tatoeba.org/en/sentences/show/${u.sid}` });

// ---------- Kanji reference caches (reference data only changes on re-import) ----------

interface KanjiRef {
  readingsOf: (k: string) => ReturnType<typeof candidateReadings>;
  sameOn: Map<string, string[]>;   // on'yomi (katakana) → kanji with that reading
}
const kanjiCache = new WeakMap<DB, KanjiRef>();
function kanjiRef(db: DB): KanjiRef {
  let k = kanjiCache.get(db);
  if (k) return k;
  const readings = new Map<string, ReturnType<typeof candidateReadings>>();
  const sameOn = new Map<string, string[]>();
  for (const r of db.prepare(`SELECT literal, data FROM kanji`).all() as { literal: string; data: string }[]) {
    const d = json<KanjiData>(r.data);
    readings.set(r.literal, candidateReadings(d.on, d.kun));
    for (const on of d.on) sameOn.set(on, [...(sameOn.get(on) ?? []), r.literal]);
  }
  k = { readingsOf: (c) => readings.get(c) ?? [], sameOn };
  kanjiCache.set(db, k);
  return k;
}

// Kanji a learner at this level is expected to have met: those in the main spelling of words at
// this level or easier. Swapped-in kanji come only from here, so distractors look plausible.
const levelKanjiCache = new WeakMap<DB, Map<number, Set<string>>>();
function levelKanji(db: DB, level: number) {
  const per = levelKanjiCache.get(db) ?? new Map<number, Set<string>>();
  levelKanjiCache.set(db, per);
  let set = per.get(level);
  if (!set) {
    set = new Set<string>();
    for (const r of db.prepare(`SELECT data FROM dict_entries WHERE jlpt >= ?`).all(level) as { data: string }[]) {
      for (const ch of mainKanji(json<JmdictWord>(r.data)) ?? "") if (isKanji(ch)) set.add(ch);
    }
    per.set(level, set);
  }
  return set;
}

// Kanji segments of a reading: 火山/かざん → [{kanji 火, か, 0..1}, {kanji 山, ざん, 1..3}].
function segments(db: DB, spelling: string, reading: string) {
  const al = align(spelling, reading, kanjiRef(db).readingsOf);
  if (!al) return null;
  const out: { kanji: string; base: string; type: "on" | "kun"; start: number; end: number; index: number }[] = [];
  let ri = 0, ai = 0;
  [...spelling].forEach((ch, index) => {
    if (isKanji(ch) || ch === "々") {
      const a = al[ai++];
      out.push({ kanji: a.kanji, base: a.base, type: a.type, start: ri, end: ri + a.reading.length, index });
      ri += a.reading.length;
    } else ri += toHiragana(ch).length;
  });
  return out;
}

// Readings a kanji takes in common words, most used first, each with an example word.
function readingsInWords(db: DB, kanji: string) {
  const rows = db.prepare(
    `SELECT kw.reading, json_extract(e.data, '$.kanji[0].text') ex FROM kanji_words kw JOIN dict_entries e ON e.id = kw.entry_id
     WHERE kw.kanji = ? AND kw.common = 1 AND kw.reading IS NOT NULL ORDER BY e.freq_rank IS NULL, e.freq_rank LIMIT 400`,
  ).all(kanji) as { reading: string; ex: string }[];
  const by = new Map<string, { base: string; surface: string; example: string; n: number }>();
  for (const r of rows) {
    const surface = toHiragana(r.reading.replace(/-/g, "").split(".")[0]);
    const x = by.get(r.reading) ?? { base: r.reading, surface, example: r.ex, n: 0 };
    x.n++;
    by.set(r.reading, x);
  }
  return [...by.values()].sort((a, b) => b.n - a.n);
}

// Every reading of every entry spelled `spelling`: none of these may ever be a distractor.
export function validReadings(db: DB, spelling: string) {
  const ids = (db.prepare(`SELECT DISTINCT entry_id id FROM dict_forms WHERE text = ? AND kind = 'kanji'`).all(spelling) as { id: number }[]).map((r) => r.id);
  return new Set([...loadWords(db, ids).values()].flatMap((x) => x.w.kana.map((k) => toHiragana(k.text))));
}

// ---------- Generators ----------

export // seen: questions met before. freshFirst (mocks): generated questions avoid them too, not only written items.
interface GenContext { db: DB; level: number; r: Rand; used: Set<number>; seen?: Map<string, Seen>; freshFirst?: boolean }
type Gen = Omit<Question, "id" | "instruction">;

function pick4(r: Rand, correct: string, distractors: { text: string; note: string | null }[]) {
  const all = shuffle(r, [{ text: correct, note: null as string | null, ok: true }, ...distractors.map((d) => ({ ...d, ok: false }))]);
  return { choices: all.map((x) => x.text), answer: all.findIndex((x) => x.ok), notes: all.map((x) => x.note) };
}

function vocabExplain(x: Word, spelling: string | null, notes: (string | null)[], u?: Usage | null): Explain {
  return {
    headword: spelling ?? x.w.kana[0]?.text,
    readings: (spelling ? kanaFor(x.w, spelling) : x.w.kana).map((k) => k.text).slice(0, 3),
    glosses: glossesOf(x.w),
    level: x.level,
    sentence: u ? sentenceRef(u) : undefined,
    choiceNotes: notes,
    source: "Word: JMdict (EDRDG, CC BY-SA 4.0). Level: Waller list (unofficial)." + (u ? " Sentence: Tatoeba (CC BY 2.0 FR)." : ""),
  };
}

export function genKanjiReading(c: GenContext, x: Word): Gen | null {
  const K = mainKanji(x.w);
  if (!K) return null;
  const R = kanaFor(x.w, K)[0]?.text;
  if (!R || !HIRAGANA.test(R)) return null;
  const valid = validReadings(c.db, K);
  valid.add(R);
  const us = usages(c.db, x.id, K, R);
  const u = us.length ? us[Math.floor(c.r() * us.length)] : null;
  const { tail } = splitTail(K);
  const show = (d: string) => (u ? inflect(d, u) : d);

  const cands: { text: string; note: string; sub: boolean }[] = [];
  // Another reading of one of the word's kanji, taken from real words that use it.
  for (const seg of segments(c.db, K, R) ?? []) {
    for (const alt of readingsInWords(c.db, seg.kanji).slice(0, 6)) {
      // Similar length keeps the option plausible (大好き → おおすき, not → だいこのき-style oddities).
      if (alt.base === seg.base || Math.abs(alt.surface.length - (seg.end - seg.start)) > 1) continue;
      const d = R.slice(0, seg.start) + alt.surface + R.slice(seg.end);
      cands.push({ text: d, sub: true, note: `${seg.kanji} is read ${alt.surface} in other words (e.g. ${alt.example}), but not in ${K}.` });
    }
  }
  for (const a of kanaAlterations(R)) cands.push({ text: a.text, sub: false, note: `Not a reading of ${K} (${a.kind}).` });

  const seen = new Set<string>();
  const ok = cands.filter((d) => {
    if (!d.text.endsWith(tail) || !wellFormed(d.text) || valid.has(d.text) || seen.has(d.text)) return false;
    seen.add(d.text);
    return true;
  });
  const subs = shuffle(c.r, ok.filter((d) => d.sub)).slice(0, 2);
  // Inserting a small っ is the least natural misreading, so it is used last.
  const alts = shuffle(c.r, ok.filter((d) => !d.sub)).sort((a, b) => Number(a.note.includes("っ added")) - Number(b.note.includes("っ added")));
  const chosen = [...subs, ...alts].slice(0, 3);
  if (chosen.length < 3) return null;
  const correct = show(R)!;
  const q = pick4(c.r, correct, chosen.map((d) => ({ text: show(d.text)!, note: d.note })));
  if (new Set(q.choices).size !== 4) return null;
  return {
    section: "kanji_reading",
    parts: u ? markIn(u.jp, u.form, u.form, "underline") : [{ text: K, mark: "underline" }],
    choices: q.choices, answer: q.answer,
    ref: { kind: "vocab", id: x.id },
    explain: vocabExplain(x, K, q.notes, u),
  };
}

export function genOrthography(c: GenContext, x: Word): Gen | null {
  const K = mainKanji(x.w);
  if (!K) return null;
  const R = kanaFor(x.w, K)[0]?.text;
  if (!R || !HIRAGANA.test(R)) return null;
  const own = new Set(x.w.kanji.map((k) => k.text));
  const mine = glossTokens(x.w);
  const us = usages(c.db, x.id, K, R);
  const u = us.length ? us[Math.floor(c.r() * us.length)] : null;
  const { stem, tail } = splitTail(K);
  const show = (s: string) => (u ? inflect(s, u) : s);
  const kref = kanjiRef(c.db);
  const known = levelKanji(c.db, c.level);

  // A spelling is unusable if it belongs to this entry, or to another entry with this reading
  // whose meaning overlaps (e.g. 暖かい/温かい): both could be defended as correct.
  const formsQ = c.db.prepare(`SELECT DISTINCT entry_id id FROM dict_forms WHERE text = ? AND kind = 'kanji'`);
  const usable = (s: string) => {
    if (own.has(s)) return false;
    const ids = (formsQ.all(s) as { id: number }[]).map((r) => r.id);
    for (const other of loadWords(c.db, ids).values()) {
      if (other.id === x.id) return false;
      if (kanaFor(other.w, s).some((k) => k.text === R) && overlaps(glossTokens(other.w), mine)) return false;
    }
    return true;
  };

  const cands: { text: string; note: string; homophone: boolean }[] = [];
  // Homophones: other words read the same way.
  const homIds = (c.db.prepare(
    `SELECT DISTINCT f.entry_id id FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
     WHERE f.text = ? AND f.kind = 'kana' AND f.entry_id != ? AND e.common = 1 ORDER BY e.common DESC, e.freq_rank IS NULL, e.freq_rank LIMIT 30`,
  ).all(R, x.id) as { id: number }[]).map((r) => r.id);
  for (const h of loadWords(c.db, homIds).values()) {
    if (overlaps(glossTokens(h.w), mine)) continue;
    for (const k of h.w.kanji) {
      // Only spellings whose usual reading is R (not 背負う, whose usual reading is せおう, for しょう).
      if (k.tags.some((t) => RARE_FORM.includes(t)) || kanaFor(h.w, k.text)[0]?.text !== R) continue;
      cands.push({ text: k.text, homophone: true, note: `${k.text} (${R}) is a different word: ${glossesOf(h.w, 1)[0]}.` });
    }
  }
  // One kanji swapped for a look-alike or for a common kanji with the same on'yomi.
  const segs = segments(c.db, K, R) ?? [];
  const lookQ = c.db.prepare(`SELECT other k FROM kanji_lookalikes WHERE kanji = ? UNION SELECT kanji FROM kanji_lookalikes WHERE other = ?`);
  [...stem].forEach((ch, i) => {
    if (!isKanji(ch)) return;
    const swap = (k2: string, why: string) => {
      const chars = [...K];
      chars[i] = k2;
      cands.push({ text: chars.join(""), homophone: false, note: `${k2} ${why} ${ch}; ${chars.join("")} is not how ${R} is written here.` });
    };
    for (const { k } of lookQ.all(ch, ch) as { k: string }[]) if (known.has(k)) swap(k, "looks like");
    const seg = segs.find((s) => s.index === i);
    if (seg?.type === "on") for (const k of kref.sameOn.get(seg.base) ?? []) if (k !== ch && known.has(k)) swap(k, `is also read ${toHiragana(seg.base)}, like`);
  });

  const seen = new Set<string>();
  const ok = cands.filter((d) => {
    if (seen.has(d.text) || !d.text.endsWith(tail) || !show(d.text) || !usable(d.text)) return false;
    seen.add(d.text);
    return true;
  });
  const hom = shuffle(c.r, ok.filter((d) => d.homophone)).slice(0, 2);
  const swaps = shuffle(c.r, ok.filter((d) => !d.homophone));
  const chosen = [...hom, ...swaps].slice(0, 3);
  if (chosen.length < 3) return null;
  const q = pick4(c.r, show(K)!, chosen.map((d) => ({ text: show(d.text)!, note: d.note })));
  if (new Set(q.choices).size !== 4) return null;
  return {
    section: "orthography",
    parts: u ? markIn(u.jp, u.form, u.formReading, "underline") : [{ text: R, mark: "underline" }],
    choices: q.choices, answer: q.answer,
    ref: { kind: "vocab", id: x.id },
    explain: vocabExplain(x, K, q.notes, u),
  };
}

// Broad part of speech, for choosing same-kind distractors.
function posGroup(w: JmdictWord) {
  const t = w.sense[0]?.partOfSpeech ?? [];
  if (t.some((p) => /^(v1|v5|vk|vz|vs-i|vs-s)/.test(p))) return "verb";
  if (t.some((p) => p === "adj-i" || p === "adj-ix")) return "adj-i";
  if (t.includes("adj-na")) return "adj-na";
  if (t.some((p) => p === "adv" || p === "adv-to")) return "adv";
  if (t.some((p) => p === "n" || p === "n-t" || p === "n-adv")) return "noun";
  return null;
}

interface PoolWord { id: number; group: string; kanji: string | null; kana: string; forms: string[]; tokens: Set<string>; gloss: string; common: boolean }
const poolCache = new WeakMap<DB, Map<number, PoolWord[]>>();
function levelPool(db: DB, level: number): PoolWord[] {
  const per = poolCache.get(db) ?? new Map<number, PoolWord[]>();
  poolCache.set(db, per);
  let p = per.get(level);
  if (p) return p;
  p = (db.prepare(`SELECT id, common, data FROM dict_entries WHERE jlpt = ? ORDER BY id`).all(level) as { id: number; common: number; data: string }[])
    .flatMap((row) => {
      const w = json<JmdictWord>(row.data);
      const group = posGroup(w);
      if (!group || !w.kana[0]) return [];
      return [{ id: row.id, group, kanji: mainKanji(w), kana: w.kana[0].text, forms: [...w.kanji, ...w.kana].map((f) => f.text),
        tokens: glossTokens(w), gloss: glossesOf(w, 1)[0] ?? "", common: row.common === 1 }];
    });
  per.set(level, p);
  return p;
}

export function genContext(c: GenContext, x: Word): Gen | null {
  const group = posGroup(x.w);
  if (!group) return null;
  const forms = new Set([...x.w.kanji, ...x.w.kana].map((f) => f.text));
  const rows = c.db.prepare(
    `SELECT s.id sid, s.jp, s.en, sw.form FROM sentence_words sw JOIN sentences s ON s.id = sw.sentence_id WHERE sw.entry_id = ? ORDER BY s.id`,
  ).all(x.id) as { sid: number; jp: string; en: string | null; form: string }[];
  // Dictionary-form uses only, appearing once, so every option fits grammatically.
  const ok = rows.filter((s) => forms.has(s.form) && [...s.form].length >= 2 && s.jp.split(s.form).length === 2 && s.jp.length <= 60);
  if (!ok.length) return null;
  const s = ok[Math.floor(c.r() * ok.length)];
  const kanjiStyle = [...s.form].some(isKanji);
  const script = (t: string) => ([...t].some(isKanji) ? "kanji" : /^[ァ-ヺー]+$/.test(t) ? "katakana" : "hiragana");
  const mine = glossTokens(x.w);
  const display = (p: PoolWord) => (kanjiStyle ? p.kanji ?? p.kana : p.kana);
  const pool = levelPool(c.db, c.level).filter((p) =>
    p.id !== x.id && p.group === group && !overlaps(p.tokens, mine) && !p.forms.some((f) => s.jp.includes(f)) && display(p) !== s.form);
  const seen = new Set<string>([s.form]);
  // Same script as the answer first (kanji with kanji, katakana loanwords with loanwords), common words first.
  const rank = (p: PoolWord) => (script(p.kanji ?? p.kana) === script(s.form) ? 0 : 2) + (p.common ? 0 : 1);
  const chosen = shuffle(c.r, pool).sort((a, b) => rank(a) - rank(b)).filter((p) => {
    const d = display(p);
    if (seen.has(d)) return false;
    seen.add(d);
    return true;
  }).slice(0, 12);
  const three = shuffle(c.r, chosen).slice(0, 3);
  if (three.length < 3) return null;
  const q = pick4(c.r, s.form, three.map((p) => ({ text: display(p), note: `${display(p)}${display(p) !== p.kana ? ` (${p.kana})` : ""}: ${p.gloss}` })));
  return {
    section: "context",
    parts: markIn(s.jp, s.form, "（　　）", "blank"),
    choices: q.choices, answer: q.answer,
    ref: { kind: "vocab", id: x.id },
    explain: vocabExplain(x, kanjiStyle ? s.form : mainKanji(x.w), q.notes, { ...s, formReading: "", tail: "", formTail: "" }),
  };
}

// ---------- Grammar ----------

interface GrammarPoint { id: string; level: number; pattern: string; meaning: string; re: RegExp; sourceKind: string; similar: string[]; examples: { sid: number; jp: string; en: string | null }[]; rep: string | null }

// A pattern's own form when it is plain kana (〜てから → てから); null for patterns like 〜前に.
export function patternForm(pattern: string) {
  const head = pattern.split(/\s*[/／(（]/)[0].trim();
  // A 〜 after the start means the form is split around a slot (お〜になる): no single kana form.
  if (/[〜～]/.test(head.replace(/^[〜～]/, ""))) return null;
  const f = head.replace(/[〜～\s]/g, "");
  return /^[ぁ-ゖ]{2,}$/.test(f) ? f : null;
}
// Two-slot patterns (〜より〜のほうが) can't be shown as one blank.
const multiSlot = (pattern: string) => (pattern.split(/\s*[/／(（]/)[0].match(/[〜～]/g)?.length ?? 0) > 1;

function grammarPoints(db: DB, level: number): GrammarPoint[] {
  const rows = db.prepare(`SELECT id, level, data, source_kind FROM grammar_points WHERE level = ? ORDER BY id`).all(level) as
    { id: string; level: number; data: string; source_kind: string }[];
  const exQ = db.prepare(`SELECT s.id sid, s.jp, s.en FROM grammar_examples g JOIN sentences s ON s.id = g.sentence_id WHERE g.grammar_id = ? ORDER BY length(s.jp), s.id LIMIT 40`);
  return rows.flatMap((r) => {
    const d = json<{ pattern: string; meaning: string; match?: string | null; similar?: string[]; contrasts?: { with: string }[] }>(r.data);
    if (!d.match || multiSlot(d.pattern)) return [];
    let re: RegExp;
    try { re = new RegExp(d.match); } catch { return []; }
    const examples = exQ.all(r.id) as { sid: number; jp: string; en: string | null }[];
    // As a distractor a point is shown by its own kana form only; regex matches are often cut
    // mid-word (になっ, へ行) and would look wrong for reasons unrelated to grammar.
    const rep = patternForm(d.pattern);
    return [{ id: r.id, level: r.level, pattern: d.pattern, meaning: d.meaning, re, sourceKind: r.source_kind, examples, rep,
      similar: [...(d.similar ?? []), ...(d.contrasts ?? []).map((x) => x.with)] }];
  });
}

export function genGrammar(c: GenContext, g: GrammarPoint, points: GrammarPoint[]): Gen | null {
  for (const e of shuffle(c.r, g.examples).slice(0, 6)) {
    const m = g.re.exec(e.jp);
    if (!m || !m[0] || m[0].length < 2) continue;
    // Blank just the pattern's own form when the match contains it (読んでから: only てから), so
    // the answer has the same shape as the distractors.
    const pf = patternForm(g.pattern);
    const at = pf && m[0].includes(pf) ? m.index + m[0].indexOf(pf) : m.index;
    const correct = (pf && m[0].includes(pf) ? pf : m[0]).replace(/[。、！？!?]+$/, "");
    // Skip matches cut off mid-word (たかっ, 行) rather than show a truncated answer.
    if (correct.length < 2 || correct.endsWith("っ") || isKanji(correct.at(-1)!)) continue;
    const before = e.jp.slice(0, at), after = e.jp.slice(at + correct.length);
    const seen = new Set([correct]);
    const ok = shuffle(c.r, points.filter((p) => p.id !== g.id && p.rep)).filter((p) => {
      const rep = p.rep!;
      if (seen.has(rep)) return false;
      // If the target pattern still matches at the same place, the "distractor" is the same grammar.
      const filled = before + rep + after;
      const again = new RegExp(g.re.source, "g");
      for (let mm = again.exec(filled); mm; mm = again.exec(filled)) {
        if (mm.index <= before.length && mm.index + mm[0].length >= before.length) return false;
        if (mm[0] === "") again.lastIndex++;
      }
      seen.add(rep);
      return true;
    });
    // Points the curriculum lists as similar/contrasting are left out: they are the likeliest to be
    // defensible answers too (見てみましょう / 見てみませんか).
    const three = ok.filter((p) => !g.similar.includes(p.id)).slice(0, 3);
    if (three.length < 3) continue;
    const q = pick4(c.r, correct, three.map((p) => ({ text: p.rep!, note: `${p.rep} — ${p.pattern}: ${p.meaning}` })));
    return {
      section: "grammar",
      parts: [{ text: before }, { text: "（　　）", mark: "blank" as const }, { text: after }].filter((p) => p.text),
      choices: q.choices, answer: q.answer,
      ref: { kind: "grammar", id: g.id },
      explain: {
        pattern: g.pattern, meaning: g.meaning, grammarSourceKind: g.sourceKind, level: g.level,
        sentence: sentenceRef(e), choiceNotes: q.notes,
        source: `Grammar point: Japanese HQ curriculum (${g.sourceKind === "ai" ? "AI-drafted, unreviewed" : g.sourceKind}). Sentence: Tatoeba (CC BY 2.0 FR). Experimental: a blank can sometimes admit more than one answer.`,
      },
    };
  }
  return null;
}

// ---------- Target selection ----------

// Learner weighting: words you're struggling with (learning/relearning or failed in the last 30
// days) come up most, unstudied and young words next, mature/known words least.
function weights(db: DB): Map<number, number> {
  const out = new Map<number, number>();
  const rows = db.prepare(
    `SELECT i.ref, c.status, c.state, json_extract(c.fsrs, '$.stability') st,
       EXISTS (SELECT 1 FROM review_logs l WHERE l.card_id = c.id AND l.rating = 1 AND l.reviewed_at > ?) failed
     FROM items i JOIN cards c ON c.item_id = i.id WHERE i.kind = 'vocab' AND c.dimension IN ('vocab_meaning','vocab_reading')`,
  ).all(Date.now() - 30 * 86400_000) as { ref: string; status: string; state: number; st: number | null; failed: number }[];
  for (const r of rows) {
    const id = Number(r.ref);
    const w = r.failed || r.state === 1 || r.state === 3 ? 3 : r.status === "known" || (r.state === 2 && (r.st ?? 0) >= 21) ? 1 : 2;
    out.set(id, Math.max(out.get(id) ?? 0, w));
  }
  return out;
}

export function orderedTargets(db: DB, level: number, r: Rand, weakFirst: boolean) {
  const ids = (db.prepare(`SELECT id FROM dict_entries WHERE jlpt = ? ORDER BY id`).all(level) as { id: number }[]).map((x) => x.id);
  const w = weakFirst ? weights(db) : new Map<number, number>();
  // Weighted shuffle (Efraimidis–Spirakis): deterministic for a seed.
  return ids.map((id) => ({ id, key: Math.pow(r(), 1 / (w.get(id) ?? 2)) })).sort((a, b) => b.key - a.key).map((x) => x.id);
}

export interface BuildOptions { level: number; sections: Section[]; count: number; seed?: number; weakFirst?: boolean }

export function buildQuestions(db: DB, o: BuildOptions): { questions: Question[]; notes: string[]; seed: number } {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const r = rng(seed);
  const sections = SECTIONS.filter((s) => o.sections.includes(s));
  const per = new Map(sections.map((s, i) => [s, Math.floor(o.count / sections.length) + (i < o.count % sections.length ? 1 : 0)]));
  const ctx: GenContext = { db, level: o.level, r, used: new Set(), seen: seenQuestions(db) };
  const targets = orderedTargets(db, o.level, r, o.weakFirst ?? true);
  const notes: string[] = [];
  const out: Gen[] = [];
  for (const s of sections) {
    const want = per.get(s) ?? 0;
    if (want) out.push(...sectionQuestions(ctx, targets, s, want, notes));
  }
  return {
    seed, notes,
    questions: out.map((q, i) => ({ ...q, id: `q${i + 1}`, instruction: SECTION_INFO[q.section].instruction })),
  };
}

// `want` questions of one section (one question type of original items when `type` is given).
export function sectionQuestions(ctx: GenContext, targets: number[], s: Section, want: number, notes: string[], type?: string): Gen[] {
  const { db, r } = ctx;
  const o = { level: ctx.level };
  const got: Gen[] = [];
  if (s === "reading" || s === "listening" || s === "language") {
    got.push(...contentQuestions(db, o.level, s, want, r, type, ctx.seen));
    if (got.length < want) notes.push(got.length
      ? `${SECTION_INFO[s].label}: only ${got.length} of ${want} questions are available for N${o.level} so far.`
      : `${SECTION_INFO[s].label}: no N${o.level} items yet, so this section was skipped.`);
  } else if (s === "grammar") {
    const points = grammarPoints(db, o.level);
    const usable = points.filter((p) => p.examples.length);
    const before: Gen[] = []; // the same sentence again: only if nothing new is left
    for (const g of shuffle(r, usable)) {
      if (got.length >= want) break;
      const q = genGrammar(ctx, g, points);
      if (q) (ctx.freshFirst && ctx.seen?.has(seenKey(q)!) ? before : got).push(q);
    }
    got.push(...before.sort(bySeen(ctx.seen ?? new Map(), (q) => seenKey(q)!)).slice(0, want - got.length));
    if (got.length < want) notes.push(usable.length
      ? `Grammar: only ${got.length} of ${want} questions could be built from the N${o.level} grammar points that have matched example sentences.`
      : `Grammar: no N${o.level} grammar points with example sentences are available yet, so this section was skipped.`);
  } else {
    const gen = s === "kanji_reading" ? genKanjiReading : s === "orthography" ? genOrthography : genContext;
    // Sorting keeps the shuffled order among words not asked this way before.
    const order = ctx.freshFirst && ctx.seen ? [...targets].sort(bySeen(ctx.seen, (id) => `${s}:${id}`)) : targets;
    for (let i = 0; i < order.length && got.length < want; i += 50) {
      const batch = loadWords(db, order.slice(i, i + 50).filter((id) => !ctx.used.has(id)));
      for (const id of order.slice(i, i + 50)) {
        const x = batch.get(id);
        if (!x || ctx.used.has(id) || got.length >= want) continue;
        const q = gen(ctx, x);
        if (q) { got.push(q); ctx.used.add(id); }
      }
    }
    if (got.length < want) notes.push(`${SECTION_INFO[s].label}: only ${got.length} of ${want} questions could be built for N${o.level}.`);
  }
  return got;
}

// ---------- Reading and listening (original items, server/jlptContent.ts) ----------

// "__word__" in an item's question marks the underlined word.
export function markup(q: string): Part[] {
  return q.split(/__(.+?)__/).map((text, i) => (i % 2 ? { text, mark: "underline" as const } : { text })).filter((p) => p.text);
}

/** Whole items in the given order until `want` questions, or one item per wanted size. */
function pickItems(items: Item[], want: number, sizes?: number[]): Item[] {
  const picked: Item[] = [];
  if (sizes) {
    for (const size of sizes) { const it = items.find((x) => x.questions.length === size && !picked.includes(x)); if (it) picked.push(it); }
    return picked;
  }
  let n = 0;
  for (const it of items) {
    if (n >= want) break;
    if (n && n + it.questions.length > want) continue;
    picked.push(it);
    n += it.questions.length;
  }
  return picked;
}

// Whole items (a passage or a talk with all its questions) until `want` questions: unseen ones
// first, then the ones seen longest ago, put in the official order of question types. `type`: only
// that question type.
export function contentQuestions(db: DB, level: number, part: ContentPart, want: number, r: Rand, type?: string, seen = seenQuestions(db)): Gen[] {
  const items = contentItems(level, part).filter((it) => !type || it.type === type);
  const order = Object.keys(TYPES[part]);
  const mondai = MOCK[level].sections.flatMap((s) => s.mondai).find((m) => m.part === part && m.type === type);
  const picked = pickItems(shuffle(r, items).sort(bySeen(seen, (x) => x.id)), want, mondai?.count === want ? mondai.sizes : undefined);
  picked.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  return picked.flatMap((it) => it.questions.map((q, i) => {
    const info = typeInfo(part, it.type);
    return {
      section: part,
      parts: markup(q.q),
      choices: q.choices,
      answer: q.answer,
      ref: { kind: "content" as const, id: `${it.id}#${i + 1}` },
      explain: { why: q.why, choiceNotes: q.choices.map(() => null), source: part === "listening" ? `${CONTENT_LABEL} ${VOICE_LABEL}` : CONTENT_LABEL, typeJp: info.jp },
      ...(it.texts?.length ? { passage: { itemId: it.id, type: it.type, typeJp: info.jp, texts: it.texts } } : {}),
      ...(part === "listening"
        ? { listen: { itemId: it.id, type: it.type, typeJp: info.jp, scene: it.scene ?? null, intro: it.intro ?? [], lines: it.lines ?? [], spokenChoices: !!q.spokenChoices, voice: VOICE_LABEL, questions: it.questions.map((x) => x.q) } }
        : {}),
      typeJp: info.jp,
    };
  }));
}

// ---------- Tests ----------

interface TestRow {
  id: number; level: number; section: string; started_at: number; finished_at: number | null; time_limit_s: number | null;
  questions: string; answers: string; score: number | null; origin: string;
}
interface MockSectionState { key: string; jp: string; label: string; minutes: number; ids: string[]; startedAt: number | null; endedAt: number | null }
// seenId: this test's row in the synced record of seen questions; repeats: how many it had when made.
interface Stored { seenId?: string; repeats?: number; seed: number; notes: string[]; items: Question[]; mock?: { sections: MockSectionState[] }; official?: { set: OfficialSet } }

function row(db: DB, id: number) {
  const t = db.prepare(`SELECT * FROM practice_tests WHERE id = ?`).get(id) as unknown as TestRow | undefined;
  if (!t) throw new HttpError(404, `No practice test ${id}`);
  return t;
}
const GRACE_MS = 5000;

export function createTest(db: DB, o: BuildOptions & { timeLimit?: number | null; now?: number; origin?: string }) {
  if (!(o.level >= 1 && o.level <= 5)) throw new HttpError(400, "level must be 1-5");
  const built = buildQuestions(db, o);
  if (!built.questions.length) throw new HttpError(422, `No questions could be built for N${o.level} with these sections. ${built.notes.join(" ")}`);
  const now = o.now ?? Date.now();
  const sections = [...new Set(built.questions.map((q) => q.section))];
  const stored: Stored = { seenId: newSeenId(), repeats: countSeen(seenQuestions(db), built.questions), seed: built.seed, notes: built.notes, items: built.questions };
  const r = db.prepare(
    `INSERT INTO practice_tests (level, section, started_at, time_limit_s, questions, answers, origin) VALUES (?,?,?,?,?,'{}',?)`,
  ).run(o.level, sections.join(","), now, o.timeLimit ?? null, JSON.stringify(stored), o.origin ?? "app");
  recordSeen(db, stored.seenId!, stored.items, now);
  return getTest(db, Number(r.lastInsertRowid));
}

// The client never sees answers or explanations until the test is finished.
export function clientQuestion(q: Question, chosen?: number) {
  return { id: q.id, section: q.section, instruction: q.instruction, parts: q.parts, choices: q.choices, chosen: chosen ?? null,
    ...(q.passage ? { passage: q.passage } : {}), ...(q.listen ? { listen: q.listen } : {}), ...(q.typeJp ? { typeJp: q.typeJp } : {}) };
}

function sectionScores(qs: Question[], answers: Record<string, Answer>) {
  return SECTIONS.flatMap((s) => {
    const list = qs.filter((q) => q.section === s);
    if (!list.length) return [];
    const correct = list.filter((q) => answers[q.id]?.choice === q.answer).length;
    return [{ section: s, label: SECTION_INFO[s].label, jp: SECTION_INFO[s].jp, experimental: !!SECTION_INFO[s].experimental,
      correct, total: list.length, answered: list.filter((q) => answers[q.id]).length, pct: correct / list.length }];
  });
}

export function getTest(db: DB, id: number, now = Date.now()) {
  const t = row(db, id);
  const stored = json<Stored>(t.questions);
  const answers = json<Record<string, Answer>>(t.answers);
  const mock = stored.mock && mockView(stored.mock, now);
  const running = mock?.sections.find((s) => s.state === "running");
  const base = {
    id: t.id, level: t.level, sections: t.section.split(","), startedAt: t.started_at, finishedAt: t.finished_at,
    timeLimit: t.time_limit_s,
    deadline: mock ? running?.deadline ?? null : t.time_limit_s ? t.started_at + t.time_limit_s * 1000 : null,
    ...(stored.repeats !== undefined ? { repeats: { seen: stored.repeats, total: stored.items.length } } : {}),
    notes: stored.notes, disclaimer: stored.official ? OFFICIAL_NOTE : mock ? MOCK_DISCLAIMER : DISCLAIMER, mock,
    ...(stored.official ? { official: officialView(stored.official.set, t.level) } : {}),
  };
  if (!t.finished_at) return { ...base, questions: stored.items.map((q) => clientQuestion(q, answers[q.id]?.choice)) };
  return { ...base, ...review(stored.items, answers, t.score), ...(mock ? { mockScore: mockScore(t.level, stored.items, answers) } : {}) };
}

// ---------- Mock exams: the official structure, one timed section after another ----------

function mockView(m: NonNullable<Stored["mock"]>, now: number) {
  return {
    sections: m.sections.map((s) => {
      const deadline = s.startedAt ? s.startedAt + s.minutes * 60_000 : null;
      const state = s.endedAt || (deadline && now > deadline + GRACE_MS) ? "done" : s.startedAt ? "running" : "waiting";
      return { key: s.key, jp: s.jp, label: s.label, minutes: s.minutes, ids: s.ids, startedAt: s.startedAt, deadline, state };
    }),
  };
}

export function createMock(db: DB, level: number, o: { now?: number; seed?: number; origin?: string } = {}) {
  const def = MOCK[level];
  if (!def) throw new HttpError(400, "level must be 1-5");
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const r = rng(seed);
  const seen = seenQuestions(db);
  const ctx: GenContext = { db, level, r, used: new Set(), seen, freshFirst: true };
  const targets = orderedTargets(db, level, r, false); // a mock samples the level, not your weak words
  const notes: string[] = [];
  const items: Question[] = [];
  const sections: MockSectionState[] = def.sections.map((sec) => {
    const ids: string[] = [];
    for (const m of sec.mondai) {
      const s: Section = m.gen ?? m.part!;
      for (const q of sectionQuestions(ctx, targets, s, m.count, notes, m.type)) {
        const id = `q${items.length + 1}`;
        items.push({ ...q, id, instruction: SECTION_INFO[s].instruction, scoring: m.scoring });
        ids.push(id);
      }
    }
    return { key: sec.key, jp: sec.jp, label: sec.label, minutes: sec.minutes, ids, startedAt: null, endedAt: null };
  });
  if (!items.length) throw new HttpError(422, `No questions could be built for an N${level} mock exam. ${notes.join(" ")}`);
  const now = o.now ?? Date.now();
  const minutes = def.sections.reduce((s, x) => s + x.minutes, 0);
  const stored: Stored = { seenId: newSeenId(), repeats: countSeen(seen, items), seed, notes, items, mock: { sections } };
  const res = db.prepare(
    `INSERT INTO practice_tests (level, section, started_at, time_limit_s, questions, answers, origin) VALUES (?,?,?,?,?,'{}',?)`,
  ).run(level, "mock", now, minutes * 60, JSON.stringify(stored), o.origin ?? "app");
  return getTest(db, Number(res.lastInsertRowid), now);
}

// What the next mock would hold: written questions this level has, and how many would be repeats.
export function mockForecast(db: DB, level: number) {
  const seen = seenQuestions(db);
  let total = 0, repeats = 0, unseen = 0;
  for (const m of MOCK[level].sections.flatMap((s) => s.mondai)) {
    if (!m.part) continue;
    const items = contentItems(level, m.part).filter((it) => it.type === m.type).sort(bySeen(seen, (x) => x.id));
    const count = (list: Item[]) => list.reduce((n, it) => n + it.questions.length, 0);
    total += m.count; unseen += count(items.filter((it) => !seen.has(it.id)));
    repeats += count(pickItems(items, m.count, m.sizes).filter((it) => seen.has(it.id)));
  }
  return { total, repeats, unseen };
}

// ---------- Official practice workbooks (server/jlptOfficial.ts) ----------
// You work from the official booklet (jlpt.jp) and fill in an answer sheet here; each paper is timed
// like a mock section and scored with the official answer key.

const OFFICIAL_NOTE = "Official JLPT practice workbook questions (Japan Foundation / JEES), opened from jlpt.jp; scored with the official answer key. " +
  "The score estimate maps raw scores linearly onto the official scale; the real JLPT uses equated scaled scores.";

function officialView(set: OfficialSet, level: number) {
  return { set, ...OFFICIAL_SETS[set], index: OFFICIAL_INDEX, files: officialFiles(set, level),
    papers: officialPapers(set, level).map(({ questions: _q, ...p }) => p) };
}

export function createOfficial(db: DB, set: OfficialSet, level: number, o: { now?: number; origin?: string } = {}) {
  const papers = officialPapers(set, level);
  const items: Question[] = [];
  const sections: MockSectionState[] = papers.map((p) => {
    const ids = p.questions.map((x) => {
      const id = `q${items.length + 1}`;
      const section: Section = x.scoring === "listening" ? "listening" : x.scoring === "reading" ? "reading" : "language";
      items.push({
        id, section, instruction: "", parts: [{ text: x.label }], choices: ["1", "2", "3", "4"], answer: x.answer,
        ref: { kind: "content", id: `official-${set}-n${level}-${p.key}-${x.label}` }, scoring: x.scoring, typeJp: `問題${x.mondai}`,
        explain: { choiceNotes: [], source: `${OFFICIAL_SETS[set].jp}: official answer key (正答表).` },
      });
      return id;
    });
    return { key: p.key, jp: p.jp, label: p.label, minutes: p.minutes, ids, startedAt: null, endedAt: null };
  });
  const now = o.now ?? Date.now();
  const stored: Stored = { seed: 0, notes: [], items, mock: { sections }, official: { set } };
  const res = db.prepare(
    `INSERT INTO practice_tests (level, section, started_at, time_limit_s, questions, answers, origin) VALUES (?,?,?,?,?,'{}',?)`,
  ).run(level, `official-${set}`, now, papers.reduce((s, p) => s + p.minutes, 0) * 60, JSON.stringify(stored), o.origin ?? "app");
  return getTest(db, Number(res.lastInsertRowid), now);
}

// Starts the next section (after the break between sections) or ends the running one.
export function mockStep(db: DB, id: number, action: "start" | "end", now = Date.now()) {
  return tx(db, () => {
    const t = row(db, id);
    const stored = json<Stored>(t.questions);
    if (!stored.mock || t.finished_at) throw new HttpError(409, "Not a mock exam in progress");
    const view = mockView(stored.mock, now);
    const i = view.sections.findIndex((s) => s.state !== "done");
    if (i < 0) return finishTest(db, id, now);
    const s = stored.mock.sections[i];
    if (action === "start" && !s.startedAt) {
      s.startedAt = now;
      const opened = new Set(stored.mock.sections.filter((x) => x.startedAt).flatMap((x) => x.ids));
      if (stored.seenId) recordSeen(db, stored.seenId, stored.items.filter((q) => opened.has(q.id)), now);
    }
    if (action === "end" && s.startedAt) s.endedAt = Math.min(now, s.startedAt + s.minutes * 60_000);
    db.prepare(`UPDATE practice_tests SET questions = ? WHERE id = ?`).run(JSON.stringify(stored), id);
    if (mockView(stored.mock, now).sections.every((x) => x.state === "done")) return finishTest(db, id, now);
    return getTest(db, id, now);
  });
}

// Raw score per official scoring section, mapped linearly onto that section's official range, with
// the official sectional minimums and pass mark. Only a rough guide: the JLPT equates scores (IRT).
export function mockScore(level: number, items: Question[], answers: Record<string, Answer>) {
  const def = MOCK[level];
  const sections = def.scoring.map((s) => {
    const qs = items.filter((q) => q.scoring === s.key);
    const correct = qs.filter((q) => answers[q.id]?.choice === q.answer).length;
    const estimate = qs.length ? Math.round((correct / qs.length) * s.max) : null;
    return { ...s, correct, total: qs.length, estimate, meetsMinimum: estimate != null && estimate >= s.min };
  });
  const total = sections.reduce((n, s) => n + (s.estimate ?? 0), 0);
  return { sections, total, max: def.scoring.reduce((n, s) => n + s.max, 0), pass: def.pass, passed: total >= def.pass && sections.every((s) => s.meetsMinimum) };
}

function review(items: Question[], answers: Record<string, Answer>, score: number | null) {
  return {
    score,
    scores: sectionScores(items, answers),
    questions: items.map((q) => ({
      ...clientQuestion(q, answers[q.id]?.choice), answer: q.answer, correct: answers[q.id]?.choice === q.answer,
      ms: answers[q.id]?.ms ?? null, ref: q.ref, explain: q.explain,
    })),
  };
}

export function answerQuestion(db: DB, id: number, a: { questionId: string; choice: number; ms?: number }, now = Date.now()) {
  return tx(db, () => {
    const t = row(db, id);
    if (t.finished_at) throw new HttpError(409, "This test is already finished");
    const stored = json<Stored>(t.questions);
    if (!stored.mock && t.time_limit_s && now > t.started_at + t.time_limit_s * 1000 + GRACE_MS) throw new HttpError(409, "Time is up");
    const q = stored.items.find((x) => x.id === a.questionId);
    if (!q) throw new HttpError(404, `No question ${a.questionId}`);
    // Mock exams: only the section that is running, and only within its time (like the real test).
    if (stored.mock && mockView(stored.mock, now).sections.find((s) => s.ids.includes(q.id))?.state !== "running") {
      throw new HttpError(409, "This section is not running");
    }
    if (!(a.choice >= 0 && a.choice < q.choices.length)) throw new HttpError(400, "choice out of range");
    const answers = json<Record<string, Answer>>(t.answers);
    answers[q.id] = { choice: a.choice, ms: Math.max(0, Math.round(a.ms ?? 0)), at: now };
    db.prepare(`UPDATE practice_tests SET answers = ? WHERE id = ?`).run(JSON.stringify(answers), id);
    return { ok: true, answered: Object.keys(answers).length, total: stored.items.length };
  });
}

export function finishTest(db: DB, id: number, now = Date.now()) {
  return tx(db, () => {
    const t = row(db, id);
    if (!t.finished_at) {
      const stored = json<Stored>(t.questions);
      const answers = json<Record<string, Answer>>(t.answers);
      const correct = stored.items.filter((q) => answers[q.id]?.choice === q.answer).length;
      const end = t.time_limit_s && !stored.mock ? Math.min(now, t.started_at + t.time_limit_s * 1000) : now;
      db.prepare(`UPDATE practice_tests SET finished_at = ?, score = ? WHERE id = ?`).run(end, correct / stored.items.length, id);
    }
    return getTest(db, id);
  });
}

export function history(db: DB, limit = 50) {
  const rows = db.prepare(`SELECT * FROM practice_tests ORDER BY started_at DESC LIMIT ?`).all(limit) as unknown as TestRow[];
  return rows.map((t) => {
    const stored = json<Stored>(t.questions);
    const answers = json<Record<string, Answer>>(t.answers);
    return {
      id: t.id, level: t.level, sections: t.section.split(","), startedAt: t.started_at, finishedAt: t.finished_at,
      timeLimit: t.time_limit_s, count: stored.items.length, answered: Object.keys(answers).length, score: t.score,
      scores: t.finished_at ? sectionScores(stored.items, answers) : [],
    };
  });
}

// ---------- Readiness ----------

export type Band = "not enough data" | "building" | "approaching" | "likely ready";
type Status = "strong" | "ok" | "weak" | "no data";
interface Signal { key: string; label: string; status: Status; value: number | null; evidence: string; detail?: unknown }

const HALF_LIFE_DAYS = 14;
const WINDOW_DAYS = 90;
const MIN_PRACTICE = 20;
const grade = (v: number, strong: number, ok: number): Status => (v >= strong ? "strong" : v >= ok ? "ok" : "weak");
const P = (x: number) => `${Math.round(x * 100)}%`;

export function readiness(db: DB, level: number, now = Date.now()) {
  const L = `N${level}`;
  const signals: Signal[] = [];

  // 1. Word-list coverage (meaning card learned).
  const cov = db.prepare(
    `SELECT count(*) total,
       sum(EXISTS (SELECT 1 FROM items i JOIN cards c ON c.item_id = i.id WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT)
                   AND c.dimension = 'vocab_meaning' AND (c.status = 'known' OR c.state = 2))) learned,
       sum(EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(e.id AS TEXT))) studying
     FROM dict_entries e WHERE e.jlpt = ?`,
  ).get(level) as { total: number; learned: number | null; studying: number | null };
  const vocab = cov.total ? (cov.learned ?? 0) / cov.total : 0;
  signals.push({
    key: "vocab", label: "Word-list coverage (meaning)", value: cov.total ? vocab : null,
    status: cov.total ? grade(vocab, 0.8, 0.5) : "no data",
    evidence: cov.total
      ? `${cov.learned ?? 0} of ${cov.total} ${L} words (Waller list, unofficial) have a meaning card that has graduated to review or is marked known; ${cov.studying ?? 0} are being studied.`
      : `No ${L} word list is imported.`,
  });

  // 2. Reading-card retention for this level's words (scheduled reviews of graduated cards).
  const ret = db.prepare(
    `SELECT count(*) n, sum(l.rating > 1) pass FROM review_logs l JOIN cards c ON c.id = l.card_id JOIN items i ON i.id = c.item_id
     JOIN dict_entries e ON i.kind = 'vocab' AND e.id = CAST(i.ref AS INTEGER)
     WHERE e.jlpt = ? AND c.dimension = 'vocab_reading' AND l.mode = 'scheduled' AND l.state_before = 2 AND l.reviewed_at > ?`,
  ).get(level, now - WINDOW_DAYS * 86400_000) as { n: number; pass: number | null };
  const retention = ret.n ? (ret.pass ?? 0) / ret.n : null;
  signals.push({
    key: "reading_retention", label: "Reading-card retention", value: retention,
    status: ret.n >= 20 ? grade(retention!, 0.85, 0.75) : "no data",
    evidence: ret.n
      ? `${ret.pass ?? 0} of ${ret.n} scheduled reviews of graduated ${L} word-reading cards passed in the last ${WINDOW_DAYS} days${ret.n < 20 ? " (fewer than 20, too few to judge)" : ""}.`
      : `No graduated ${L} reading cards reviewed in the last ${WINDOW_DAYS} days.`,
  });

  // 3. Kanji meaning coverage for kanji in this level's words.
  const ents = db.prepare(`SELECT json_extract(data, '$.kanji[0].text') k, json_extract(data, '$.sense[0].misc') misc FROM dict_entries WHERE jlpt = ?`)
    .all(level) as { k: string | null; misc: string | null }[];
  const inKanjiTable = db.prepare(`SELECT 1 FROM kanji WHERE literal = ?`);
  const kanjiSet = [...new Set(ents.filter((e) => e.k && !(e.misc ?? "").includes('"uk"')).flatMap((e) => [...e.k!].filter(isKanji)))]
    .filter((k) => inKanjiTable.get(k));
  const learnedKanji = new Set((db.prepare(
    `SELECT i.ref FROM items i JOIN cards c ON c.item_id = i.id WHERE i.kind = 'kanji' AND c.dimension = 'kanji_meaning' AND (c.status = 'known' OR c.state = 2)`,
  ).all() as { ref: string }[]).map((r) => r.ref));
  const kHave = kanjiSet.filter((k) => learnedKanji.has(k)).length;
  const kanjiCov = kanjiSet.length ? kHave / kanjiSet.length : 0;
  signals.push({
    key: "kanji", label: "Kanji meaning coverage", value: kanjiSet.length ? kanjiCov : null,
    status: kanjiSet.length ? grade(kanjiCov, 0.8, 0.5) : "no data",
    evidence: kanjiSet.length
      ? `${kHave} of the ${kanjiSet.length} kanji used in ${L} words have a graduated (or known) meaning card.`
      : `No kanji found in the ${L} word list.`,
  });

  // 4/5. Practice accuracy by section, time-weighted, and timed vs untimed.
  const tests = (db.prepare(`SELECT * FROM practice_tests WHERE level = ? AND finished_at IS NOT NULL AND finished_at > ?`)
    .all(level, now - WINDOW_DAYS * 86400_000) as unknown as TestRow[]);
  const acc = new Map<string, { w: number; c: number; n: number }>();
  const add = (k: string, w: number, ok: boolean) => {
    const a = acc.get(k) ?? { w: 0, c: 0, n: 0 };
    a.w += w; a.c += ok ? w : 0; a.n++;
    acc.set(k, a);
  };
  for (const t of tests) {
    const w = Math.pow(0.5, (now - t.finished_at!) / 86400_000 / HALF_LIFE_DAYS);
    const stored = json<Stored>(t.questions);
    const answers = json<Record<string, Answer>>(t.answers);
    for (const q of stored.items) {
      const ok = answers[q.id]?.choice === q.answer;
      add(q.section, w, ok);
      add(t.time_limit_s ? "timed" : "untimed", w, ok);
      add("all", w, ok);
    }
  }
  const rate = (k: string) => { const a = acc.get(k); return a && a.w > 0 ? { rate: a.c / a.w, n: a.n } : null; };
  const all = rate("all");
  const bySection = SECTIONS.map((s) => ({ section: s, label: SECTION_INFO[s].label, experimental: !!SECTION_INFO[s].experimental, ...(rate(s) ?? { rate: null, n: 0 }) }));
  signals.push({
    key: "practice", label: "Practice accuracy by section", value: all?.rate ?? null,
    status: all && all.n >= MIN_PRACTICE ? grade(all.rate, 0.8, 0.65) : "no data",
    evidence: all
      ? `${all.n} questions over ${tests.length} finished ${L} test${tests.length === 1 ? "" : "s"} in the last ${WINDOW_DAYS} days; recent answers count more (half-life ${HALF_LIFE_DAYS} days). ` +
        bySection.filter((s) => s.n).map((s) => `${s.label}: ${P(s.rate!)} of ${s.n}`).join("; ") + "."
      : `No finished ${L} practice tests in the last ${WINDOW_DAYS} days.`,
    detail: bySection,
  });
  const timed = rate("timed"), untimed = rate("untimed");
  signals.push({
    key: "timed", label: "Timed vs untimed practice", value: timed?.rate ?? null,
    status: timed && timed.n >= MIN_PRACTICE ? grade(timed.rate, 0.75, 0.6) : "no data",
    evidence: [timed ? `Timed: ${P(timed.rate)} of ${timed.n}` : "Timed: none yet", untimed ? `untimed: ${P(untimed.rate)} of ${untimed.n}` : "untimed: none yet"].join("; ") + ".",
    detail: { timed, untimed },
  });

  // 7. The latest full test: an official workbook test or a mock exam, on the official scale.
  const full = tests.filter((t) => json<Stored>(t.questions).mock).sort((a, b) => b.finished_at! - a.finished_at!)[0];
  if (full) {
    const stored = json<Stored>(full.questions);
    const s = mockScore(level, stored.items, json<Record<string, Answer>>(full.answers));
    const what = stored.official ? `official workbook test (${OFFICIAL_SETS[stored.official.set].jp})` : "mock exam (original questions)";
    signals.push({
      key: "full_test", label: "Latest full test (estimate)", value: s.total / s.max,
      status: s.passed ? "strong" : s.total >= s.pass * 0.85 ? "ok" : "weak",
      evidence: `${what}, ${new Date(full.finished_at!).toISOString().slice(0, 10)}: ≈ ${s.total}/${s.max}, pass mark ${s.pass}; ` +
        s.sections.map((x) => `${x.label} ≈ ${x.estimate ?? "—"}/${x.max} (min ${x.min})`).join(", ") + ". Raw scores mapped linearly: not a JLPT scaled score.",
    });
  } else {
    signals.push({ key: "full_test", label: "Latest full test (estimate)", value: null, status: "no data",
      evidence: `No finished ${L} mock exam or official workbook test in the last ${WINDOW_DAYS} days.` });
  }

  // 6. Grammar points studied.
  const gram = db.prepare(
    `SELECT count(*) total,
       sum(EXISTS (SELECT 1 FROM items i WHERE i.kind = 'grammar' AND i.ref = g.id)) studying,
       sum(EXISTS (SELECT 1 FROM items i JOIN cards c ON c.item_id = i.id WHERE i.kind = 'grammar' AND i.ref = g.id
                   AND c.dimension = 'grammar_meaning' AND (c.status = 'known' OR c.state = 2))) learned
     FROM grammar_points g WHERE g.level = ?`,
  ).get(level) as { total: number; studying: number | null; learned: number | null };
  const gramCov = gram.total ? (gram.learned ?? 0) / gram.total : null;
  signals.push({
    key: "grammar", label: "Grammar points studied", value: gramCov,
    status: gram.total ? grade(gramCov!, 0.7, 0.4) : "no data",
    evidence: gram.total
      ? `${gram.learned ?? 0} of ${gram.total} ${L} grammar points in this app's curriculum have a graduated (or known) card; ${gram.studying ?? 0} are being studied.`
      : `No ${L} grammar points are imported yet.`,
  });

  // Qualitative band with the reasons behind it.
  const reasons: string[] = [];
  let band: Band;
  if (!all || all.n < MIN_PRACTICE) {
    band = "not enough data";
    reasons.push(`Fewer than ${MIN_PRACTICE} ${L} practice questions answered in the last ${WINDOW_DAYS} days (${all?.n ?? 0} so far). Take a practice test to get a band.`);
  } else {
    const gaps: string[] = [];
    if (all.rate < 0.8) gaps.push(`overall practice accuracy is ${P(all.rate)} (this app looks for 80%+)`);
    for (const s of bySection) if (s.n >= 10 && s.rate! < 0.7 && !s.experimental) gaps.push(`${s.label} practice is ${P(s.rate!)}`);
    if (!timed || timed.n < MIN_PRACTICE) gaps.push("no substantial timed practice yet");
    else if (timed.rate < 0.75) gaps.push(`timed accuracy is ${P(timed.rate)}`);
    if (vocab < 0.8) gaps.push(`word-list coverage is ${P(vocab)}`);
    if (kanjiSet.length && kanjiCov < 0.7) gaps.push(`kanji meaning coverage is ${P(kanjiCov)}`);
    if (retention != null && ret.n >= 20 && retention < 0.8) gaps.push(`reading retention is ${P(retention)}`);
    if (gramCov != null && gramCov < 0.6) gaps.push(`grammar points studied: ${P(gramCov)}`);
    if (!gaps.length) {
      band = "likely ready";
      reasons.push(`Practice accuracy ${P(all.rate)} (timed ${P(timed!.rate)}), word coverage ${P(vocab)} and kanji coverage ${P(kanjiCov)} all meet this app's thresholds.`);
    } else {
      band = all.rate >= 0.65 && vocab >= 0.5 ? "approaching" : "building";
      reasons.push(...gaps.map((g) => g[0].toUpperCase() + g.slice(1) + "."));
    }
    if (gramCov == null) reasons.push(`Grammar is not measured: no ${L} grammar curriculum is imported.`);
  }
  if (!bySection.find((s) => s.section === "reading")?.n || !bySection.find((s) => s.section === "listening")?.n) {
    reasons.push("Reading and listening aren't measured yet: take a mock exam, an official workbook test, or a practice test with those sections.");
  }

  return {
    level, band, reasons, signals,
    disclaimer: "This is not an official JLPT scaled score or pass prediction. Each signal is shown separately; the band is a rough qualitative summary using this app's own thresholds.",
    officialSamples: OFFICIAL_SAMPLES,
  };
}
