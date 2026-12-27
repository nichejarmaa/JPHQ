// Test-taking screen: one question at a time, keys 1–4 to answer, ←/→ to move, optional timer.
import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, useApi } from "../../lib/api.ts";
import { Button, ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { AnswerSheet, type OfficialView } from "./AnswerSheet.tsx";
import { Disclaimer, ListenPlayer, RepeatsNote, PassageView, Sentence, clock, sectionInfo, type ClientQuestion, type TestView } from "./shared.tsx";

export function TakeTest() {
  const { id = "" } = useParams();
  const { data: t, error, reload } = useApi<TestView>(`/jlpt/tests/${id}`);
  if (error) return <ErrorNote error={error} />;
  if (!t || String(t.id) !== id) return <Loading />;
  if (t.finishedAt) return <Navigate to={`/practice/test/${t.id}/results`} replace />;
  if (t.mock) return <MockRunner test={t} reload={reload} />;
  return <Runner key={t.id} test={t} questions={t.questions} />;
}

// Mock exam: one section at a time with its own time limit, a break before each, no going back.
function MockRunner({ test, reload }: { test: TestView; reload: () => void }) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m = test.mock!;
  const running = m.sections.find((s) => s.state === "running");
  const next = m.sections.find((s) => s.state === "waiting");
  const step = useCallback(async (action: "start" | "end") => {
    setBusy(true);
    try {
      const r = await api<TestView>(`/jlpt/tests/${test.id}/section`, { body: { action } });
      if (r.finishedAt) nav(`/practice/test/${test.id}/results`, { replace: true });
      else reload();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }, [test.id, nav, reload]);

  const official = (test as TestView & { official?: OfficialView }).official;
  if (running && official) {
    const ids = new Set(running.ids);
    return <AnswerSheet key={running.key} test={test} paperKey={running.key} deadline={running.deadline} questions={test.questions.filter((q) => ids.has(q.id))} onEnd={() => step("end")} />;
  }
  if (running) {
    const ids = new Set(running.ids);
    return <Runner key={running.key} test={test} questions={test.questions.filter((q) => ids.has(q.id))} section={running}
      onEnd={() => step("end")} />;
  }
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-6 space-y-4">
      <h1 className="text-xl font-semibold">N{test.level} {official ? "official workbook test" : "mock exam"}</h1>
      {official && <p lang="ja" className="jp text-sm text-ink-soft -mt-2">{official.jp}</p>}
      {!official && <RepeatsNote r={test.repeats} />}
      <ol className="rounded-lg border border-line bg-panel divide-y divide-line">
        {m.sections.map((s) => (
          <li key={s.key} className="flex items-center gap-3 px-4 py-3">
            <span className={cx("text-sm w-5", s.state === "done" ? "text-m-mature" : "text-ink-faint")}>{s.state === "done" ? "✓" : "·"}</span>
            <span className="min-w-0 flex-1">
              <span lang="ja" className="jp block">{s.jp}</span>
              <span className="text-xs text-ink-soft">{s.label} · {s.ids.length} questions</span>
            </span>
            <span className="text-sm tabular-nums text-ink-soft">{s.minutes} min</span>
          </li>
        ))}
      </ol>
      {next ? (
        <>
          <p className="text-sm text-ink-soft">
            Next: <b className="text-ink">{next.label}</b>, {next.minutes} minutes. The timer starts when you press Start.
            Once a section ends you can't go back to it{next.key === "listening" && !official ? ", and each listening item plays once" : ""}, as in the real test.
            {official && (official.papers.find((p) => p.key === next.key)?.listening ? " Have the audio ready: play each 問題 once." : " Have the question booklet open.")}
          </p>
          <Button variant="primary" className="h-11 px-6" disabled={busy} onClick={() => void step("start")}>Start {next.label.toLowerCase()}</Button>
        </>
      ) : <Button variant="primary" disabled={busy} onClick={() => void step("end")}>See results</Button>}
      <ErrorNote error={error} />
      {official
        ? <p className="text-[12px] text-ink-soft">Real JLPT questions from the official practice workbook (Japan Foundation / JEES). The booklets and audio open from jlpt.jp; Japanese HQ keeps only the answer key, to score your sheet.</p>
        : <Disclaimer className="mt-2" mock />}
    </div>
  );
}

interface SectionRun { key: string; jp: string; label: string; deadline: number | null }

function Runner({ test, questions, section, onEnd }: { test: TestView; questions: ClientQuestion[]; section?: SectionRun; onEnd?: () => Promise<void> }) {
  const nav = useNavigate();
  const [qs, setQs] = useState<ClientQuestion[]>(questions);
  const [i, setI] = useState(() => Math.max(0, questions.findIndex((q) => q.chosen == null)));
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [played, setPlayed] = useState<Set<string>>(new Set());
  const shownAt = useRef(Date.now());
  const q = qs[i];
  const answered = qs.filter((x) => x.chosen != null).length;
  const deadline = section ? section.deadline : test.deadline;
  const remaining = deadline ? deadline - now : null;

  useEffect(() => { shownAt.current = Date.now(); }, [i]);

  const finish = useCallback(async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      if (onEnd) { await onEnd(); return; }
      await api(`/jlpt/tests/${test.id}/finish`, { method: "POST" });
      nav(`/practice/test/${test.id}/results`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setFinishing(false);
    }
  }, [finishing, nav, test.id, onEnd]);

  // Timer: finish automatically when time runs out.
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [deadline]);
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
    const what = section ? "End this section? You can't come back to it." : "Finish anyway?";
    if ((left || section) && !window.confirm(`${left ? `${left} question${left > 1 ? "s are" : " is"} unanswered and will count as wrong. ` : ""}${what}`)) return;
    void finish();
  };

  const info = sectionInfo(q.section);
  const wide = !!q.passage;
  const hideChoices = !!q.listen?.spokenChoices;
  return (
    <div className={cx("mx-auto w-full px-4 py-4 md:py-6", wide ? "max-w-6xl" : "max-w-2xl")}>
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="text-sm">
          <span className="font-semibold">N{test.level}</span>
          {section && <><span className="text-ink-faint"> · </span><span lang="ja" className="jp">{section.jp}</span></>}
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

      <div className={cx("rounded-lg border border-line bg-panel p-4 md:p-6", wide && "lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-6")}>
        {q.passage && <PassageView p={q.passage} className="mb-4 lg:mb-0 lg:max-h-[70vh] lg:overflow-y-auto" />}
        <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-soft">{info.label}</span>
          <span lang="ja" className="jp text-[12px] text-ink-faint">{info.jp}</span>
          {info.experimental && <span className="text-[10px] uppercase tracking-wide rounded px-1 py-0.5 bg-m-learning/20 text-ink-soft" title="A blank can sometimes admit more than one answer">experimental</span>}
          {q.typeJp && <span lang="ja" className="jp text-[12px] rounded bg-paper border border-line px-1.5">{q.typeJp}</span>}
          {q.typeJp && <span className="text-[10px] uppercase tracking-wide rounded px-1 py-0.5 bg-m-learning/20 text-ink-soft" title="Written for Japanese HQ in the JLPT format with AI; not from an official JLPT test">original · AI-drafted</span>}
        </div>
        <p className="text-[12px] text-ink-faint mb-4">{q.instruction}</p>
        {q.listen?.scene && <p lang="ja" className="jp rounded-md border border-dashed border-line px-3 py-2 mb-3 text-[15px]" title="Shown in place of the test's illustration">{q.listen.scene}</p>}
        {q.listen && (
          <ListenPlayer l={q.listen} question={q.parts.map((p) => p.text).join("")} choices={q.choices} once={!!test.mock} level={test.level}
            played={played.has(q.listen.itemId + (q.listen.spokenChoices ? q.id : ""))}
            onPlayed={() => setPlayed((s) => new Set(s).add(q.listen!.itemId + (q.listen!.spokenChoices ? q.id : "")))} />
        )}
        {q.listen?.spokenChoices
          ? <p className="text-[13px] text-ink-soft my-4">Listen to the question and the choices, then pick the number.</p>
          : <Sentence parts={q.parts} className={cx(q.passage || q.listen ? "text-[17px] my-4" : "text-[20px] md:text-[22px] mb-6")} />}
        <ol key={q.id} className={cx("grid gap-2", hideChoices ? "grid-cols-4" : q.passage || q.listen ? "" : "sm:grid-cols-2")}>
          {q.choices.map((c, n) => (
            <li key={n}>
              <button onClick={() => void choose(n)} aria-pressed={q.chosen === n}
                className={cx("w-full flex items-center gap-3 rounded-md border px-3 min-h-12 py-2 text-left transition-colors",
                  q.chosen === n ? "border-accent bg-accent-soft" : "border-line hover:bg-paper")}>
                <kbd>{n + 1}</kbd>
                {!hideChoices && <span lang="ja" className={cx("jp", q.passage || q.listen ? "text-[16px]" : "text-[18px]")}>{c}</span>}
              </button>
            </li>
          ))}
        </ol>
        </div>
      </div>

      <ErrorNote error={error} />

      <div className="flex items-center justify-between gap-2 mt-4">
        <Button onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0}>← Prev</Button>
        <Button variant="primary" onClick={confirmFinish} disabled={finishing}>{finishing ? "Scoring…" : section ? "End section" : "Finish test"}</Button>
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
      <Disclaimer className="mt-4" mock={!!test.mock} />
    </div>
  );
}
