// Notices and price lists in JLPT-style passages line their columns up with full-width spaces. On a
// narrow screen those rows would wrap and lose their columns, so the page draws them as blocks that
// scroll sideways. This splits a passage into those blocks, right-aligned signatures and plain text.
export interface PassageBlock { kind: "text" | "table" | "right"; lines: string[] }

const ROW = /[^\s　][ 　]{2,}[^\s　]/;     // two or more spaces between words
const COLUMNS = /[^\s　][ 　]{3,}[^\s　]/; // three or more: padding, not just a separator
const SIGNED = /^[ 　]{8,}[^\s　]/;        // pushed to the right edge: who wrote it

export function passageBlocks(body: string): PassageBlock[] {
  const lines = body.split("\n");
  const table = new Set<number>();
  // Per paragraph: from its first row to its last, with the rows between them that fill their columns
  // or run on to the next line and so have no gap of their own.
  for (let start = 0; start < lines.length; start++) {
    if (!lines[start].trim()) continue;
    let end = start;
    while (lines[end + 1]?.trim()) end++;
    const rows = Array.from({ length: end - start + 1 }, (_, k) => start + k).filter((i) => ROW.test(lines[i]));
    if (rows.length > 1 && rows.some((i) => COLUMNS.test(lines[i]))) {
      const widest = Math.max(...rows.map((i) => lines[i].length));
      for (let i = rows[0]; i <= rows.at(-1)!; i++) if (lines[i].length <= widest * 1.25) table.add(i); // a longer line is a sentence
    }
    start = end;
  }
  const out: PassageBlock[] = [];
  lines.forEach((l, i) => {
    const kind = table.has(i) ? "table" : SIGNED.test(l) && !ROW.test(l) ? "right" : "text";
    const line = kind === "right" ? l.trim() : l;
    if (out.at(-1)?.kind === kind) out.at(-1)!.lines.push(line);
    else out.push({ kind, lines: [line] });
  });
  return out;
}
