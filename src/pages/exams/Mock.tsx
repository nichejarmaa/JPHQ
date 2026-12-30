// Timed mock exams for both exam sections. The attempt is kept on this device until it is finished,
// so a reload or a closed app loses nothing; the clock keeps running, as it would in the test room.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import type { Glossary } from "../../../shared/exams/annotate.ts";
import { deadline as deadlineOf, nextPart, type Attempt } from "../../../shared/exams/attempt.ts";
import { markPart, questionsOf, type ExamForm, type ExamId, type ExamPart, type ExamResult } from "../../../shared/exams/types.ts";
import { api, useApi } from "../../lib/api.ts";
import { Button, ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { clock, ScoreBar } from "../practice/shared.tsx";
import { ExamFrame, Fact, ReadingsToggle, ScreenView } from "./view.tsx";

export interface ExamKit {
  exam: ExamId; name: string; home: string; label: string; glossary?: Glossary;
  /** Readings only once a question is answered, and days of the week in tables read as such. */
  late?: boolean; days?: (cell: string) => Glossary | undefined;
  form: (mock: number, seed: number) => ExamForm; mocks: number[];
  /** What the result means, under the score. */
  verdict: (parts: ExamResult["parts"], form: ExamForm) => { head: string; body: string; ok: boolean };
}

const KEY = (exam: ExamId) => `jhq.examAttempt.${exam}`;
export function currentAttempt(exam: ExamId): Attempt | null {
  try { return JSON.parse(localStorage.getItem(KEY(exam)) ?? "null"); } catch { return null; }
}
const keep = (a: Attempt) => { try { localStorage.setItem(KEY(a.exam), JSON.stringify(a)); } catch { /* storage blocked: the attempt lives in memory only */ } };

export function MockPage({ kit }: { kit: ExamKit }) {
  const mock = Number(useParams().mock);
  const [a, setA] = useState<Attempt | null>(() => { const c = currentAttempt(kit.exam); return c?.mock === mock ? c : null; });
  if (!kit.mocks.includes(mock)) return <Navigate to={kit.home} replace />;
  const start = () => {
    const now = Date.now(), n: Attempt = { id: crypto.randomUUID(), exam: kit.exam, mock, seed: Math.floor(Math.random() * 2 ** 31), startedAt: now, part: 0, partAt: now, screen: 0, answers: {}, ms: {}, plays: {}, flags: [] };
    keep(n); setA(n);
  };
  if (a) return <Runner key={a.id} kit={kit} first={a} onQuit={() => setA(null)} />;
  const other = currentAttempt(kit.exam), f = kit.form(mock, 1);
  return (
    <ExamFrame title={`${kit.name}: mock ${mock}`}>
      <div className="rounded-lg border border-line bg-panel p-4 space-y-3">
        <ul className="text-sm divide-y divide-line">
          {f.parts.map((p) => <li key={p.key} className="flex justify-between py-1.5"><span>{p.label}{p.jp && <span lang="ja" className="jp text-ink-faint ml-2">{p.jp}</span>}</span><span className="text-ink-soft tabular-nums">{questionsOf(p).length} questions{p.minutes ? ` · ${p.minutes} min` : ""}</span></li>)}
        </ul>
        <p className="text-sm text-ink-soft">
          {f.parts[0].minutes ? "Each part has its own clock. " : `${f.minutes} minutes for everything. `}
          You can&apos;t go back to a part you have finished. The clock keeps running if you leave this page.
        </p>
        {other && other.mock !== mock && <p className="text-sm text-accent">You have mock {other.mock} open. Starting this one drops it.</p>}
        <div className="flex gap-2"><Button variant="primary" className="h-10 px-4" onClick={start}>Start</Button><Link to={kit.home}><Button className="h-10">Back</Button></Link></div>
        <Fact>{kit.label}</Fact>
      </div>
    </ExamFrame>
  );
}

function Runner({ kit, first, onQuit }: { kit: ExamKit; first: Attempt; onQuit: () => void }) {
  const nav = useNavigate();
  const [a, setA] = useState(first);
  const [now, setNow] = useState(Date.now());
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useMemo(() => kit.form(a.mock, a.seed), [kit, a.mock, a.seed]);
  const part = form.parts[a.part], screen = part.screens[Math.min(a.screen, part.screens.length - 1)];
  const since = useRef(Date.now()), top = useRef<HTMLDivElement>(null), done = useRef(false);
  const change = useCallback((f: (x: Attempt) => Attempt) => setA((x) => { const n = f(x); keep(n); return n; }), []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => { since.current = Date.now(); top.current?.scrollIntoView({ block: "start" }); }, [a.part, a.screen]);

  const finish = useCallback(async (x: Attempt) => {
    if (done.current) return;
    done.current = true; setError(null);
    const at = Date.now();
    const result: ExamResult = { id: x.id, exam: x.exam, mock: x.mock, seed: x.seed, at, ms: at - x.startedAt, parts: form.parts.map((p) => markPart(p, x.answers)), answers: x.answers };
    try {
      await api("/exams/results", { body: result });
      const answers = form.parts.flatMap(questionsOf).filter((q) => x.answers[q.id] !== undefined).map((q) => ({ drill: `${x.exam}_mock`, key: q.id, correct: x.answers[q.id] === q.answer, ms: Math.min(x.ms[q.id] ?? 0, 600_000), at }));
      if (answers.length) await api("/exams/log", { body: { answers } }).catch(() => {});
      localStorage.removeItem(KEY(x.exam));
      nav(`${kit.home}/result/${x.id}`, { replace: true });
    } catch (e) { done.current = false; setError((e as Error).message); }
  }, [form, kit.home, nav]);
  const endPart = useCallback(() => {
    setAsk(false);
    if (a.part + 1 >= form.parts.length) void finish(a);
    else change((x) => nextPart(x, form, a.part));
  }, [a, form, change, finish]);

  const deadline = deadlineOf(a, form);
  const left = deadline === null ? null : deadline - now;
  useEffect(() => { if (left !== null && left <= 0 && !error) { if (part.minutes) endPart(); else void finish(a); } }, [left !== null && left <= 0]); // eslint-disable-line react-hooks/exhaustive-deps

  if (a.partAt === null) return (
    <ExamFrame title={`${kit.name}: mock ${a.mock}`}>
      <div className="rounded-lg border border-line bg-panel p-4 space-y-3">
        <p><b>{form.parts[a.part - 1].label}</b> is finished. Next: <b>{part.label}</b>{part.jp && <span lang="ja" className="jp text-ink-faint ml-1">{part.jp}</span>}, {questionsOf(part).length} questions in {part.minutes} minutes.</p>
        <p className="text-sm text-ink-soft">Its clock starts when you press Start.</p>
        <Button variant="primary" className="h-10 px-4" onClick={() => change((x) => ({ ...x, partAt: Date.now() }))}>Start</Button>
      </div>
    </ExamFrame>
  );

  const open = part.screens.filter((s) => s.qs.some((q) => a.answers[q.id] === undefined)).length, last = a.screen >= part.screens.length - 1;
  const go = (i: number) => { stopAt(); change((x) => ({ ...x, screen: i })); };
  const stopAt = () => { const t = Date.now() - since.current; change((x) => ({ ...x, ms: { ...x.ms, ...Object.fromEntries(screen.qs.map((q) => [q.id, (x.ms[q.id] ?? 0) + t / screen.qs.length].map((v, i) => (i ? Math.round(v as number) : v)))) } })); since.current = Date.now(); };
  return (
    <ExamFrame title={<>{part.label} <span className="text-base font-normal text-ink-faint">mock {a.mock}</span></>}
      right={<span className={cx("text-lg font-semibold", left !== null && left < 60_000 && "text-accent")} role="timer">{clock(Math.max(0, left ?? 0))}</span>}>
      <div ref={top} className="scroll-mt-20" />
      <div className="flex flex-wrap gap-1 mb-3" aria-label="Questions">
        {part.screens.map((s, i) => {
          const did = s.qs.every((q) => a.answers[q.id] !== undefined), shut = part.forward && i !== a.screen;
          return <button key={s.id} type="button" disabled={shut} onClick={() => go(i)} aria-current={i === a.screen} aria-label={`Question ${i + 1}${did ? ", answered" : ""}`}
            className={cx("size-7 rounded text-xs tabular-nums border", i === a.screen ? "border-ink font-bold" : "border-line", did && "bg-line/70", shut && "opacity-50", a.flags.includes(s.id) && "ring-2 ring-m-learning")}>{i + 1}</button>;
        })}
      </div>
      <ErrorNote error={error} />
      {error && <Button className="mb-3" onClick={() => void finish(a)}>Try to save again</Button>}
      <div className="rounded-lg border border-line bg-panel p-4"><ScreenView key={screen.id} s={screen} g={kit.glossary} late={kit.late} days={kit.days} mode="exam" answers={a.answers} keys plays={a.plays[screen.id] ?? 0}
        onPlayed={() => change((x) => ({ ...x, plays: { ...x.plays, [screen.id]: (x.plays[screen.id] ?? 0) + 1 } }))}
        onChoose={(q, i) => change((x) => ({ ...x, answers: { ...x.answers, [q.id]: i } }))} /></div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!part.forward && <Button className="h-10" disabled={a.screen === 0} onClick={() => go(a.screen - 1)}>← Back</Button>}
        {!last && <Button variant="primary" className="h-10 px-4" onClick={() => go(a.screen + 1)}>Next →</Button>}
        {!part.forward && <Button className="h-10" aria-pressed={a.flags.includes(screen.id)} onClick={() => change((x) => ({ ...x, flags: x.flags.includes(screen.id) ? x.flags.filter((f) => f !== screen.id) : [...x.flags, screen.id] }))}>{a.flags.includes(screen.id) ? "Unmark" : "Mark for later"}</Button>}
        <Button variant={last ? "primary" : "default"} className="h-10 ml-auto" onClick={() => { stopAt(); setAsk(true); }}>{a.part + 1 < form.parts.length ? "Finish section" : "Finish exam"}</Button>
      </div>
      {ask && (
        <div role="alertdialog" aria-label="Finish?" className="mt-3 rounded-md border border-accent bg-panel p-3 space-y-2 text-sm">
          <p>{open ? `${open} question${open > 1 ? "s are" : " is"} not answered yet. ` : ""}You can&apos;t come back to this section.</p>
          <div className="flex gap-2"><Button variant="primary" onClick={endPart}>Finish it</Button><Button onClick={() => setAsk(false)}>Keep going</Button></div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        {kit.glossary && !kit.late && <ReadingsToggle />}
        <button type="button" className="text-xs text-ink-faint hover:text-ink underline" onClick={() => { if (confirm("Give up this mock? Your answers so far are dropped.")) { localStorage.removeItem(KEY(kit.exam)); onQuit(); } }}>Give up this mock</button>
      </div>
    </ExamFrame>
  );
}

// ---------- Results ----------

export function PartScore({ p, part }: { p: ExamResult["parts"][number]; part?: ExamPart }) {
  const passed = part?.need === undefined ? null : p.correct >= part.need;
  return (
    <div>
      <div className="flex justify-between text-sm"><span>{part?.label ?? p.key}{passed !== null && <b className={cx("ml-2 font-semibold", passed ? "text-m-mature" : "text-accent")}>{passed ? "Pass" : "Below the pass mark"}</b>}</span>
        <span className="tabular-nums text-ink-soft">{p.correct} of {p.total} · {Math.round((100 * p.correct) / Math.max(1, p.total))}%{part?.need !== undefined && ` (needs ${part.need})`}</span></div>
      <ScoreBar value={p.correct / Math.max(1, p.total)} className="mt-1" />
    </div>
  );
}

export function ResultPage({ kit }: { kit: ExamKit }) {
  const { id } = useParams();
  const { data, error } = useApi<ExamResult[]>(`/exams/results/${kit.exam}`);
  const [only, setOnly] = useState(true);
  const r = data?.find((x) => x.id === id);
  const form = useMemo(() => (r && kit.mocks.includes(r.mock) ? kit.form(r.mock, r.seed) : null), [r, kit]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  if (!r || !form) return <ExamFrame title="Result"><p>No such result. <Link to={kit.home} className="text-accent hover:underline">Back</Link></p></ExamFrame>;
  // A later version of the app may have changed the questions: then only the score still means something.
  const same = form.parts.every((p, i) => { const m = markPart(p, r.answers); return m.correct === r.parts[i]?.correct && m.total === r.parts[i]?.total; });
  const v = kit.verdict(r.parts, form);
  return (
    <ExamFrame title={`${kit.name}: mock ${r.mock}`} right={new Date(r.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}>
      <div className="rounded-lg border border-line bg-panel p-4 space-y-4">
        <div><p className={cx("text-2xl font-semibold", v.ok ? "text-m-mature" : "text-ink")}>{v.head}</p><p className="text-sm text-ink-soft mt-1">{v.body}</p></div>
        {r.parts.map((p, i) => <PartScore key={p.key} p={p} part={form.parts[i]} />)}
        <p className="text-xs text-ink-faint">Time used: {clock(r.ms)}. A mock never changes your daily reviews.</p>
        <div className="flex flex-wrap gap-2"><Link to={kit.home}><Button variant="primary">Back to {kit.name}</Button></Link></div>
      </div>
      {same ? (
        <>
          <div className="mt-6 mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Go over your answers</h2>
            <label className="text-sm text-ink-soft flex items-center gap-1.5"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only the ones I missed</label>
          </div>
          {form.parts.map((p) => {
            const list = p.screens.filter((s) => !only || s.qs.some((q) => r.answers[q.id] !== q.answer));
            return list.length > 0 && (
              <section key={p.key} className="mb-5"><h3 className="text-sm text-ink-soft mb-2">{p.label}</h3>
                <div className="space-y-3">{list.map((s) => <div key={s.id} className="rounded-lg border border-line bg-panel p-4"><ScreenView s={s} g={kit.glossary} days={kit.days} mode="review" answers={r.answers} /></div>)}</div>
              </section>
            );
          })}
        </>
      ) : <p className="mt-4 text-sm text-ink-soft">The questions have changed since this mock, so only its score is kept.</p>}
      <Fact>{kit.label}</Fact>
    </ExamFrame>
  );
}

/** The mocks on a section's home page, with how each went last time. */
export function MockList({ kit }: { kit: ExamKit }) {
  const { data } = useApi<ExamResult[]>(`/exams/results/${kit.exam}`);
  const open = currentAttempt(kit.exam);
  return (
    <ul className="divide-y divide-line -my-2">
      {kit.mocks.map((m) => {
        const all = (data ?? []).filter((r) => r.mock === m), last = all[0], v = last && kit.verdict(last.parts, kit.form(m, last.seed));
        return (
          <li key={m} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="font-medium">Mock {m}</span>
            {last ? <Link to={`${kit.home}/result/${last.id}`} className="text-sm text-ink-soft hover:text-accent">{v.head} · {new Date(last.at).toLocaleDateString()}{all.length > 1 && ` · taken ${all.length} times`}</Link> : <span className="text-sm text-ink-faint">Not taken yet</span>}
            <Link to={`${kit.home}/mock/${m}`} className="ml-auto"><Button variant={(open ? open.mock === m : m === kit.mocks.find((k) => !(data ?? []).some((r) => r.mock === k))) ? "primary" : "default"}>{open?.mock === m ? "Continue" : last ? "Take it again" : "Take it"}</Button></Link>
          </li>
        );
      })}
    </ul>
  );
}
