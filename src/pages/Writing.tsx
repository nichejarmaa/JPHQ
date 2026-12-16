// Writing (書く): write a kana or kanji with your finger, pen or mouse, stroke by stroke. Each stroke
// is checked against KanjiVG's (src/lib/strokes.ts): the right stroke, in the right direction, in
// roughly the right place. Three levels: trace over the outline, write with a hint after a miss, or
// from memory. Not SRS: nothing here changes your reviews; results go to the drill log.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.ts";
import { judge, matchesLater, type Pt } from "../lib/strokes.ts";
import { ErrorNote, Loading, cx } from "../components/ui.tsx";
import { StrokeOrder } from "../components/StrokeOrder.tsx";
import { SaveDrill } from "../components/SaveDrill.tsx";
import type { answerWriting, writingQuestion } from "../../server/basics/writing.ts";
import { PartsLine } from "./basics/Lookalike.tsx";
import { Segmented, useParam, useSession, useTimer } from "./basics/shared.tsx";

type Question = ReturnType<typeof writingQuestion>;
type Result = ReturnType<typeof answerWriting>;
type Mode = "trace" | "hint" | "memory";

// Points along each KanjiVG path, read from a hidden SVG (the browser does the path maths).
function sample(paths: string[]): Pt[][] {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("style", "position:absolute;width:0;height:0;visibility:hidden");
  document.body.appendChild(svg);
  try {
    return paths.map((d) => {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
      const len = p.getTotalLength();
      return Array.from({ length: 48 }, (_, i) => { const q = p.getPointAtLength((len * i) / 47); return [q.x, q.y] as Pt; });
    });
  } finally { svg.remove(); }
}

const MODE_HELP: Record<Mode, string> = {
  trace: "Trace over the outline. The next stroke is shown.",
  hint: "No outline. Miss a stroke and it's shown to you.",
  memory: "From memory. A stroke is only shown after three misses.",
};

export function Writing() {
  const [source, setSource] = useParam("source", ["hiragana", "katakana", "kanji"] as const, "hiragana");
  const [mode, setMode] = useParam("mode", ["trace", "hint", "memory"] as const, "trace");
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [misses, setMisses] = useState(0); // on the current stroke
  const [note, setNote] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);
  const [line, setLine] = useState<Pt[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const drawing = useRef<Pt[] | null>(null);
  const pad = useRef<SVGSVGElement>(null);
  const session = useSession();
  const timer = useTimer();

  const expected = useMemo(() => (q ? sample(q.paths) : []), [q]);
  const reset = () => { setDone(0); setMistakes(0); setMisses(0); setNote(null); setFlash(false); setLine([]); setResult(null); timer.reset(); };
  const load = useCallback(async () => {
    setQ(null); reset();
    try { setQ(await api<Question>(`/basics/writing/question?source=${source}`)); setError(null); } catch (e) { setError((e as Error).message); }
  }, [source]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const finish = async (m: number) => {
    if (!q) return;
    try {
      const r = await api<Result>("/basics/writing/answer", { body: { char: q.char, mistakes: m, ms: timer.ms() } });
      setResult(r); session.record(r.correct);
    } catch (e) { setError((e as Error).message); }
  };

  const toPt = (e: React.PointerEvent): Pt => {
    const r = pad.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 109, ((e.clientY - r.top) / r.height) * 109];
  };
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!q || result || done >= expected.length) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks */ }
    drawing.current = [toPt(e)];
    setLine(drawing.current);
    setFlash(false);
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawing.current) return;
    drawing.current = [...drawing.current, toPt(e)];
    setLine(drawing.current);
  };
  const up = () => {
    const pts = drawing.current;
    drawing.current = null;
    setLine([]);
    if (!pts || pts.length < 2 || !q) return;
    const verdict = judge(pts, expected[done]);
    if (verdict === "ok") {
      const next = done + 1;
      setDone(next); setMisses(0); setNote(null);
      if (next === expected.length) void finish(mistakes);
      return;
    }
    const later = matchesLater(pts, expected, done);
    setMistakes((m) => m + 1);
    const missed = misses + 1;
    setMisses(missed);
    setNote(verdict === "reversed" ? `Stroke ${done + 1} goes the other way.`
      : later != null ? `That's stroke ${later + 1}. Stroke ${done + 1} comes first.`
      : `Not stroke ${done + 1}. Try again.`);
    if (mode !== "memory" || missed >= 3) setFlash(true);
  };

  const showOutline = mode === "trace";
  const showNext = mode === "trace" || flash;
  const word = q?.word;
  const hideChar = mode !== "trace" && !result;

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-4 md:py-6">
      <div className="flex items-center gap-3 mb-3">
        <h1 className="text-lg font-semibold">Writing <span className="jp text-sm font-normal text-ink-faint">書く</span></h1>
        <span className="ml-auto text-xs text-ink-faint tabular-nums" title="Written without a mistake / written this session">{session.stats.n ? `${session.stats.correct}/${session.stats.n} clean` : ""}</span>
        <SaveDrill name="Writing" desc={`${source} · ${mode}`} label="Save" />
      </div>
      <div className="flex flex-wrap gap-2 mb-2">
        <Segmented value={source} onChange={setSource} options={[{ value: "hiragana", label: "Hiragana" }, { value: "katakana", label: "Katakana" }, { value: "kanji", label: "Your kanji" }]} />
        <Segmented value={mode} onChange={(m) => { setMode(m); reset(); }} options={[{ value: "trace", label: "Trace" }, { value: "hint", label: "With hints" }, { value: "memory", label: "From memory" }]} />
      </div>
      <p className="text-xs text-ink-faint mb-3">{MODE_HELP[mode]} Checks the order, direction and rough place of each stroke, not how neat it looks. Doesn't touch your reviews.</p>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-3">
          <div className="text-center min-h-14">
            {q.romaji ? (
              <p><span className="text-3xl font-semibold">{q.romaji}</span> <span className="text-sm text-ink-faint capitalize">{q.source}</span></p>
            ) : (
              <>
                <p className="text-lg">{q.parts?.meanings.slice(0, 3).join(", ")}</p>
                {word && (
                  <p className="text-sm text-ink-soft">
                    as in <span className="jp text-base text-ink" lang="ja">{hideChar ? word.text.replaceAll(q.char, "○") : word.text}</span>
                    <span className="jp text-reading ml-1">{word.reading}</span> — {word.gloss}
                  </p>
                )}
              </>
            )}
          </div>

          <div className="mx-auto w-full max-w-[360px] aspect-square rounded-lg border border-line bg-panel relative select-none">
            <svg ref={pad} viewBox="0 0 109 109" className="absolute inset-0 w-full h-full touch-none cursor-crosshair"
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="img" aria-label={`Writing pad for ${q.char}`}>
              <g stroke="var(--color-line)" strokeWidth={0.4} strokeDasharray="2 2">
                <line x1={54.5} y1={2} x2={54.5} y2={107} /><line x1={2} y1={54.5} x2={107} y2={54.5} />
              </g>
              <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                {showOutline && q.paths.map((d, i) => i >= done && <path key={i} d={d} stroke="var(--color-ink-faint)" strokeOpacity={0.35} strokeWidth={3.5} />)}
                {q.paths.slice(0, done).map((d, i) => <path key={i} d={d} stroke="var(--color-ink)" strokeWidth={4} />)}
                {showNext && done < q.paths.length && !result && (
                  <>
                    <path d={q.paths[done]} stroke="var(--color-accent)" strokeOpacity={0.55} strokeWidth={4} className={cx(flash && "animate-pulse")} />
                    <circle cx={expected[done]?.[0]?.[0]} cy={expected[done]?.[0]?.[1]} r={2.6} fill="var(--color-accent)" />
                  </>
                )}
                {line.length > 1 && <polyline points={line.map((p) => p.join(",")).join(" ")} stroke="var(--color-reading)" strokeWidth={4} />}
              </g>
            </svg>
          </div>

          <p className="text-center text-sm min-h-5" aria-live="polite">
            {result ? null : note ? <span className="text-accent">{note}</span>
              : <span className="text-ink-faint">Stroke {Math.min(done + 1, q.paths.length)} of {q.paths.length}</span>}
          </p>

          {result ? (
            <div className={cx("rounded-lg border px-4 py-3 text-sm space-y-3", result.correct ? "border-m-mature/50 bg-m-mature/5" : "border-m-learning/60 bg-m-learning/10")}>
              <p className="font-medium">
                <span className="jp text-2xl mr-2" lang="ja">{q.char}</span>
                {result.correct ? "Clean: every stroke right first time." : `Done, with ${mistakes} miss${mistakes === 1 ? "" : "es"}.`}
              </p>
              {q.parts && <PartsLine p={q.parts} />}
              <div className="flex items-center gap-4">
                <StrokeOrder paths={q.paths} size={110} />
                {!q.romaji && <Link to={`/kanji/${encodeURIComponent(q.char)}`} className="text-xs text-accent hover:underline">Open the kanji</Link>}
              </div>
              <p className="text-[11px] text-ink-faint">{q.credit}</p>
            </div>
          ) : (
            <div className="flex justify-center gap-2">
              <button type="button" onClick={() => { setFlash(true); }} className="h-9 px-3 rounded-md border border-line text-sm hover:bg-paper">Show next stroke</button>
              <button type="button" onClick={reset} className="h-9 px-3 rounded-md border border-line text-sm hover:bg-paper">Start over</button>
            </div>
          )}
          {result && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={reset} className="h-12 rounded-md border border-line font-medium hover:bg-paper">Write it again</button>
              <button type="button" onClick={() => void load()} className="h-12 rounded-md bg-accent text-white font-medium hover:brightness-110">Next</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
