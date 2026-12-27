// Flash reading: a few characters (a kana string, a kanji or a word) are shown for a moment, then
// hidden, and you type how they read. Not SRS: answers go to practice_log as drill 'flash'.
// Pools: what you have studied (any card already reviewed) or one JLPT level (Waller word lists;
// kanji = jōyō kanji used in that level's common words).
import type { DB } from "./core/db.ts";
import { headword, summarize } from "./dict.ts";
import { isKanji } from "./import/components.ts";
import { KANA } from "../shared/kana.ts";
import type { JmdictWord, KanjiData } from "../shared/model.ts";
import { atLevel } from "./pathWords.ts";

export const FLASH_TYPES = ["kana", "kanji", "word"] as const;
export type FlashType = (typeof FLASH_TYPES)[number];
export type FlashScript = "hiragana" | "katakana" | "both";

export interface FlashItem {
  type: FlashType;
  key: string;          // practice_log key (with the type prefix)
  text: string;         // what is flashed
  readings: string[];   // any of these is right (kana; hiragana/katakana is ignored when checking)
  gloss?: string;
}

export interface FlashOptions {
  types: FlashType[];
  pool: "studied" | "level";
  level?: number;       // 1..5, for pool "level" (and the fallback when nothing is studied yet)
  script?: FlashScript; // kana strings
  length?: number;      // kana per string, 2..6
  count?: number;
  rng?: () => number;
}

const pick = <T>(list: T[], rng: () => number) => list[Math.floor(rng() * list.length)];

// Basic and voiced kana plus the common combinations. っ, ー and the katakana-only loanword
// combinations are left out: on their own in a random string they have no clear reading.
function kanaString(script: "hiragana" | "katakana", length: number, rng: () => number): string {
  const of = (g: string) => KANA.filter((k) => k.script === script && k.group === g && k.kana !== "ー");
  const basic = of("basic"), voiced = of("voiced"), combo = of("combo");
  const out: string[] = [];
  while (out.length < length) {
    // Weighted like real text: mostly plain kana, some voiced, few combinations.
    const r = rng();
    const k = pick(r < 0.65 ? basic : r < 0.88 ? voiced : combo, rng);
    // ん never starts a string, and no unit repeats straight away.
    if ((out.length === 0 && k.romaji === "n") || k.kana === out.at(-1)) continue;
    out.push(k.kana);
  }
  return out.join("");
}

// On'yomi as written (katakana) and kun'yomi with their okurigana (食: ショク, たべる), without the
// dot and the prefix/suffix dashes. A bare stem (た) is not a reading of the kanji on its own.
// Prefix and suffix forms (-び, だ.て) are accepted but listed last.
export function kanjiReadings(d: KanjiData): string[] {
  const all = [...d.on, ...d.kun];
  const ordered = [...all.filter((r) => !r.includes("-")), ...all.filter((r) => r.includes("-"))];
  return [...new Set(ordered.map((r) => r.replace(/[-.]/g, "")).filter(Boolean))];
}

// Readings that go with the word's headword spelling, leaving out search-only, outdated, rare and
// irregular kana forms (JMdict sk / ok / rk / ik).
const ODD_KANA = new Set(["sk", "ok", "rk", "ik"]);
export function wordReadings(w: JmdictWord, text: string): string[] {
  const fits = w.kana.filter((k) => k.appliesToKanji.includes("*") || k.appliesToKanji.includes(text) || !w.kanji.length);
  return [...new Set((fits.length ? fits : w.kana).filter((k) => !k.tags.some((t) => ODD_KANA.has(t))).map((k) => k.text))];
}

const STUDIED = (kind: string) =>
  `EXISTS (SELECT 1 FROM items i JOIN cards c ON c.item_id = i.id WHERE i.kind = '${kind}' AND i.ref = %REF% AND c.state != 0)`;

function kanjiItems(db: DB, o: { pool: "studied" | "level"; level: number; n: number }): FlashItem[] {
  const rows = (o.pool === "studied"
    ? db.prepare(`SELECT k.literal, k.data FROM kanji k WHERE ${STUDIED("kanji").replace("%REF%", "k.literal")} ORDER BY random() LIMIT ?`).all(o.n)
    : db.prepare(
      `SELECT k.literal, k.data FROM kanji k WHERE k.literal IN (
         SELECT kw.kanji FROM kanji_words kw JOIN dict_entries e ON e.id = kw.entry_id WHERE ${atLevel(o.level)} AND e.common = 1)
       AND k.grade BETWEEN 1 AND 8 ORDER BY random() LIMIT ?`).all(o.n)) as { literal: string; data: string }[];
  return rows.map((r) => {
    const d = JSON.parse(r.data) as KanjiData;
    return { type: "kanji" as const, key: `kanji:${r.literal}`, text: r.literal, readings: kanjiReadings(d), gloss: d.meanings.slice(0, 3).join(", ") };
  }).filter((x) => x.readings.length);
}

function wordItems(db: DB, o: { pool: "studied" | "level"; level: number; n: number }): FlashItem[] {
  // Oversample: words written in kana only, or longer than five characters, are dropped below.
  const rows = (o.pool === "studied"
    ? db.prepare(`SELECT e.id, e.common, e.data FROM dict_entries e WHERE ${STUDIED("vocab").replace("%REF%", "CAST(e.id AS TEXT)")} ORDER BY random() LIMIT ?`).all(o.n * 4)
    : db.prepare(`SELECT e.id, e.common, e.data FROM dict_entries e WHERE ${atLevel(o.level)} AND e.common = 1 ORDER BY random() LIMIT ?`).all(o.n * 4)
  ) as { id: number; common: number; data: string }[];
  const out: FlashItem[] = [];
  for (const r of rows) {
    const w = JSON.parse(r.data) as JmdictWord;
    const text = headword(w);
    if (!text || text.length > 5 || ![...text].some(isKanji)) continue;
    const readings = wordReadings(w, text);
    if (!readings.length) continue;
    out.push({ type: "word", key: `word:${r.id}`, text, readings, gloss: summarize(r.id, w, r.common).gloss });
    if (out.length >= o.n) break;
  }
  return out;
}

export function flashDeck(db: DB, o: FlashOptions): { items: FlashItem[]; fellBack: FlashType[] } {
  const rng = o.rng ?? Math.random;
  const types = o.types.length ? [...new Set(o.types)] : ["kana" as const];
  const count = Math.min(Math.max(o.count ?? 20, 1), 100);
  const level = o.level && o.level >= 1 && o.level <= 5 ? o.level : 5;
  const length = Math.min(Math.max(o.length ?? 3, 1), 6);
  const script = o.script ?? "hiragana";
  const items: FlashItem[] = [];
  const fellBack: FlashType[] = [];
  types.forEach((t, i) => {
    // Share the count out; the first types take the remainder.
    const n = Math.floor(count / types.length) + (i < count % types.length ? 1 : 0);
    if (t === "kana") {
      for (let j = 0; j < n; j++) {
        const s = script === "both" ? (rng() < 0.5 ? "hiragana" : "katakana") : script;
        const text = kanaString(s, length, rng);
        items.push({ type: "kana", key: `kana:${text}`, text, readings: [text] });
      }
      return;
    }
    const get = t === "kanji" ? kanjiItems : wordItems;
    let got = get(db, { pool: o.pool, level, n });
    // Nothing studied yet (or too little): fill from the level so the drill still runs.
    if (o.pool === "studied" && got.length < n) {
      fellBack.push(t);
      const have = new Set(got.map((x) => x.key));
      got = [...got, ...get(db, { pool: "level", level, n: n * 2 }).filter((x) => !have.has(x.key))].slice(0, n);
    }
    items.push(...got);
  });
  // Shuffle the types together.
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return { items, fellBack };
}
