// What you said against what you meant to say. Speech recognisers write Japanese with kanji, and
// not always the kanji you used (今日 / きょう), so both are compared by reading (hiragana from the
// tokenizer), character by character. A rough guide to whether you'd be understood: recognisers
// guess the likeliest Japanese, so they forgive pronunciation more than a listener might.
import { readingOf } from "./reader.ts";

export type DiffPart = { t: "same" | "missing" | "extra"; text: string };

export interface SpokenCheck {
  heard: string;           // the recogniser's guess that matches best
  heardReading: string;
  expectedReading: string;
  score: number;           // 0–100: how much of the two readings line up
  diff: DiffPart[];        // over the readings: missing = in the expected text, not heard
}

// Longest common subsequence over characters, as runs of same / missing / extra.
export function diffChars(expected: string, heard: string): DiffPart[] {
  const a = [...expected], b = [...heard];
  const L = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const out: DiffPart[] = [];
  const push = (t: DiffPart["t"], ch: string) => {
    const last = out.at(-1);
    if (last?.t === t) last.text += ch; else out.push({ t, text: ch });
  };
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { push("same", a[i]); i++; j++; }
    else if (j < b.length && (i === a.length || L[i][j + 1] >= L[i + 1][j])) push("extra", b[j++]);
    else push("missing", a[i++]);
  }
  return out;
}

export function matchScore(diff: DiffPart[]) {
  let same = 0, a = 0, b = 0;
  for (const p of diff) {
    const n = [...p.text].length;
    if (p.t === "same") { same += n; a += n; b += n; } else if (p.t === "missing") a += n; else b += n;
  }
  return a + b ? Math.round((200 * same) / (a + b)) : 0;
}

// Punctuation and spaces don't count (recognisers add their own, sometimes half-width "?").
const reading = async (text: string) => (await readingOf(text)).replace(/[\s\p{P}\p{S}]/gu, "");

export async function compareSpoken(heard: string[], expected: string): Promise<SpokenCheck> {
  const expectedReading = await reading(expected);
  let best: SpokenCheck | null = null;
  for (const h of heard.filter((x) => x.trim()).slice(0, 5)) {
    const heardReading = await reading(h);
    const diff = diffChars(expectedReading, heardReading);
    const score = matchScore(diff);
    if (!best || score > best.score) best = { heard: h.trim(), heardReading, expectedReading, score, diff };
  }
  return best ?? { heard: "", heardReading: "", expectedReading, score: 0, diff: expectedReading ? [{ t: "missing", text: expectedReading }] : [] };
}
