// Exam Japanese with its helps: readings for kanji words and, in the car exam, the English beside
// katakana terms, both from one checked word list (content/exams/auto.json).
import { furigana, type Readings } from "../furigana.ts";

// en: the English of the term that ends with this piece ("" on its earlier pieces).
export interface ExamPiece { text: string; rt?: string; en?: string }
// free: words another word can follow with no kana between (数回 in 数回踏む).
export interface Glossary { terms: Record<string, string>; readings: Record<string, string>; free?: string[] }

const KATA = /[ァ-ヺー・]/;
const cache = new WeakMap<Glossary, { terms: string[]; readings: Readings }>();

/** Terms match whole: オイル inside オイル・ポンプ or a longer katakana word stays part of it. */
export function annotate(text: string, g: Glossary): ExamPiece[] {
  let c = cache.get(g);
  if (!c) {
    c = {
      terms: Object.keys(g.terms).sort((a, b) => b.length - a.length),
      readings: Object.fromEntries(Object.entries(g.readings).map(([w, r]) => [w, { r, free: g.free?.includes(w) }])),
    };
    cache.set(g, c);
  }
  const out: ExamPiece[] = [];
  let plain = "";
  const flush = () => { if (plain) out.push(...furigana(plain, c.readings).map(({ text, rt }) => (rt ? { text, rt } : { text }))); plain = ""; };
  for (let i = 0; i < text.length;) {
    const start = !KATA.test(text[i - 1] ?? "") || !KATA.test(text[i]);
    const t = start ? c.terms.find((x) => text.startsWith(x, i) && !(KATA.test(x.at(-1)!) && KATA.test(text[i + x.length] ?? ""))) : undefined;
    if (!t) { plain += text[i++]; continue; }
    flush();
    // A term can hold kanji of its own (排気ガス): those get readings like any other.
    const inner = furigana(t, c.readings).map(({ text, rt }, k, all) => ({ text, ...(rt ? { rt } : {}), en: k === all.length - 1 ? g.terms[t] : "" }));
    out.push(...inner);
    i += t.length;
  }
  flush();
  return out;
}

/** Kanji left without a reading and katakana words left without English: both must be empty. */
export function gaps(text: string, g: Glossary): string[] {
  const p = annotate(text, g);
  return [
    ...p.filter((x) => !x.rt).flatMap((x) => x.text.match(/[㐀-鿿々]+/g) ?? []),
    ...p.filter((x) => x.en === undefined).flatMap((x) => x.text.match(/[ァ-ヺ][ァ-ヺー・]+/g) ?? []),
  ];
}
