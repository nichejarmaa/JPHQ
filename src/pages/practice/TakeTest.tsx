// Test-taking screen: one question at a time, keys 1–4 to answer, ←/→ to move, optional timer.
import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, useApi } from "../../lib/api.ts";
import { Button, ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { Disclaimer, Sentence, clock, sectionInfo, type ClientQuestion, type TestView } from "./shared.tsx";

export function TakeTest() {
  const { id = "" } = useParams();
  const { data: t, error } = useApi<TestView>(`/jlpt/tests/${id}`);
  if (error) return <ErrorNote error={error} />;
  if (!t || String(t.id) !== id) return <Loading />;
  if (t.finishedAt) return <Navigate to={`/practice/test/${t.id}/results`} replace />;
  return <Runner test={t} />;
}

function Runner({ test }: { test: TestView }) {
  const nav = useNavigate();
  const [qs, setQs] = useState<ClientQuestion[]>(test.questions);
  const [i, setI] = useState(() => Math.max(0, test.questions.findIndex((q) => q.chosen == null)));
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [now, setNow] = useState(Date.now());
  const shownAt = useRef(Date.now());
  const q = qs[i];
  const answered = qs.filter((x) => x.chosen != null).length;
  const remaining = test.deadline ? test.deadline - now : null;

  useEffect(() => { shownAt.current = Date.now(); }, [i]);

  const finish = useCallback(async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      await api(`/jlpt/tests/${test.id}/finish`, { method: "POST" });
      nav(`/practice/test/${test.id}/results`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setFinishing(false);
    }
  }, [finishing, nav, test.id]);

  // Timer: finish automatically when time runs out.
  useEffect(() => {
    if (!test.deadline) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [test.deadline]);
  useEffect(() => { if (remaining != null && remaining <= 0) void finish(); }, [remaining, finish]);

  const choose = useCallback(async (choice: number) => {
    if (!q || finishing) return;
    const ms = Date.now() - shownAt.current;
    setQs((xs) => xs.map((x) => (x.id === q.id ? { ...x, chosen: choice } : x)));
    try {
      await api(`/jlpt/tests/${test.id}/answer`, { body: { questionId: q.id, choice, ms } });
      setError(null);
      if (i < qs.length - 1) setTimeout(() => setI((n) => (n === i ? n + 1 : n)), 220);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) void finish();
      else setError((e as Error).message);
    }
  }, [q, finishing, test.id, i, qs.length, finish]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest("input,select,textarea")) return;
      if (/^[1-4]$/.test(e.key)) { e.preventDefault(); void choose(Number(e.key) - 1); }
      else if (e.key === "ArrowRight") setI((n) => Math.min(qs.length - 1, n + 1));
      else if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choose, qs.length]);

  const confirmFinish = () => {
    const left = qs.length - answered;
    if (left && !window.confirm(`${left} question${left > 1 ? "s are" : " is"} unanswered and will count as wrong. Finish anyway?`)) return;
    void finish();
  };

  const info = sectionInfo(q.section);
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-4 md:py-6">
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="text-sm">
          <span className="font-semibold">N{test.level}</span>
          <span className="text-ink-faint"> · </span>
          <span className="tabular-nums">{i + 1} / {qs.length}</span>
          <span className="text-ink-faint text-[12px] ml-2">{answered} answered</span>
        </div>
        {remaining != null && (
          <span className={cx("tabular-nums text-sm font-medium rounded-md px-2 py-0.5 border", remaining < 60_000 ? "border-accent text-accent" : "border-line")}
            aria-live="off" title="Time left">
            {clock(remaining)}
          </span>
        )}
      </div>
      <div className="h-1 rounded-full bg-line overflow-hidden mb-4" aria-hidden>
        <div className="h-full bg-accent transition-[width]" style={{ width: `${(answered / qs.length) * 100}%` }} />
      </div>

      <div className="rounded-lg border border-line bg-panel p-4 md:p-6">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-soft">{info.label}</span>
          <span lang="ja" className="jp text-[12px] text-ink-faint">{info.jp}</span>
          {info.experimental && <span className="text-[10px] uppercase tracking-wide rounded px-1 py-0.5 bg-m-learning/20 text-ink-soft" title="A blank can sometimes admit more than one answer">experimental</span>}
        </div>
        <p className="text-[12px] text-ink-faint mb-4">{q.instruction}</p>
        <Sentence parts={q.parts} className="text-[20px] md:text-[22px] mb-6" />
        <ol key={q.id} className="grid gap-2 sm:grid-cols-2">
          {q.choices.map((c, n) => (
            <li key={n}>
              <button onClick={() => void choose(n)} aria-pressed={q.chosen === n}
                className={cx("w-full flex items-center gap-3 rounded-md border px-3 min-h-12 py-2 text-left transition-colors",
                  q.chosen === n ? "border-accent bg-accent-soft" : "border-line hover:bg-paper")}>
                <kbd>{n + 1}</kbd>
                <span lang="ja" className="jp text-[18px]">{c}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <ErrorNote error={error} />

      <div className="flex items-center justify-between gap-2 mt-4">
        <Button onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0}>← Prev</Button>
        <Button variant="primary" onClick={confirmFinish} disabled={finishing}>{finishing ? "Scoring…" : "Finish test"}</Button>
        <Button onClick={() => setI((n) => Math.min(qs.length - 1, n + 1))} disabled={i === qs.length - 1}>Next →</Button>
      </div>

      <nav className="flex flex-wrap gap-1 mt-4" aria-label="Questions">
        {qs.map((x, n) => (
          <button key={x.id} onClick={() => setI(n)} aria-current={n === i}
            className={cx("size-7 rounded text-[11px] tabular-nums border",
              n === i ? "border-ink" : "border-line", x.chosen != null ? "bg-ink-soft text-paper" : "bg-panel text-ink-soft")}>
            {n + 1}
          </button>
        ))}
      </nav>
      <p className="hidden md:block text-[11px] text-ink-faint mt-3">Keys: <kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>←</kbd> <kbd>→</kbd> move</p>
      <Disclaimer className="mt-4" />
    </div>
  );
}
