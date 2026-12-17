// Pitch (intonation) of a recording, for comparing your pronunciation with a native recording.
// Japanese pitch accent is a pattern of high and low pitch, so the useful picture is the pitch
// contour over time: YIN pitch estimation (de Cheveigné & Kawahara 2002) on short frames, in
// semitones relative to the speaker's own median so a man's and a woman's voice line up.
// It shows pitch shape and timing only; it does not judge individual sounds.

export interface Frame { t: number; st: number | null } // seconds from the first voiced sound; semitones (null = no voice)
export interface Contour { frames: Frame[]; duration: number; medianHz: number | null }

const RATE = 16000;
const HOP = 0.01;
const WIN = 0.04;

// Averages down to 16 kHz (enough for voice pitch, and keeps YIN fast).
function downsample(x: Float32Array, rate: number): Float32Array {
  const k = Math.max(1, Math.round(rate / RATE));
  if (k === 1) return x;
  const out = new Float32Array(Math.floor(x.length / k));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let j = 0; j < k; j++) s += x[i * k + j];
    out[i] = s / k;
  }
  return out;
}

// YIN on one frame: the fundamental frequency in Hz, or null when the frame isn't clearly periodic.
function yin(x: Float32Array, start: number, w: number, rate: number, minHz: number, maxHz: number): number | null {
  const tauMin = Math.floor(rate / maxHz), tauMax = Math.ceil(rate / minHz);
  if (start + w + tauMax > x.length) return null;
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < w; i++) { const v = x[start + i] - x[start + i + tau]; s += v * v; }
    d[tau] = s;
  }
  // Cumulative mean normalised difference; first dip under the threshold is the period.
  let sum = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    sum += d[tau];
    d[tau] = sum > 0 ? (d[tau] * tau) / sum : 1;
  }
  let pick = -1, best = tauMin;
  for (let tau = tauMin; tau < tauMax; tau++) {
    if (d[tau] < d[best]) best = tau;
    if (d[tau] < 0.15) {
      while (tau + 1 < tauMax && d[tau + 1] < d[tau]) tau++;
      pick = tau;
      break;
    }
  }
  // Real speech (breathy vowels, compressed recordings) often never dips that low: then take the
  // deepest dip if the frame is still clearly periodic.
  if (pick < 0 && d[best] < 0.35) pick = best;
  if (pick < 0) return null;
  // Parabolic interpolation around the minimum for a finer period.
  const a = d[pick - 1], b = d[pick], c = d[pick + 1];
  const shift = (a - 2 * b + c) !== 0 ? (a - c) / (2 * (a - 2 * b + c)) : 0;
  return rate / (pick + shift);
}

export function contour(samples: Float32Array, sampleRate: number, o: { minHz?: number; maxHz?: number } = {}): Contour {
  const x = downsample(samples, sampleRate);
  const rate = sampleRate / Math.max(1, Math.round(sampleRate / RATE));
  const hop = Math.round(HOP * rate), w = Math.round(WIN * rate);
  const raw: { t: number; hz: number | null; rms: number }[] = [];
  for (let start = 0; start + w < x.length; start += hop) {
    let e = 0;
    for (let i = 0; i < w; i++) e += x[start + i] * x[start + i];
    raw.push({ t: start / rate, hz: yin(x, start, w, rate, o.minHz ?? 70, o.maxHz ?? 500), rms: Math.sqrt(e / w) });
  }
  // Voice: periodic and well above the quietest parts (breath, room noise).
  const loud = Math.max(0, ...raw.map((f) => f.rms));
  const hzs = raw.map((f) => (f.hz !== null && f.rms > loud * 0.08 ? f.hz : null));
  // A lone voiced frame is almost always an estimation error.
  for (let i = 0; i < hzs.length; i++) if (hzs[i] !== null && hzs[i - 1] == null && hzs[i + 1] == null) hzs[i] = null;
  const sorted = hzs.filter((h): h is number => h !== null).sort((a, b) => a - b);
  if (sorted.length < 2) return { frames: [], duration: 0, medianHz: null };
  const median = sorted[Math.floor(sorted.length / 2)];
  // From the first voiced sound to the last, so two recordings line up whatever silence or breath surrounds them.
  const first = hzs.findIndex((h) => h !== null);
  let last = hzs.length - 1;
  while (hzs[last] === null) last--;
  const t0 = raw[first].t;
  const frames: Frame[] = [];
  for (let i = first; i <= last; i++) {
    const st = hzs[i] === null ? null : 12 * Math.log2(hzs[i]! / median);
    frames.push({ t: raw[i].t - t0, st: st !== null && Math.abs(st) > 10 ? null : st }); // octave errors
  }
  return { frames, duration: raw[last].t - t0 + HOP, medianHz: median };
}

// The contour at n evenly spaced points, gaps filled from the neighbouring voiced frames.
export function resample(c: Contour, n = 50): number[] | null {
  const v = c.frames.filter((f) => f.st !== null) as { t: number; st: number }[];
  if (v.length < 3) return null;
  const out: number[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * c.duration;
    while (j < v.length - 2 && v[j + 1].t < t) j++;
    const a = v[j], b = v[j + 1];
    const k = b.t === a.t ? 0 : Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    out.push(a.st + (b.st - a.st) * k);
  }
  return out;
}

// How closely two pitch shapes match, 0–100: dynamic time warping (so speaking a bit faster or
// slower isn't penalised), then the average gap in semitones mapped onto a score. Rough guide only.
export function shapeMatch(a: Contour, b: Contour): number | null {
  const x = resample(a), y = resample(b);
  if (!x || !y) return null;
  const n = x.length, m = y.length;
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  const L = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  D[0][0] = 0;
  const band = Math.ceil(n * 0.25); // a warp limit: shapes must line up roughly in order
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(1, i - band); j <= Math.min(m, i + band); j++) {
      const cost = Math.abs(x[i - 1] - y[j - 1]);
      const [best, len] = [[D[i - 1][j - 1], L[i - 1][j - 1]], [D[i - 1][j], L[i - 1][j]], [D[i][j - 1], L[i][j - 1]]].reduce((p, q) => (q[0] < p[0] ? q : p));
      D[i][j] = best + cost;
      L[i][j] = len + 1;
    }
  }
  const gap = D[n][m] / L[n][m]; // mean semitones apart along the best alignment
  return Math.round(100 * Math.max(0, Math.min(1, 1 - (gap - 0.3) / 2.5)));
}

// Any voice in it at all? Under a tenth of a second of voiced sound counts as silence (wrong mic).
export const hasVoice = (c: Contour) => c.frames.filter((f) => f.st !== null).length >= 10;

// A recording's contour (browser: decodes with Web Audio).
export async function decodeContour(buf: ArrayBuffer): Promise<Contour> {
  const ctx = new AudioContext();
  try {
    const audio = await ctx.decodeAudioData(buf);
    return contour(audio.getChannelData(0), audio.sampleRate);
  } finally { void ctx.close(); }
}

// ---- Pitch accent of one word (+ particle) ----
// Pattern n (as in Kanjium and src/components/Pitch.tsx): the mora after which pitch drops, 0 = no
// drop (heiban). Said with a particle after it (やまが), n = the word's mora count (odaka) drops
// onto the particle, which is what tells it apart from heiban.

export type AccentKind = "heiban" | "atamadaka" | "nakadaka" | "odaka";
export function accentKind(pattern: number, morae: number): AccentKind {
  if (pattern === 0) return "heiban";
  if (pattern === 1) return "atamadaka";
  return pattern >= morae ? "odaka" : "nakadaka";
}
export const ACCENT_LABEL: Record<AccentKind, string> = {
  heiban: "Heiban (flat): low, then high, staying high on the particle",
  atamadaka: "Atamadaka: high on the first mora, then low",
  nakadaka: "Nakadaka: rises, then drops inside the word",
  odaka: "Odaka: rises, stays high to the end of the word, drops on the particle",
};

// Your pitch on each of n morae: the voiced span cut into n equal parts (Japanese morae are roughly
// even in length) and each part's median, in semitones. null: too little voice in that part.
export function moraLevels(c: Contour, n: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * c.duration, b = ((i + 1) / n) * c.duration;
    // The middle of each part: its edges blur into the neighbouring morae.
    const lo = a + (b - a) * 0.2, hi = b - (b - a) * 0.2;
    const v = c.frames.filter((f) => f.st !== null && f.t >= lo && f.t < hi).map((f) => f.st!).sort((x, y) => x - y);
    out.push(v.length >= 2 ? v[Math.floor(v.length / 2)] : null);
  }
  return out;
}

// Fills gaps from the neighbours (voiceless morae like す in です); null if under half the morae have voice.
export function fillLevels(levels: (number | null)[]): number[] | null {
  const known = levels.filter((x) => x !== null).length;
  if (known < Math.max(2, Math.ceil(levels.length / 2))) return null;
  return levels.map((x, i) => {
    if (x !== null) return x;
    let a = i - 1, b = i + 1;
    while (a >= 0 && levels[a] === null) a--;
    while (b < levels.length && levels[b] === null) b++;
    const l = a >= 0 ? levels[a]! : null, r = b < levels.length ? levels[b]! : null;
    return l !== null && r !== null ? l + ((r - l) * (i - a)) / (b - a) : (l ?? r)!;
  });
}

// Where the pitch drops: after mora k (1-based) if the biggest fall from one mora to the next is at
// least `minFall` semitones, else 0 (no drop). Speech drifts down anyway, flat words too, so small
// falls don't count (on native recordings, 1.5 called a fifth of flat words dropping; 2 a sixteenth).
export function findDrop(levels: number[], minFall = 2): number {
  let best = 0, at = 0;
  for (let k = 1; k < levels.length; k++) {
    const fall = levels[k - 1] - levels[k];
    if (fall > best) { best = fall; at = k; }
  }
  return best >= minFall ? at : 0;
}

// The drop heard in mora levels. Atamadaka's peak often comes late, so its fall shows after the
// second mora; but it's the one pattern that doesn't rise from the first mora to the second (all
// others start low), so a fall right after a start with no rise counts as after the first mora.
// On 119 native recordings of single words with one dictionary pattern (Tofugu and Lingua Libre),
// this agreed with the dictionary on 80%: flat 72 of 77, atamadaka 12 of 14, a drop inside the word
// 11 of 28 to the exact mora (often one late, or missed at the very end).
export function heardDrop(levels: number[]): number {
  const d = findDrop(levels);
  return (d === 1 || d === 2) && levels[1] - levels[0] < 0.5 ? 1 : d;
}

export type AccentVerdict = "match" | "close" | "different" | "unclear";
export interface AccentCheck { levels: (number | null)[]; filled: number[] | null; drop: number; expected: number; verdict: AccentVerdict }

// Your recording of the word + particle against its pattern(s) (any of them counts).
export function judgeAccent(c: Contour, morae: number, patterns: number[]): AccentCheck {
  const levels = moraLevels(c, morae + 1);
  const filled = fillLevels(levels);
  const expected = patterns[0] ?? 0;
  if (!filled) return { levels, filled, drop: 0, expected, verdict: "unclear" };
  const drop = heardDrop(filled);
  if (patterns.includes(drop)) return { levels, filled, drop, expected: drop, verdict: "match" };
  // One mora off, later in the word, may just be where the equal split put the boundary. A drop
  // after the first mora (atamadaka) is never "close": it's the whole difference between 箸 and 橋.
  const near = patterns.find((p) => p >= 2 && drop >= 2 && Math.abs(p - drop) === 1);
  return { levels, filled, drop, expected: near ?? expected, verdict: near !== undefined ? "close" : "different" };
}
