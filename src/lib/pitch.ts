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
