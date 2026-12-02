// Works out which reading each kanji takes inside a word, e.g. 火山/かざん → 火=か, 山=ざん.
// Only exact segmentations using the kanji's KANJIDIC readings (plus regular sound changes) are
// accepted; anything else returns null rather than guessing.
import { toHiragana } from "wanakana";
import { isKanji } from "./components.ts";

const VOICED: Record<string, string[]> = {
  か: ["が"], き: ["ぎ"], く: ["ぐ"], け: ["げ"], こ: ["ご"], さ: ["ざ"], し: ["じ"], す: ["ず"], せ: ["ぜ"], そ: ["ぞ"],
  た: ["だ"], ち: ["ぢ", "じ"], つ: ["づ", "ず"], て: ["で"], と: ["ど"], は: ["ば", "ぱ"], ひ: ["び", "ぴ"], ふ: ["ぶ", "ぷ"],
  へ: ["べ", "ぺ"], ほ: ["ぼ", "ぽ"],
};
const GEMINATE = new Set(["く", "き", "つ", "ち"]);

// All surface forms a reading can take: as-is, rendaku (first kana voiced), and gemination (last kana → っ).
function variants(r: string, first: boolean): string[] {
  const out = new Set([r]);
  if (!first) for (const v of VOICED[r[0]] ?? []) out.add(v + r.slice(1));
  if (r.length > 1 && GEMINATE.has(r.at(-1)!)) for (const x of [...out]) out.add(x.slice(0, -1) + "っ");
  return [...out];
}

// Candidate readings for one kanji from KANJIDIC on/kun lists, keyed to what they look like in a word.
export function candidateReadings(on: string[], kun: string[]): { surface: string; base: string; type: "on" | "kun" }[] {
  const out: { surface: string; base: string; type: "on" | "kun" }[] = [];
  for (const r of on) out.push({ surface: toHiragana(r.replace(/-/g, "")), base: r.replace(/-/g, ""), type: "on" });
  for (const r of kun) {
    const clean = r.replace(/-/g, "");
    const stem = clean.split(".")[0];
    out.push({ surface: stem, base: clean, type: "kun" });
    if (clean.includes(".")) out.push({ surface: clean.replace(".", ""), base: clean, type: "kun" });
  }
  return out.filter((x) => x.surface);
}

export interface Aligned { kanji: string; reading: string; base: string; type: "on" | "kun" }

export function align(
  text: string,
  reading: string,
  readingsOf: (k: string) => { surface: string; base: string; type: "on" | "kun" }[],
): Aligned[] | null {
  const target = toHiragana(reading);
  const chars = [...text];
  const go = (ci: number, ri: number, prev: string | null): Aligned[] | null => {
    if (ci === chars.length) return ri === target.length ? [] : null;
    const ch = chars[ci];
    const k = ch === "々" ? prev : ch;
    if (k && isKanji(k)) {
      for (const cand of readingsOf(k)) {
        for (const v of variants(cand.surface, ci === 0)) {
          if (target.startsWith(v, ri)) {
            const rest = go(ci + 1, ri + v.length, k);
            if (rest) return [{ kanji: k, reading: v, base: cand.base, type: cand.type }, ...rest];
          }
        }
      }
      return null;
    }
    const kana = toHiragana(ch);
    return target.startsWith(kana, ri) ? go(ci + 1, ri + kana.length, prev) : null;
  };
  return go(0, 0, null);
}
