// Furigana from a checked word list (not a tokenizer): finds the listed words in a text, longest
// first, and lines each reading up with the kanji it belongs to.

// known: you already know how the word is read. free: another word can follow with no kana between
// (昨日 in 昨日買った).
export interface Reading { r: string; known?: boolean; free?: boolean }
export type Readings = Record<string, Reading>;
export interface Piece { text: string; rt?: string; word?: string }

export const KANJI = /[㐀-鿿々〇]/;

// 食べ物 + たべもの → 食(た) べ 物(もの). Kana and other signs in the word must appear in the reading.
export function align(word: string, reading: string): Piece[] | null {
  const runs = word.match(/[㐀-鿿々〇]+|[^㐀-鿿々〇]+/g) ?? [];
  const re = new RegExp(`^${runs.map((x) => (KANJI.test(x) ? "(.+?)" : x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`);
  const m = re.exec(reading);
  if (!m) return null;
  let i = 0;
  return runs.map((text) => (KANJI.test(text) ? { text, rt: m[++i], word } : { text, word }));
}

/** The text in pieces. A word is only matched whole: never as part of a longer run of kanji, so a
 *  compound that isn't in the list stays bare instead of getting a wrong reading. */
export function furigana(text: string, readings: Readings): Piece[] {
  const words = Object.keys(readings).sort((a, b) => b.length - a.length);
  const out: Piece[] = [];
  const plain = (ch: string) => { const last = out.at(-1); if (last && !last.word) last.text += ch; else out.push({ text: ch }); };
  let open = true; // a word may start here: not in the middle of a run of kanji
  for (let i = 0; i < text.length;) {
    const w = open ? words.find((x) => text.startsWith(x, i) && (readings[x].free || !(KANJI.test(x.at(-1)!) && KANJI.test(text[i + x.length] ?? "")))) : undefined;
    const pieces = w && align(w, readings[w].r);
    if (!pieces) { open = !KANJI.test(text[i]); plain(text[i++]); continue; }
    out.push(...pieces);
    i += w!.length;
    open = true;
  }
  return out;
}
