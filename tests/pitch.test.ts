// Pitch contours for speaking practice, on synthetic voices with a known pitch.
import { describe, it, expect } from "vitest";
import { contour, shapeMatch } from "../src/lib/pitch.ts";

// A buzzy tone (fundamental + harmonics, like a voice) gliding from f0 to f1 Hz, with silence around it.
function glide(f0: number, f1: number, seconds = 1, rate = 44100, pad = 0.2) {
  const n = Math.round(seconds * rate), p = Math.round(pad * rate);
  const x = new Float32Array(n + 2 * p);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const f = f0 + ((f1 - f0) * i) / n;
    phase += (2 * Math.PI * f) / rate;
    x[p + i] = 0.5 * Math.sin(phase) + 0.25 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase);
  }
  return x;
}

describe("pitch contour", () => {
  it("finds the pitch of a steady tone and trims the silence", () => {
    const c = contour(glide(200, 200), 44100);
    expect(c.medianHz).toBeGreaterThan(195);
    expect(c.medianHz).toBeLessThan(205);
    expect(c.duration).toBeGreaterThan(0.9);
    expect(c.duration).toBeLessThan(1.1);
  });

  it("follows a rise in semitones relative to the speaker", () => {
    const c = contour(glide(150, 300), 44100);
    const v = c.frames.filter((f) => f.st !== null).map((f) => f.st!);
    expect(v[v.length - 1] - v[0]).toBeGreaterThan(10); // an octave is 12 semitones
  });

  it("scores the same shape in another voice and tempo high, the opposite shape low", () => {
    const native = contour(glide(220, 330), 44100);
    const deeper = contour(glide(110, 165, 1.4), 44100); // an octave lower, slower
    const falling = contour(glide(330, 220), 44100);
    expect(shapeMatch(native, deeper)!).toBeGreaterThan(85);
    expect(shapeMatch(native, falling)!).toBeLessThan(50);
  });

  it("has nothing to say about silence", () => {
    const c = contour(new Float32Array(44100), 44100);
    expect(c.frames).toEqual([]);
    expect(shapeMatch(c, c)).toBeNull();
  });
});
