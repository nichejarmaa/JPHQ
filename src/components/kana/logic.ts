// Pure kana logic used by the chart, review cards and drills (no React, no server): chart layout,
// look-alike / sound-alike distractors and checking a typed romaji reading of a whole word.
import { toKatakana, toRomaji, isKana } from "wanakana";
import { KANA, kanaInfo, type Kana, type KanaGroup, type KanaScript } from "../../../shared/kana.ts";

// ---------- Chart layout ----------

export const VOWELS = ["a", "i", "u", "e", "o"] as const;
export const BASIC_ROWS = ["a", "k", "s", "t", "n", "h", "m", "y", "r", "w", "n'"];
export const VOICED_ROWS = ["g", "z", "d", "b", "p"];
export const COMBO_ROWS = ["ky", "sh", "ch", "ny", "hy", "my", "ry", "gy", "j", "by", "py"];

export const vowelOf = (romaji: string) => romaji.at(-1) ?? "";

// One gojūon row as five vowel slots (empty slots are null), e.g. y → や · ゆ · よ.
export function gridRow(script: KanaScript, group: KanaGroup, row: string): (Kana | null)[] {
  const cells = KANA.filter((k) => k.script === script && k.group === group && k.row === row);
  if (row === "n'") return [cells[0] ?? null, null, null, null, null];
  return VOWELS.map((v) => cells.find((k) => vowelOf(k.romaji) === v) ?? null);
}

export function comboRow(script: KanaScript, row: string): Kana[] {
  return KANA.filter((k) => k.script === script && k.group === "combo" && k.row === row);
}

export function kanaOf(script: KanaScript, groups: KanaGroup[], rows?: string[]): Kana[] {
  return KANA.filter((k) => k.script === script && groups.includes(k.group) && k.kana !== "ー" && (!rows || rows.includes(k.row)));
}

// ---------- Look-alikes and sound-alikes ----------

// Shapes learners mix up. Groups may overlap (ね is like ぬ/め and like わ/れ).
export const LOOKALIKES: string[] = [
  "シツソン", "クケタ", "ワウフ", "スヌ", "チテ", "コユロ", "マムア", "ナメノ", "セヤ", "ルレ", "ホオ", "ラフ",
  "ぬめね", "われね", "はほま", "さちきそ", "るろ", "いり", "あおめ", "けは", "たな", "こに", "うつら", "しつ",
];
// Syllables that sound close (never identical: じ/ぢ and お/を are excluded as homophones).
const SOUNDALIKE: string[][] = [
  ["shi", "chi", "ji", "hi", "si"], ["tsu", "su", "zu"], ["sha", "cha", "ja"], ["shu", "chu", "ju"], ["sho", "cho", "jo"],
  ["ra", "na", "da"], ["ri", "ni", "di"], ["ru", "nu"], ["re", "ne"], ["ro", "no"], ["e", "i"], ["u", "o"], ["fu", "hu", "ho"],
  ["kyo", "kyu", "ko"], ["ryo", "ryu", "ro"], ["nyo", "nyu", "no"], ["fa", "ha"], ["fi", "hi"], ["fe", "he"], ["fo", "ho"],
  ["ti", "chi"], ["di", "ji"], ["vu", "bu"], ["va", "ba"], ["vi", "bi"], ["ve", "be"], ["vo", "bo"], ["wi", "ui"], ["we", "ue"],
  ["she", "se"], ["je", "ze"], ["che", "te"],
];
// Unvoiced ↔ voiced consonants (か/が, さ/ざ, た/だ, は/ば/ぱ).
const VOICING: string[][] = [["k", "g"], ["s", "z", "sh", "j"], ["t", "d", "ch"], ["h", "b", "p", "f"]];

const consonant = (romaji: string) => romaji.replace(/[aiueo]$/, "");
const spellings = (k: Kana) => [k.romaji, ...k.alt];

// Same sound: options with the same sound can't be told apart by ear (じ/ぢ, ず/づ, お/を).
export function homophones(a: Kana, b: Kana) {
  return a.romaji === b.romaji || a.alt.includes(b.romaji) || b.alt.includes(a.romaji);
}
export function looksAlike(a: string, b: string) {
  return a !== b && LOOKALIKES.some((g) => g.includes(a) && g.includes(b));
}
export function soundsAlike(a: Kana, b: Kana) {
  if (homophones(a, b)) return false;
  if (SOUNDALIKE.some((g) => spellings(a).some((s) => g.includes(s)) && spellings(b).some((s) => g.includes(s)))) return true;
  return vowelOf(a.romaji) === vowelOf(b.romaji) && VOICING.some((g) => g.includes(consonant(a.romaji)) && g.includes(consonant(b.romaji)) && consonant(a.romaji) !== consonant(b.romaji));
}

const COMPATIBLE: Record<KanaGroup, KanaGroup[]> = {
  basic: ["basic", "voiced"], voiced: ["basic", "voiced"], combo: ["combo"], extended: ["extended", "basic", "voiced", "combo"],
};

// Wrong options for "which kana did you hear?": same script, never the answer or a homophone,
// look-alikes and sound-alikes first, then same vowel / same row, with some randomness.
export function distractors(kana: string, n = 3, rng: () => number = Math.random): string[] {
  const info = kanaInfo(kana);
  if (!info) return [];
  const pool = KANA.filter((k) => k.script === info.script && k.kana !== info.kana && k.kana !== "ー"
    && COMPATIBLE[info.group].includes(k.group) && !homophones(k, info));
  const score = (k: Kana) => (looksAlike(k.kana, info.kana) ? 4 : 0) + (soundsAlike(k, info) ? 3 : 0)
    + (vowelOf(k.romaji) === vowelOf(info.romaji) ? 1 : 0) + (k.row === info.row ? 1 : 0) + rng() * 2;
  const picked: Kana[] = [];
  for (const k of pool.map((k) => ({ k, s: score(k) })).sort((a, b) => b.s - a.s).map((x) => x.k)) {
    if (picked.length >= n) break;
    // Two options that sound the same as each other would make the question unfair too.
    if (picked.some((p) => homophones(p, k))) continue;
    picked.push(k);
  }
  return picked.map((k) => k.kana);
}

export function shuffle<T>(list: T[], rng: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function listeningOptions(kana: string, rng: () => number = Math.random): string[] {
  return shuffle([kana, ...distractors(kana, 3, rng)], rng);
}

// True while `typed` could still grow into another accepted spelling (ん: "n" → "nn"), so a drill
// should wait for Enter instead of moving on as soon as it matches.
export function couldContinue(kana: string, typed: string) {
  const k = kanaInfo(kana);
  if (!k) return false;
  const t = typed.trim().toLowerCase();
  return spellings(k).some((s) => s.length > t.length && s.startsWith(t));
}

// ---------- Reading a whole word ----------
//
// The typed romaji is matched against the word kana by kana using the KANA table's spellings, not by
// converting it with wanakana: wanakana turns "ti" into チ and "wo" into ヲ, which would reject the
// Hepburn reading of パーティー ("paatii") or ウォッカ. Accepted forms, e.g. for コーヒー:
//   koohii · kōhī (macrons) · ko-hi- (hyphen for ー) · コーヒー / こーひー typed as kana.
// ー repeats the previous vowel ("oo"); "ou" for オー is not accepted (ボール is not ボウル).
// ッ doubles the next consonant (カップ kappu; ッチ tchi or cchi). ン is n, nn or n' (m before b/m/p).
// Kunrei spellings from the table are accepted (si, ti, tu, hu...). The greeting-final は of
// こんにちは / こんばんは reads "wa" (the old particle spelling); "ha" is accepted too.

const SMALL_TSU = new Set(["ッ", "っ"]);
const N = new Set(["ン", "ん"]);
const LONG = "ー";

function unitSpellings(unit: string): string[] {
  const k = kanaInfo(unit);
  if (k) return spellings(k).filter((s) => /^[a-z']+$/.test(s));
  const r = toRomaji(unit);
  return r && r !== unit ? [r] : [];
}

// Splits a word into kana units: two-character combinations from the table (きゃ, ティ) win.
export function kanaUnits(word: string): string[] {
  const chars = [...word];
  const out: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const two = chars[i] + (chars[i + 1] ?? "");
    if (chars[i + 1] && kanaInfo(two)) { out.push(two); i++; } else out.push(chars[i]);
  }
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

// Spellings per position (ッ merged into the following unit).
function wordParts(word: string): string[][] {
  const units = kanaUnits(word);
  const parts: string[][] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (SMALL_TSU.has(u)) {
      const next = units[i + 1];
      if (!next || next === LONG) { parts.push(["t", ""]); continue; }
      const alts = unitSpellings(next).flatMap((s) => /^[aiueo]/.test(s) ? [s] : s.startsWith("ch") ? [`t${s}`, `c${s}`] : [s[0] + s]);
      parts.push(alts);
      i++;
      continue;
    }
    if (u === LONG) {
      const prev = parts.at(-1)?.[0] ?? "";
      const v = [...prev].reverse().find((c) => "aiueo".includes(c));
      parts.push(v ? [v, "-"] : ["-"]);
      continue;
    }
    if (N.has(u)) {
      const next = unitSpellings(units[i + 1] ?? "")[0] ?? "";
      parts.push(/^[bmp]/.test(next) ? ["n", "nn", "n'", "m"] : ["n", "nn", "n'"]);
      continue;
    }
    const alts = unitSpellings(u);
    if (i === units.length - 1 && /(?:ちは|んは|では)$/.test(word)) alts.unshift("wa");
    parts.push(alts.length ? alts : [u]);
  }
  return parts;
}

// The reading to show: Hepburn with macrons for ー (コーヒー → kōhī).
export function wordRomaji(word: string): string {
  const MACRON: Record<string, string> = { a: "ā", i: "ī", u: "ū", e: "ē", o: "ō" };
  let out = "";
  for (const p of wordParts(word)) {
    const s = p[0];
    if (p.includes("-") && s.length === 1 && MACRON[s] && out.endsWith(s)) out = out.slice(0, -1) + MACRON[s];
    else out += s;
  }
  return out;
}

const MACRONS: Record<string, string[]> = {
  ā: ["aa"], ī: ["ii"], ū: ["uu"], ē: ["ee", "ei"], ō: ["oo", "ou"], â: ["aa"], î: ["ii"], û: ["uu"], ê: ["ee", "ei"], ô: ["oo", "ou"],
};

// Every plain spelling of what was typed (each macron can mean a doubled vowel, ō also "ou").
function expandMacrons(t: string): string[] {
  let out = [""];
  for (const c of t) {
    const opts = MACRONS[c] ?? [c];
    out = out.flatMap((o) => opts.map((x) => o + x));
    if (out.length > 64) break;
  }
  return out;
}

export function wordAnswerOk(word: string, typed: string): boolean {
  const t = typed.trim().toLowerCase().replace(/[\s・]+/g, "").replace(/[‐‑–—−~〜]/g, "-");
  if (!t) return false;
  // Typed (or IME-converted) kana: compare kana to kana, ignoring hiragana/katakana.
  if (isKana(t.replace(/-/g, "ー"))) return toKatakana(t.replace(/-/g, "ー")) === toKatakana(word);
  const re = new RegExp(`^${wordParts(word).map((alts) => `(?:${alts.map(esc).join("|")})`).join("")}$`);
  return expandMacrons(t).some((x) => re.test(x));
}
