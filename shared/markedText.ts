// Japanese text with its readings written in: 今日[きょう]は友[とも]だちと行[い]きます. A bracket gives
// the reading of the kanji right before it, so two words in a row each get their own: 昨日[きのう]買[か]った.
const KANJI = "㐀-鿿々〇ヶ";
export interface Run { start: number; end: number; rt: string } // offsets in the plain text
export interface Marked { text: string; runs: Run[]; missing: { at: number; kanji: string }[] }

export function parseMarked(source: string): Marked {
  let text = "";
  const runs: Run[] = [], missing: Marked["missing"] = [];
  const re = new RegExp(`([${KANJI}]+)(?:\\[([^\\]]*)\\])?|[^${KANJI}]`, "gu");
  for (const m of source.matchAll(re)) {
    const start = text.length;
    text += m[1] ?? m[0];
    if (!m[1]) continue;
    if (m[2]) runs.push({ start, end: text.length, rt: m[2] }); else missing.push({ at: start, kanji: m[1] });
  }
  return { text, runs, missing };
}
