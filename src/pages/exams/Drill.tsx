// One question after another with the answer explained at once: true/false topics, pictures and the
// JFT-Basic practice sections. Answers are logged as drills; reviews never change.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Glossary } from "../../../shared/exams/annotate.ts";
import type { ExamQ, Screen } from "../../../shared/exams/types.ts";
import { api } from "../../lib/api.ts";
import { Button } from "../../components/ui.tsx";
import { ReadingsToggle, ScreenView, ShowReadings } from "./view.tsx";

export const logAnswer = (drill: string, key: string, correct: boolean, ms: number) =>
  void api("/exams/log", { body: { answers: [{ drill, key, correct, ms: Math.min(Math.round(ms), 600_000) }] } }).catch(() => {});

/** next: the following question, or null when the round is over. */
/** plain: another word list for some questions, where the usual one would give the answer away.
 *  drill: what the answers are logged as, for all questions or by question. after: shown when the round is over. */
export function Drill({ drill, glossary, late, days, next, home, total, after, plain }: { plain?: (q: ExamQ) => Glossary | undefined; drill: string | ((q: ExamQ) => string); after?: ReactNode; glossary?: Glossary; late?: boolean; days?: (cell: string) => Glossary | undefined; next: (done: number) => Screen | null; home: string; total?: number }) {
  const [state, setState] = useState(() => ({ n: 0, screen: next(0) }));
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [score, setScore] = useState({ n: 0, right: 0 });
  const since = useRef(Date.now());
  const s = state.screen, open = s?.qs.filter((q) => answers[q.id] === undefined) ?? [];
  const choose = useCallback((q: ExamQ, i: number) => {
    if (answers[q.id] !== undefined) return;
    const ok = i === q.answer;
    setAnswers((x) => ({ ...x, [q.id]: i })); setScore((x) => ({ n: x.n + 1, right: x.right + (ok ? 1 : 0) }));
    logAnswer(typeof drill === "string" ? drill : drill(q), q.id, ok, Date.now() - since.current);
    since.current = Date.now();
  }, [answers, drill]);
  const advance = useCallback(() => { since.current = Date.now(); setAnswers({}); setState((x) => ({ n: x.n + 1, screen: next(x.n + 1) })); }, [next]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!s || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
      if (!open.length && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); advance(); }
      else if (open.length === 1 && /^[1-4]$/.test(e.key) && Number(e.key) <= open[0].choices.length) { e.preventDefault(); choose(open[0], Number(e.key) - 1); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [s, open, advance, choose]);
  if (!s) return (
    <div className="rounded-lg border border-line bg-panel p-6 text-center space-y-3">
      <p className="text-lg font-medium">Round done: {score.right} of {score.n} right</p>
      {after}
      <div className="flex justify-center gap-2"><Link to={home}><Button>Back</Button></Link><Button variant="primary" onClick={() => { setScore({ n: 0, right: 0 }); setAnswers({}); setState({ n: 0, screen: next(0) }); }}>Another round</Button></div>
    </div>
  );
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-sm text-ink-soft tabular-nums"><span>{total ? `${state.n + 1} of ${total}` : `Question ${state.n + 1}`}</span><span>{score.n > 0 && `${score.right} of ${score.n} right`}</span></div>
      <div className="rounded-lg border border-line bg-panel p-4"><ScreenView key={state.n} s={s} g={plain?.(s.qs[0]) ?? glossary} late={late} days={days} mode="practice" answers={answers} onChoose={choose} keys /></div>
      <div className="mt-3 flex items-center gap-4">
        {late ? <ShowReadings /> : glossary && <ReadingsToggle />}
        <Button variant="primary" className="ml-auto h-10 px-5" disabled={open.length > 0} onClick={advance}>Next</Button>
      </div>
    </div>
  );
}
