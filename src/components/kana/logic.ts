// Pure kana logic used by the chart, review cards and drills (no React, no server): chart layout,
// look-alike / sound-alike distractors and checking a typed romaji reading of a whole word.
import { toKatakana, toRomaji, isKana } from "wanakana";
import { KANA, PARTICLE_OPTIONS, kanaInfo, type Kana, type KanaGroup, type KanaScript } from "../../../shared/kana.ts";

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
export const scriptOf = (kana: string): KanaScript => (/^[ァ-ヺ]/.test(kana) ? "katakana" : "hiragana");
/** The look-alike sets of one script. */
export const lookalikeSets = (script: KanaScript) => LOOKALIKES.filter((s) => scriptOf(s) === script).map((s) => [...s]);
/** Every kana that shares a look-alike set with this one, itself first; empty when there is none. */
export function lookalikesOf(kana: string): string[] {
  const all = LOOKALIKES.filter((s) => s.includes(kana)).flatMap((s) => [...s]);
  return all.length ? [...new Set([kana, ...all])] : [];
}

// Syllables that sound close (never identical: じ/ぢ and お/を are excluded as homophones).
const SOUNDALIKE: string[][] = [
  ["shi", "chi", "ji", "hi", "si"], ["tsu", "su", "zu"], ["sha", "cha", "ja"], ["shu", "chu", "ju"], ["sho", "cho", "jo"],
  ["ra", "na", "da"], ["ri", "ni", "di"], ["ru", "nu"], ["re", "ne"], ["ro", "no"], ["e", "i"], ["u", "o"], ["fu", "hu", "ho"],
  ["kyo", "kyu", "ko"], ["ryo", "ryu", "ro"], ["nyo", "nyu", "no"], ["fa", "ha"], ["fi", "hi"], ["fe", "he"], ["fo", "ho"],
  ["ti", "chi"], ["di", "ji"], ["vu", "bu"], ["va", "ba"], ["vi", "bi"], ["ve", "be"], ["vo", "bo"], ["wi", "ui"], ["we", "ue"],
  ["n", "nu"], ["n", "mu"], ["n", "u"], ["she", "se"], ["je", "ze"], ["che", "te"],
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
// look-alikes and sound-alikes first, then same vowel / same row, with some randomness. ん is heard
// at the end of a word, the others at the start, where it never stands: it isn't offered for them.
export function distractors(kana: string, n = 3, rng: () => number = Math.random): string[] {
  const info = kanaInfo(kana);
  if (!info) return [];
  const pool = KANA.filter((k) => k.script === info.script && k.kana !== info.kana && k.kana !== "ー" && k.romaji !== "n"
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

// を is heard as a particle in a phrase, so it stands beside other particles.
export function listeningOptions(kana: string, rng: () => number = Math.random): string[] {
  if (kana === "を") return shuffle([kana, ...shuffle([...PARTICLE_OPTIONS], rng).slice(0, 3)], rng);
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

// ---------- Speed drill: what to drill ----------

export const GROUPS: KanaGroup[] = ["basic", "voiced", "combo", "extended"];
export const ROWS: Record<KanaGroup, string[]> = { basic: BASIC_ROWS, voiced: VOICED_ROWS, combo: COMBO_ROWS, extended: [] };
export const DRILL_LENGTHS = [10, 20, 50, 100];

/** picked: the kana chosen one by one, by row or by look-alike set, in chart order; none = everything in `groups`. */
export interface DrillSetup { script: KanaScript; groups: KanaGroup[]; picked: string[]; count: number; ordered: boolean }

const inChartOrder = (script: KanaScript, kana: Iterable<string>) => {
  const want = new Set(kana);
  return KANA.filter((k) => k.script === script && k.kana !== "ー" && want.has(k.kana));
};
/** Reads picked kana out of `rows=k,s` (whole rows of the groups) and `kana=シツソン` (single ones). */
export function readPicked(params: URLSearchParams, script: KanaScript, groups: KanaGroup[] = GROUPS): string[] {
  const rows = params.get("rows")?.split(",").filter(Boolean) ?? [];
  return inChartOrder(script, [...(rows.length ? kanaOf(script, groups, rows).map((k) => k.kana) : []), ...kanaUnits(params.get("kana") ?? "")]).map((k) => k.kana);
}
/** The same the other way: full rows by name, the rest by kana, so a link stays short. */
export function pickedParams(script: KanaScript, picked: string[]): { groups: KanaGroup[]; rows: string[]; kana: string } {
  const has = new Set(picked), list = inChartOrder(script, picked);
  const groups = GROUPS.filter((g) => list.some((k) => k.group === g));
  const rows = groups.flatMap((g) => ROWS[g].filter((r) => kanaOf(script, [g], [r]).every((k) => has.has(k.kana)) && kanaOf(script, [g], [r]).length));
  return { groups, rows, kana: list.filter((k) => !(k.group !== "extended" && rows.includes(k.row))).map((k) => k.kana).join("") };
}

export function parseDrill(params: URLSearchParams): DrillSetup {
  const script: KanaScript = params.get("script") === "katakana" ? "katakana" : "hiragana";
  const asked = (params.get("groups") ?? "").split(",").filter((g): g is KanaGroup => GROUPS.includes(g as KanaGroup) && (script === "katakana" || g !== "extended"));
  const base: KanaGroup[] = asked.length ? asked : ["basic"];
  const picked = readPicked(params, script, base);
  const groups = GROUPS.filter((g) => base.includes(g) || picked.some((k) => kanaInfo(k)?.group === g));
  const n = Number(params.get("n"));
  return { script, groups, picked, count: DRILL_LENGTHS.includes(n) ? n : 20, ordered: params.get("order") === "ordered" };
}
export function drillQuery(s: DrillSetup): string {
  // Extended katakana share row names with the basic ones (ティ is a "t" too), so with them every pick is spelled out.
  const p = s.groups.includes("extended") ? { rows: [], kana: s.picked.join("") } : pickedParams(s.script, s.picked);
  return new URLSearchParams({
    script: s.script, groups: s.groups.join(","), ...(p.rows.length ? { rows: p.rows.join(",") } : {}), ...(p.kana ? { kana: p.kana } : {}),
    n: String(s.count), ...(s.ordered ? { order: "ordered" } : {}),
  }).toString();
}
export const drillPool = (s: DrillSetup) => (s.picked.length ? s.picked : kanaOf(s.script, s.groups).map((k) => k.kana));

/** Adds all of `list`, or takes it out again when all of it is already picked. A kana that another
 *  fully picked set in `keep` needs stays: taking out われね leaves ね for ぬめね. */
export function togglePicked(picked: string[], list: string[], keep: string[][] = []): string[] {
  if (!list.every((k) => picked.includes(k))) return [...new Set([...picked, ...list])];
  const needed = new Set(keep.filter((s) => s !== list && s.join() !== list.join() && s.every((k) => picked.includes(k))).flat());
  return picked.filter((k) => !list.includes(k) || needed.has(k));
}

/** What a drill is, in a few words: "rows k s", "シツソン", "12 kana". */
export function describePicked(script: KanaScript, picked: string[]): string {
  const p = pickedParams(script, picked);
  if (p.rows.length && !p.kana) return `rows ${p.rows.map((r) => (r === "n'" ? "n" : r)).join(" ")}`;
  return picked.length <= 10 ? inChartOrder(script, picked).map((k) => k.kana).join("") : `${picked.length} kana`;
}

/** n kana from the pool. Shuffled: everything comes once before anything comes again. Up to four kana
 *  would then be easy to predict (the last of a round is always known), so there one may come again a
 *  little early. Never the same kana twice in a row, except now and then with only two: strict turns
 *  could be answered without looking. */
export function drillDeck(pool: string[], n: number, ordered = false, rng: () => number = Math.random): string[] {
  if (ordered) return pool.length ? Array.from({ length: n }, (_, i) => pool[i % pool.length]) : [];
  const seen = new Map(pool.map((k) => [k, 0])), out: string[] = [];
  const slack = pool.length <= 4 ? 1 : 0;
  while (out.length < n && pool.length) {
    const last = out.at(-1), least = Math.min(...seen.values());
    const again = pool.length === 2 && last !== out.at(-2) && rng() < 0.3;
    const others = pool.filter((k) => k !== last || again || pool.length === 1);
    const due = others.filter((k) => seen.get(k)! <= least + slack);
    const from = due.length ? due : others;
    const next = again ? last! : from[Math.floor(rng() * from.length)];
    seen.set(next, seen.get(next)! + 1);
    out.push(next);
  }
  return out;
}
