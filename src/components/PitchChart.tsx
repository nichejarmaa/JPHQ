// Pitch pictures for the speaking pages: two contours on one chart, a target pitch per mora
// (VOICEVOX's accent data), and one word's pitch accent, expected against yours, mora by mora.
import type { Contour } from "../lib/pitch.ts";
import type { AccentCheck } from "../lib/pitch.ts";
import type { AccentPhrase } from "../lib/speech.ts";
import { morae, pitchLevels } from "./Pitch.tsx";
import { Loading, cx } from "./ui.tsx";

export const Swatch = ({ model = false }: { model?: boolean }) =>
  <span className={cx("inline-block w-3 h-0.5 align-middle mr-1", model ? "bg-m-mature" : "bg-accent")} />;

export const tempo = (model: number, mine: number) => {
  const r = mine / model;
  return Math.abs(r - 1) < 0.15 ? "about the same pace" : r > 1 ? `${Math.round((r - 1) * 100)}% slower` : `${Math.round((1 - r) * 100)}% faster`;
};

// Both contours on one chart, each stretched to the full width so timing differences don't hide the shape.
// model: undefined = still loading, null = there is none (only yours is drawn).
export function PitchChart({ native: model, mine }: { native: Contour | null | undefined; mine: Contour | null }) {
  const W = 600, H = 160, R = 6; // ±6 semitones
  const path = (c: Contour) => {
    let d = "";
    let pen = false;
    for (const f of c.frames) {
      if (f.st === null) { pen = false; continue; }
      const x = (f.t / c.duration) * W, y = H / 2 - (Math.max(-R, Math.min(R, f.st)) / R) * (H / 2 - 6);
      d += `${pen ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  if (model === undefined) return <Loading />;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40 rounded-md bg-paper" role="img"
      aria-label={[model && "the model's pitch contour", mine && "yours"].filter(Boolean).join(" and ") || "Pitch chart (nothing recorded yet)"}>
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-line" strokeDasharray="4 4" />
      {model && <path d={path(model)} fill="none" className="stroke-m-mature" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
      {mine && <path d={path(mine)} fill="none" className="stroke-accent" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

// VOICEVOX's target pitch, one dot per mora (katakana), phrase by phrase; voiceless morae are hollow.
export function MoraPitch({ phrases }: { phrases: AccentPhrase[] }) {
  const all = phrases.flatMap((p) => p.moras.map((m) => m.pitch)).filter((p) => p > 0);
  if (!all.length) return null;
  const lo = Math.min(...all), hi = Math.max(...all), span = Math.max(hi - lo, 0.05);
  const W = 22, H = 34, GAP = 12;
  let x = 0;
  const cols: { x: number; text: string; y: number | null; phrase: number }[] = [];
  phrases.forEach((p, pi) => {
    if (pi) x += GAP;
    for (const m of p.moras) { cols.push({ x, text: m.text, y: m.pitch > 0 ? 4 + (1 - (m.pitch - lo) / span) * (H - 8) : null, phrase: pi }); x += W; }
  });
  const d = cols.map((c, i) => (c.y === null ? "" : `${i && cols[i - 1].y !== null && cols[i - 1].phrase === c.phrase ? "L" : "M"}${c.x + W / 2},${c.y}`)).join("");
  return (
    <div className="overflow-x-auto">
      <svg width={x} height={H + 22} role="img" aria-label="Target pitch per mora" className="text-m-mature">
        <path d={d} fill="none" stroke="currentColor" strokeWidth={1.6} />
        {cols.map((c, i) => (
          <g key={i}>
            {c.y !== null ? <circle cx={c.x + W / 2} cy={c.y} r={3} fill="currentColor" /> : <circle cx={c.x + W / 2} cy={H / 2} r={3} fill="none" stroke="currentColor" opacity={0.5} />}
            <text x={c.x + W / 2} y={H + 16} textAnchor="middle" className="fill-ink-soft jp" fontSize={13}>{c.text}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

// One word + particle: the expected high/low per mora against your pitch per mora, with each drop marked.
export function AccentCompare({ reading, particle, pattern, check }: { reading: string; particle: string; pattern: number; check: AccentCheck | null }) {
  const m = [...morae(reading), particle];
  const expected = pitchLevels(m.length - 1, pattern);
  const W = 46, H = 70, top = 10, bottom = H - 10;
  const known = (check?.levels ?? []).filter((v): v is number => v !== null);
  const lo = Math.min(...known), hi = Math.max(...known), span = Math.max(hi - lo, 1); // at least a semitone, so a flat voice draws flat
  const yMine = (v: number) => bottom - ((v - lo) / span) * (bottom - top);
  const yExp = (h: boolean) => (h ? top : bottom);
  const line = (ys: (number | null)[]) => ys.map((y, i) => (y === null ? "" : `${i && ys[i - 1] !== null ? "L" : "M"}${i * W + W / 2},${y}`)).join("");
  const dropX = (k: number) => k * W; // between mora k and k+1
  const mine = check ? check.levels.map((v) => (v === null ? null : yMine(v))) : [];
  return (
    <div className="overflow-x-auto">
      <svg width={m.length * W} height={H + 24} role="img" aria-label={`Expected pitch per mora${check ? " and yours" : ""}`}>
        {pattern > 0 && <line x1={dropX(pattern)} x2={dropX(pattern)} y1={0} y2={H} className="stroke-m-mature" strokeDasharray="3 3" opacity={0.6} />}
        {check && check.verdict !== "unclear" && check.drop > 0 && <line x1={dropX(check.drop)} x2={dropX(check.drop)} y1={0} y2={H} className="stroke-accent" strokeDasharray="3 3" opacity={0.6} />}
        <path d={line(expected.map(yExp))} fill="none" className="stroke-m-mature" strokeWidth={3} strokeLinejoin="round" />
        {expected.map((h, i) => <circle key={i} cx={i * W + W / 2} cy={yExp(h)} r={4} className="fill-m-mature" />)}
        {check && known.length > 0 && <path d={line(mine)} fill="none" className="stroke-accent" strokeWidth={2} strokeLinejoin="round" />}
        {check && mine.map((y, i) => y === null
          ? <circle key={i} cx={i * W + W / 2} cy={H / 2} r={4} fill="none" className="stroke-accent" opacity={0.5} />
          : <circle key={i} cx={i * W + W / 2} cy={y} r={4} className="fill-accent" />)}
        {m.map((t, i) => (
          <text key={i} x={i * W + W / 2} y={H + 18} textAnchor="middle" fontSize={16} className={cx("jp", i === m.length - 1 ? "fill-ink-faint" : "fill-ink")}>{t}</text>
        ))}
      </svg>
    </div>
  );
}
