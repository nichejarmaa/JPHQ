// KRADFILE writes some components as stand-in kanji because the real radical forms were not
// in JIS X 0208 (e.g. 化 means the person radical ⺅). Map them back so 休 shows ⺅, not 化.
// Source: RADKFILE documentation (https://www.edrdg.org/krad/kradinf.html), stand-in table.
const STAND_INS: Record<string, string> = {
  化: "⺅", 个: "𠆢", 并: "丷", 刈: "⺉", 乞: "𠂉", 込: "⻌", 尚: "⺌", 忙: "⺖", 扎: "⺘", 汁: "⺡",
  犯: "⺨", 艾: "⺾", 邦: "⻏", 阡: "⻖", 老: "⺹", 杰: "灬", 礼: "⺭", 疔: "疒", 禹: "禸", 初: "⻂",
  買: "罒", 滴: "啇", "｜": "丨",
};

export function componentDisplay(c: string): string {
  return STAND_INS[c] ?? c;
}

// Kangxi radical number (1-214) → its character, via the Unicode Kangxi Radicals block
// (U+2F00 = radical 1). NFKC folds ⽕ to the ordinary 火 so it links to the kanji node.
export function radicalChar(n: number): string {
  return String.fromCodePoint(0x2f00 + n - 1).normalize("NFKC");
}

// CJK Unified Ideographs (+ Extension A) and the iteration mark 々 is not a kanji for our purposes.
export function isKanji(ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  return (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x20000 && cp <= 0x2a6df);
}
