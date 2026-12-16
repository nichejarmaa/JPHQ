// Stroke checking for the Writing tab: a drawn stroke against KanjiVG's expected stroke, both in
// KanjiVG's 109×109 box. Both are resampled to the same number of points along their length and
// compared point by point, so position, shape and direction all count; how neat it looks doesn't.
// Pure (no DOM): the page samples the SVG paths and hands the points in.

export type Pt = [number, number];
export const N = 24;

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const length = (pts: Pt[]) => pts.reduce((s, p, i) => (i ? s + dist(pts[i - 1], p) : 0), 0);

// `n` points evenly spaced along the line through `pts`.
export function resample(pts: Pt[], n = N): Pt[] {
  if (pts.length === 0) return [];
  const total = length(pts);
  if (total === 0) return Array.from({ length: n }, () => pts[0]);
  const step = total / (n - 1);
  const out: Pt[] = [pts[0]];
  let acc = 0;
  let prev = pts[0];
  for (let i = 1; i < pts.length && out.length < n; i++) {
    let cur = pts[i];
    let d = dist(prev, cur);
    while (acc + d >= step && out.length < n) {
      const t = (step - acc) / d;
      const p: Pt = [prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])];
      out.push(p);
      prev = p;
      d = dist(prev, cur);
      acc = 0;
    }
    acc += d;
    prev = cur;
    cur = pts[i];
  }
  while (out.length < n) out.push(pts[pts.length - 1]);
  return out;
}

const meanGap = (a: Pt[], b: Pt[]) => a.reduce((s, p, i) => s + dist(p, b[i]), 0) / a.length;

export type Verdict = "ok" | "reversed" | "off";

// Is `drawn` the expected stroke? Tolerances grow a little with the stroke's length; dots and
// short ticks are judged mostly by where they are.
export function judge(drawn: Pt[], expected: Pt[]): Verdict {
  const want = length(expected), got = length(drawn);
  const a = resample(drawn), b = resample(expected);
  const tol = 12 + 0.09 * want;
  const fwd = meanGap(a, b), rev = meanGap(a, [...b].reverse());
  const short = want < 18;
  const sizeOk = short ? got < 45 : got > want * 0.45 && got < want * 1.9;
  if (fwd < tol && sizeOk) return "ok";
  if (!short && rev < tol && sizeOk && rev < fwd * 0.6) return "reversed";
  return "off";
}

// Which later stroke (if any) the drawn one matches: for "that's stroke 5, this one comes first".
export function matchesLater(drawn: Pt[], strokes: Pt[][], from: number): number | null {
  for (let i = from + 1; i < strokes.length; i++) if (judge(drawn, strokes[i]) === "ok") return i;
  return null;
}
