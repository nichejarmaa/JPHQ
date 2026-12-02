import { useEffect, useRef, useState } from "react";
import { Button } from "./ui.tsx";

// KanjiVG stroke paths (viewBox 0 0 109 109), drawn in order with stroke numbers.
// "Play" redraws them one at a time.
export function StrokeOrder({ paths, size = 160 }: { paths: string[]; size?: number }) {
  const refs = useRef<(SVGPathElement | null)[]>([]);
  const timer = useRef<number[]>([]);
  const [playing, setPlaying] = useState(false);

  const stop = () => { timer.current.forEach(clearTimeout); timer.current = []; };
  useEffect(() => () => stop(), []);
  useEffect(() => { stop(); setPlaying(false); reset(); }, [paths]); // eslint-disable-line react-hooks/exhaustive-deps

  function reset() {
    for (const p of refs.current) if (p) { p.style.transition = "none"; p.style.strokeDasharray = ""; p.style.strokeDashoffset = ""; }
  }

  const play = () => {
    stop();
    setPlaying(true);
    const els = refs.current.filter(Boolean) as SVGPathElement[];
    // Hide every stroke first.
    for (const p of els) {
      const len = p.getTotalLength();
      p.style.transition = "none";
      p.style.strokeDasharray = `${len}`;
      p.style.strokeDashoffset = `${len}`;
    }
    let t = 50;
    els.forEach((p, i) => {
      const len = p.getTotalLength();
      const dur = Math.max(250, Math.min(700, len * 6));
      timer.current.push(window.setTimeout(() => {
        p.style.transition = `stroke-dashoffset ${dur}ms ease-in-out`;
        p.style.strokeDashoffset = "0";
        if (i === els.length - 1) timer.current.push(window.setTimeout(() => { setPlaying(false); reset(); }, dur + 100));
      }, t));
      t += dur + 120;
    });
  };

  const starts = paths.map((d) => {
    const m = d.match(/^\s*[Mm]\s*(-?[\d.]+)[,\s]+(-?[\d.]+)/);
    return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
  });

  return (
    <div className="flex items-end gap-3">
      <svg viewBox="0 0 109 109" width={size} height={size} className="text-ink shrink-0 rounded-md border border-line bg-paper" role="img"
        aria-label={`Stroke order, ${paths.length} strokes`}>
        <line x1="54.5" y1="0" x2="54.5" y2="109" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="2 2" />
        <line x1="0" y1="54.5" x2="109" y2="54.5" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="2 2" />
        {paths.map((d, i) => (
          <path key={i} ref={(el) => { refs.current[i] = el; }} d={d} fill="none" stroke="currentColor" strokeWidth={3}
            strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {!playing && starts.map((s, i) => s && (
          <text key={i} x={s.x - 3.5} y={s.y - 1.5} fontSize="6" fill="var(--color-accent)" fontFamily="var(--font-sans)" textAnchor="middle">{i + 1}</text>
        ))}
      </svg>
      <Button onClick={play} disabled={playing} className="h-7 text-xs">{playing ? "Playing…" : "Play"}</Button>
    </div>
  );
}
