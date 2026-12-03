// Japanese–Japanese definitions from the Japanese edition of Wiktionary (日本語版ウィクショナリー,
// CC BY-SA 4.0, by Wiktionary contributors), via kaikki.org's wiktextract dump
// (data/raw/jawiktionary.jsonl.gz, fetched by scripts/fetch-data.mjs), matched to JMdict entries.
//
// Wiktionary pages are spellings, each with blocks (one per part of speech / etymology):
//  - a kanji page (学校) lists its readings as "transliteration" forms; a page for one kanji with
//    several readings marks senses with the reading they belong to: 「（はし）…」「（キョウ）…」
//  - a kana page (はし) has one block per word, and names that word's kanji spellings as "kanji"
//    forms (箸 / 橋 / 端 in separate blocks); a block with several spellings may mark senses with
//    the spelling they belong to: 「【看る】…」
//  - kanji spellings of native words are often only a pointer: 食べる 「たべるの漢字表記。」
//
// For each JMdict entry, reading by reading, the first page that gives senses wins: the entry's
// kanji spellings, then the kana page. Senses are kept only when it is clear they belong to this
// entry and reading; otherwise the entry gets none (an English-only word page beats a wrong
// definition):
//  - a block must name the reading (kanji page) or a kanji spelling of the entry (kana page);
//    a kana block naming no spelling matches only the one entry with that reading and a fitting
//    part of speech, narrowed by the block's English translations (バス: bus / bath) or the
//    spellings it quotes
//  - a sense marked for another reading or spelling is dropped; an unmarked sense is kept only
//    when the block can't also mean another JMdict entry (another entry with the same spelling and
//    one of the block's readings), or when this entry owns the block's first reading (a word's
//    page) or first spelling (a kana page), which Wiktionary lists first for the main word
//  - a pointer (「Xの漢字表記」, 「Xを参照」, 「Xに同じ」) is followed once, to the blocks of X that
//    match the same entry
//  - the block's part of speech must fit the entry (a verb block never defines a noun-only entry);
//    proper-noun blocks are used only when the page has nothing else for the entry
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { DB } from "../core/db.ts";
import type { JmdictWord } from "../../shared/model.ts";
import { isKana } from "./wordAudio.ts";

export const RAW_FILE = "jawiktionary.jsonl.gz";
export const META_FILE = "jawiktionary.json";
export const MAX_SENSES = 6;
const MAX_LEN = 160;

// ---- Wiktionary blocks ----

interface RawSense { glosses?: string[]; form_of?: { word: string }[]; alt_of?: { word: string }[] }
export interface RawEntry {
  word: string; lang_code?: string; pos: string; pos_title?: string;
  forms?: { form: string; tags?: string[] }[]; senses?: RawSense[]; translations?: { lang_code?: string; word?: string }[];
}

export interface Sense {
  text: string;
  readings: string[] | null; // 「（はし）…」 on a kanji page: the readings it is marked for (hiragana)
  spellings: string[] | null; // 「【看る】…」「（書く）…」 on a kana page: the spellings it may be marked for
  pointer: string | null; // 「たべるの漢字表記。」: the page it points to
}
export interface Block {
  page: string; pos: string; posTitle: string;
  readings: string[]; // kanji page: its readings (hiragana); kana page: the page itself
  spellings: string[]; // kana page: the word's kanji spellings; kanji page: the page itself
  senses: Sense[];
  en: string[]; // English translations, as terms
}

// Katakana → hiragana, so on'yomi (キョウ) and JMdict readings compare (コーヒー stays comparable too).
export const hira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

// 「（はし）…」「【うえ、かみ】…」 on a kanji page: readings; 「【看る】…」「（書く）…」 on a kana page: spellings.
const MARK = /^\s*(?:【([^】]{1,20})】|[（(]([^）)]{1,20})[)）])\s*/;
const HAN = /\p{Script=Han}/u;
// 「たべるの漢字表記。」「「なにもの」の漢字表記。」「かな（カナ）の漢字表記。」「珪素を参照。」「菌類に同じ。」「「ドーナツ」の表記ゆれ。」
// 「おゆ 参照。」「ふうふうの異表記。」「「エッセー」の別表記。」「いんちきの片仮名表記。」
const POINTER = [
  /^「?([^「」。（）()]{1,20}?)」?(?:[（(][^）)]*[)）])?の(?:漢字|異|別|カタカナ|片仮名|学術的)?表記(?:ゆれ|揺れ)?(?:のひとつ|・別形)?。*(?:（当て字）|当該項目を参照のこと。)?$/,
  /^「?([^「」。（）()\s]{1,20}?)」?\s*(?:を\s*参照|参照|に同じ|と同じ)(?:のこと|すること)?。*$/,
];

// Leftovers of wiki markup and footnotes; very long glosses are cut at a sentence end.
export function cleanGloss(s: string): string {
  let t = s
    .replace(/\^?\(\[[^\]]*\]\)/g, "") // ^([要出典])
    .replace(/\s*\[(?:from\s*)?[^[\]]*(?:年|世紀|\d{4})[^[\]]*\]/g, "") // [720年～] [11世紀前半～] [from 1563]
    .replace(/\[\[?([^[\]|]*)\|([^[\]]*)\]\]?/g, "$2") // [[うら|浦]] → 浦
    .replace(/\[\[([^[\]]*)\]\]?|\[([^[\]]*)\]\]/g, "$1$2") // [[方程式]] / [方程式]] → 方程式
    .replace(/'{2,}/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .replace(/。{2,}/g, "。")
    .trim();
  if (t.length > MAX_LEN) {
    const cut = t.lastIndexOf("。", MAX_LEN - 1);
    t = cut >= 40 ? t.slice(0, cut + 1) : `${t.slice(0, MAX_LEN - 1)}…`;
  }
  return t;
}

export function pointerOf(text: string): string | null {
  for (const re of POINTER) {
    const m = re.exec(text);
    if (m) return m[1].trim();
  }
  return null;
}

export function toBlock(e: RawEntry): Block {
  const kanaPage = isKana(e.word);
  const forms = e.forms ?? [];
  // あ-がる: okurigana after the hyphen.
  const readings = kanaPage ? [hira(e.word)] : [...new Set(forms.filter((f) => f.tags?.includes("transliteration")).map((f) => hira(f.form).replace(/-/g, "")))];
  const spellings = kanaPage ? [...new Set(forms.filter((f) => f.tags?.includes("kanji")).map((f) => f.form))] : [e.word];
  const senses: Sense[] = [];
  let lastParent = "";
  for (const s of e.senses ?? []) {
    const gl = (s.glosses ?? []).map((g) => g.trim()).filter(Boolean);
    if (!gl.length) continue;
    // Sub-senses repeat their parent's gloss first: show the parent once.
    const parts = gl.length > 1 && gl[0] === lastParent ? gl.slice(1) : gl;
    lastParent = gl[0];
    let text = parts.join(" ");
    let marked: string[] | null = null;
    let spelled: string[] | null = null;
    // A mark can sit on the sub-sense: use the last part's, else the first's.
    for (const src of [parts[parts.length - 1], parts[0]]) {
      const m = MARK.exec(src);
      if (!m) continue;
      const tokens = (m[1] ?? m[2]).split(/[、,，・／/]/).map((x) => x.trim()).filter(Boolean);
      if (!kanaPage && tokens.every((x) => isKana(x) && readings.includes(hira(x)))) marked = tokens.map(hira);
      else if (kanaPage && tokens.every((x) => HAN.test(x))) spelled = tokens;
      else continue;
      // Reading marks and 【spelling】 marks go; 「（書く）文字を表記する。」 reads well as it is.
      if (marked || m[1]) text = text.replace(m[0], "").trim();
      break;
    }
    const pointer = s.form_of?.[0]?.word ?? s.alt_of?.[0]?.word ?? pointerOf(text);
    text = cleanGloss(text);
    if (text) senses.push({ text, readings: marked, spellings: spelled, pointer });
  }
  // English translations, which tell homonyms apart (バス: bus / bath / bass).
  const en = [...new Set((e.translations ?? []).filter((t) => t.lang_code === "en" && t.word).flatMap((t) => englishTerms(t.word!)))];
  return { page: e.word, pos: e.pos, posTitle: e.pos_title ?? e.pos, readings, spellings, senses, en };
}

// "to eat; to have (a meal)" → ["eat", "have"]: lower case, no "to", brackets or articles.
export const englishTerms = (s: string) =>
  s.replace(/\([^)]*\)/g, "").split(/[;,]/).map((x) => x.toLowerCase().trim().replace(/^(to|a|an|the)\s+/, "").trim()).filter(Boolean);

// Reads the Japanese-language blocks out of the gzipped dump (the dump holds every language
// Japanese Wiktionary describes; only "ja" is parsed).
export function readDump(file: string): Block[] {
  const buf = gunzipSync(readFileSync(file));
  // Only lines that say "lang_code": "ja" (with or without the space) are parsed.
  const needles = [Buffer.from(`"lang_code": "ja"`), Buffer.from(`"lang_code":"ja"`)];
  const next = needles.map((n) => buf.indexOf(n));
  const out: Block[] = [];
  for (let start = 0; start < buf.length && next.some((x) => x >= 0);) {
    let end = buf.indexOf(10, start);
    if (end < 0) end = buf.length;
    needles.forEach((n, i) => { if (next[i] >= 0 && next[i] < start) next[i] = buf.indexOf(n, start); });
    if (next.some((x) => x >= 0 && x < end)) {
      const e = JSON.parse(buf.toString("utf8", start, end)) as RawEntry;
      if (e.lang_code === "ja" && e.word) out.push(toBlock(e));
    }
    start = end + 1;
  }
  return out;
}

// ---- Matching to JMdict ----

const RARE_KANA = new Set(["ok", "rk", "sk", "ik"]);
// Which JMdict parts of speech a Wiktionary block's part of speech fits. A noun that takes する
// (vs) has a verb block too (懸念する); "unc" (unclassified) fits anything.
const FITS: Record<string, RegExp> = {
  verb: /^(v[1-5]|vk|vz|vr|vn|vs|vi$|vt$|aux-v|unc)/,
  adj: /^(adj-(i|ix|ku|shiku)$|aux-adj|unc)/,
  noun: /^(n|pn|adj-(no|na|f)|num|ctr|suf|pref|exp|adv|vs$|unc)/,
  adj_noun: /^(adj-(na|nari|t|no)|n|adv|unc)/,
  adv: /^(adv|n|adj-(na|t|no)|int|exp|unc)/,
  pron: /^(pn|n|unc)/,
  intj: /^(int|exp|unc)/,
  num: /^(num|n|unc)/,
  counter: /^(ctr|suf|n|unc)/,
  adnominal: /^(adj-(pn|f)|unc)/,
  particle: /^(prt|conj|exp|unc)/,
  conj: /^(conj|prt|exp|unc)/,
  suffix: /^(suf|ctr|n|aux|unc)/,
  prefix: /^(pref|n|unc)/,
};
// Phrases, proverbs, abbreviations, proper nouns, kanji-spelling pages...: anything.
export const posFits = (pos: string, jm: string[]) => !FITS[pos] || jm.some((p) => FITS[pos].test(p));

interface EntryInfo { readingsOf: Map<string, Set<string>>; kana: string[]; pos: string[]; proper: boolean; en: Set<string> }
const posTitles = (bs: Block[]) => [...new Set(bs.map((b) => b.posTitle))].join("・");

export interface WiktMatch { entryId: number; reading: string; pos: string; page: string; glosses: string[]; rule: string }

export function buildWiktionary(blocks: Block[], words: JmdictWord[]) {
  const pages = new Map<string, Block[]>();
  for (const b of blocks) (pages.get(b.page) ?? pages.set(b.page, []).get(b.page)!).push(b);

  // (spelling, reading) → entries; spelling → entries; reading → entries.
  const owners = new Map<string, Set<number>>();
  const spellingOwners = new Map<string, Set<number>>();
  const readingOwners = new Map<string, Set<number>>();
  const add = (m: Map<string, Set<number>>, k: string, id: number) => (m.get(k) ?? m.set(k, new Set()).get(k)!).add(id);
  const info = new Map<number, EntryInfo>();
  for (const w of words) {
    const id = Number(w.id);
    const kana = w.kana.filter((k) => !k.tags.some((t) => RARE_KANA.has(t)));
    const readingsOf = new Map<string, Set<string>>();
    for (const s of w.kanji) {
      const rs = new Set(kana.filter((k) => k.appliesToKanji.includes("*") || k.appliesToKanji.includes(s.text)).map((k) => hira(k.text)));
      readingsOf.set(s.text, rs);
      for (const r of rs) add(owners, `${s.text}\t${r}`, id);
      add(spellingOwners, s.text, id);
    }
    for (const k of kana) add(readingOwners, hira(k.text), id);
    info.set(id, {
      readingsOf, kana: kana.map((k) => k.text), pos: [...new Set(w.sense.flatMap((s) => s.partOfSpeech))],
      proper: /^[A-Z]/.test(w.sense[0]?.gloss[0]?.text ?? ""), // JMdict glosses a proper noun with a capital: "Japan"
      en: new Set(w.sense.flatMap((s) => s.gloss.flatMap((g) => englishTerms(g.text)))),
    });
  }
  const only = (set: Set<number> | undefined, id: number) => !!set && set.size === 1 && set.has(id);
  const owned = (s: string, r: string) => owners.get(`${s}\t${r}`);

  // Which entry a kana block that names no spelling is (or null). Of the entries with this reading
  // and a fitting part of speech: the only one, narrowed down by the English translations of the
  // block (an entry whose English shares a word with them: バス "bus", うみ "sea"), then by the
  // spellings the block quotes (あう 「…「遇う」を使うこともある」 → 会う・逢う・遭う・遇う).
  function unspelledOwner(b: Block, r: string): number | null {
    let fit = [...(readingOwners.get(r) ?? [])].filter((x) => posFits(b.pos, info.get(x)!.pos));
    if (b.en.length) fit = fit.filter((x) => b.en.some((t) => info.get(x)!.en.has(t)));
    if (fit.length > 1) {
      const quoted = b.senses.flatMap((s) => [...s.text.matchAll(/「([^「」]{1,10})」/g)].map((m) => m[1]));
      const named = new Set(quoted.flatMap((q) => [...(owned(q, r) ?? [])]));
      fit = fit.filter((x) => named.has(x));
    }
    return fit.length === 1 ? fit[0] : null;
  }

  // Senses of one block that belong to entry `id` with reading `r` (hiragana), or null if the
  // block isn't about it. `lone`: this kana page was reached from a kanji spelling's pointer
  // (食べ物 「たべものの漢字表記」) and has a single block naming no spelling, which is then that word.
  function sensesFor(b: Block, id: number, r: string, readingsOf: Map<string, Set<string>>, lone: boolean): Sense[] | null {
    if (isKana(b.page)) {
      if (hira(b.page) !== r) return null;
      // Marks that name a spelling with this reading: 「【看る】…」「（書く）…」.
      const marks = b.senses.map((s) => s.spellings?.filter((x) => owned(x, r)) ?? []);
      // Spellings JMdict doesn't know with this reading (パン 麺麭) say nothing: as if none.
      const known = b.spellings.filter((s) => owned(s, r));
      const spellings = known.length ? known : [...new Set(marks.flat())];
      if (!spellings.length) return lone || unspelledOwner(b, r) === id ? b.senses : null;
      // Kana page: the block's kanji spellings say which word it is.
      const mine = spellings.filter((s) => readingsOf.get(s)?.has(r));
      if (!mine.length) return null;
      // A marked sense goes to its spelling's entry; unmarked senses to the entry of the block's
      // first known spelling (擦る in 擦る・磨る・摺る, though 摺る is also 刷る's), when that
      // spelling is no other entry's.
      const first = only(owned(spellings[0], r), id);
      return b.senses.flatMap((s, i) =>
        // 「（書く）文字を表記する。」 → 「文字を表記する。」 once the mark has done its job.
        marks[i].length ? (marks[i].some((x) => mine.includes(x)) ? [{ ...s, text: s.text.replace(MARK, "") }] : [])
        : first ? [s] : []);
    }
    // Kanji page: the block's readings say which word it is.
    if (!readingsOf.has(b.page)) return null;
    if (b.readings.length ? !b.readings.includes(r) : !only(spellingOwners.get(b.page), id)) return null;
    // Unmarked senses only when none of the block's readings is another entry's with this spelling,
    // or, on a word's page (not a single kanji's, which lists on'yomi first), when the first
    // reading is this entry's alone: 兄弟 (きょうだい, けいてい) describes きょうだい.
    const mineHere = only(owned(b.page, r), id);
    const clear = b.readings.every((x) => !owned(b.page, x) || only(owned(b.page, x), id))
      || ([...b.page].length > 1 && b.readings[0] === r && mineHere);
    return b.senses.filter((s) =>
      s.readings ? s.readings.includes(r) && mineHere
      // 悪い 「わるいの漢字表記。」「にくいの漢字表記。」: a pointer to a kana page names its reading.
      : s.pointer && isKana(s.pointer) ? hira(s.pointer) === r && mineHere
      : clear);
  }

  function fromPage(page: string, id: number, r: string, e: EntryInfo, pointed: boolean): { page: string; senses: Sense[]; posTitle: string; rule: string } | null {
    const blocks = (pages.get(page) ?? []).filter((b) => posFits(b.pos, e.pos));
    // Reached through a pointer, a kana page whose only block names no spelling is that word.
    const lone = pointed && isKana(page) && blocks.length === 1 && !blocks[0].spellings.length;
    const take = (list: Block[]) => {
      const senses: Sense[] = [];
      const used: Block[] = [];
      const pointers: string[] = [];
      for (const b of list) {
        const ss = sensesFor(b, id, r, e.readingsOf, lone);
        if (!ss?.length) continue;
        const real = ss.filter((s) => !s.pointer);
        if (real.length) { senses.push(...real); used.push(b); } else pointers.push(...ss.map((s) => s.pointer!));
      }
      return { senses, used, pointers };
    };
    const names = blocks.filter((b) => b.pos === "name");
    const others = blocks.filter((b) => b.pos !== "name");
    // Proper-noun blocks come first for a proper noun ("Japan"), and are otherwise a last resort.
    let got = take(e.proper ? names : others);
    if (!got.senses.length && e.proper) got = take(others);
    if (got.senses.length) return { page, senses: got.senses, posTitle: posTitles(got.used), rule: "direct" };
    // Follow a pointer once: 食べる → たべる, 今日 (きょう) → きょう.
    if (!pointed) {
      for (const p of new Set(got.pointers)) {
        const via = fromPage(p, id, r, e, true);
        if (via) return { ...via, rule: "pointer" };
      }
    }
    if (e.proper) return null;
    got = take(names);
    return got.senses.length ? { page, senses: got.senses, posTitle: posTitles(got.used), rule: "name" } : null;
  }

  return (w: JmdictWord): WiktMatch | null => {
    const id = Number(w.id);
    const e = info.get(id);
    if (!e) return null;
    const uk = !w.kanji.length || (w.sense[0]?.misc ?? []).includes("uk");
    for (const reading of e.kana) {
      const r = hira(reading);
      const spellings = w.kanji.filter((s) => e.readingsOf.get(s.text)?.has(r)).map((s) => s.text);
      const order = uk ? [reading, ...spellings] : [...spellings, reading];
      for (const page of order) {
        const m = fromPage(page, id, r, e, false);
        if (m) {
          return {
            entryId: id, reading, pos: m.posTitle, page: m.page, rule: `${isKana(page) ? "kana" : "kanji"}-${m.rule}`,
            glosses: [...new Set(m.senses.map((s) => s.text))].slice(0, MAX_SENSES),
          };
        }
      }
    }
    return null;
  };
}

// ---- Import ----

export function importWiktionary(db: DB, raw: string, words: JmdictWord[], log: (s: string) => void) {
  db.exec(`DELETE FROM wikt_ja`);
  const file = join(raw, RAW_FILE);
  if (!existsSync(file)) { log(`No ${RAW_FILE}: no Japanese–Japanese definitions`); return; }
  const meta = (existsSync(join(raw, META_FILE)) ? JSON.parse(readFileSync(join(raw, META_FILE), "utf8")) : {}) as
    { dumpDate?: string | null; lastModified?: string | null; fetchedAt?: string };
  const version = meta.dumpDate ? `dump ${meta.dumpDate}` : meta.lastModified ? `extract of ${new Date(meta.lastModified).toISOString().slice(0, 10)}` : null;
  const blocks = readDump(file);
  const match = buildWiktionary(blocks, words);
  const ins = db.prepare(`INSERT INTO wikt_ja (entry_id, reading, pos, page, glosses) VALUES (?,?,?,?,?)`);
  const rules: Record<string, number> = {};
  for (const w of words) {
    const m = match(w);
    if (!m) continue;
    ins.run(m.entryId, m.reading, m.pos, m.page, JSON.stringify(m.glosses));
    rules[m.rule] = (rules[m.rule] ?? 0) + 1;
  }
  db.prepare(`INSERT OR REPLACE INTO sources (id, name, kind, version, url, license, imported_at) VALUES (?,?,?,?,?,?,?)`).run(
    "wiktionary-ja", "ウィクショナリー日本語版 (Japanese Wiktionary): Japanese definitions, via kaikki.org (wiktextract)", "dataset",
    version, "https://ja.wiktionary.org/",
    "CC BY-SA 4.0 — Wiktionary contributors (日本語版ウィクショナリー); each definition links to its page. Extracted by kaikki.org / wiktextract.",
    new Date().toISOString(),
  );
  const total = Object.values(rules).reduce((a, b) => a + b, 0);
  log(`Japanese definitions (Wiktionary): ${total} of ${words.length} words from ${blocks.length} blocks (${Object.entries(rules).map(([k, v]) => `${k} ${v}`).join(", ")})`);
}
