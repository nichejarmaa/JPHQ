// JFT-Basic: timed mocks with the real test's sections and rules, and practice by section.
import { useCallback, useMemo, useState } from "react";
import { Link, Route, Routes, useParams } from "react-router-dom";
import { JFT_DAYS, JFT_EXAM, JFT_GLOSSARY as G, JFT_ITEMS, JFT_LABEL, JFT_MOCKS, JFT_ORDER, JFT_SECTIONS, PRACTICE_FORM, dayCell, jftEstimate, jftMock, jftScreen, type JftSection } from "../../../shared/exams/jft.ts";
import { shuffled, type ExamResult } from "../../../shared/exams/types.ts";
import type { examProgress } from "../../../server/exams.ts";
import { useApi } from "../../lib/api.ts";
import { ErrorNote, Loading, Section } from "../../components/ui.tsx";
import { Drill } from "./Drill.tsx";
import { MockList, MockPage, ResultPage, type ExamKit } from "./Mock.tsx";
import { ExamFrame, Fact } from "./view.tsx";

const HOME = "/exams/jft";
type Progress = ReturnType<typeof examProgress>;
const days = (cell: string) => (dayCell(cell) ? JFT_DAYS : undefined);
const KIT: ExamKit = {
  exam: "jft", name: "JFT-Basic", home: HOME, label: JFT_LABEL, glossary: G, late: true, days, form: jftMock, mocks: JFT_MOCKS,
  verdict: (parts) => {
    const sum = (k: "correct" | "total") => parts.reduce((n, p) => n + p[k], 0), e = jftEstimate(sum("correct"), sum("total"));
    return { ok: e.passed, head: `About ${e.score} of 250${e.level ? ` (${e.level})` : ""}`,
      body: `${sum("correct")} of ${sum("total")} right. This score is only a rough estimate: the Japan Foundation adjusts real scores in a way it doesn't publish. The pass is ${JFT_EXAM.pass}, and no section has a minimum of its own.` };
  },
};

export function Jft() {
  return (
    <Routes>
      <Route index element={<Home />} />
      <Route path="practice/:sec" element={<Practice />} />
      <Route path="mock/:mock" element={<MockPage kit={KIT} />} />
      <Route path="result/:id" element={<ResultPage kit={KIT} />} />
      <Route path="*" element={<div className="p-6">Not found.</div>} />
    </Routes>
  );
}

// The practice set, plus the questions of every mock already finished.
const openItems = (results: ExamResult[], sec: JftSection) => JFT_ITEMS.filter((x) => x.sec === sec && (x.form === PRACTICE_FORM || results.some((r) => r.mock === x.form)));

function Home() {
  const { data: p } = useApi<Progress>("/exams/progress/jft");
  const { data: results } = useApi<ExamResult[]>("/exams/results/jft");
  return (
    <ExamFrame title="JFT-Basic">
      <div className="space-y-4">
        <Section title="Mock tests">
          <MockList kit={KIT} />
        </Section>
        <Section title="Practise a section">
          <div className="grid sm:grid-cols-2 gap-2">
            {JFT_ORDER.map((sec) => {
              const list = openItems(results ?? [], sec), n = list.reduce((k, x) => k + x.qs.length, 0);
              const done = list.flatMap((x) => (x.qs.length > 1 ? x.qs.map((_, i) => `${x.id}-${i + 1}`) : [x.id])).flatMap((id) => p?.[id] ?? []), all = done.reduce((k, d) => k + d.n, 0);
              return (
                <Link key={sec} to={`${HOME}/practice/${sec}`} className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2.5 hover:border-ink-faint">
                  <span className="min-w-0 flex-1"><span className="block font-medium">{JFT_SECTIONS[sec].label}</span><span className="block text-xs text-ink-soft">{JFT_SECTIONS[sec].sub} · {n} questions</span></span>
                  {all > 0 && <span className="text-xs text-ink-soft tabular-nums whitespace-nowrap">{Math.round((100 * done.reduce((k, d) => k + d.right, 0)) / all)}% right</span>}
                </Link>
              );
            })}
          </div>
          <div className="mt-3 space-y-1">
            <Fact>The questions of a mock join these once you have finished it, so practice never spoils one.</Fact>
            <Fact>More at this level: <Link to="/practice" className="underline">JLPT practice</Link> for N5 and N4, <Link to="/basics/particles" className="underline">particles</Link> and <Link to="/listen" className="underline">listening</Link>.</Fact>
          </div>
        </Section>
        <Section title="The real test">
          <ul className="text-sm space-y-1.5 list-disc pl-5">
            <li>The Japan Foundation Test for Basic Japanese checks whether you can get by in everyday life in Japan (level A2).</li>
            <li>It is taken on a computer: about 50 questions in {JFT_EXAM.minutes} minutes, in four sections of about 12. The questions are asked in English or in your own language.</li>
            <li>There is one clock for the whole test. Inside a section you can go back and forth, but not to a section you have finished. In Listening you can&apos;t go back or ahead.</li>
            <li>Each recording can be played twice.</li>
            <li>Scores run from {JFT_EXAM.min} to {JFT_EXAM.max}. From 145 the result says A1, from 175 A2.1, and from {JFT_EXAM.pass} A2.2, which is the pass. No section has a minimum.</li>
            <li>With a score below {JFT_EXAM.pass} you can take it again after at least 45 days.</li>
          </ul>
          <p className="mt-3 text-sm">See how it looks on screen: <a href={JFT_EXAM.sample} target="_blank" rel="noreferrer" className="text-accent hover:underline">official sample questions</a>.</p>
          <p className="mt-2 text-xs text-ink-faint">Checked on {JFT_EXAM.checked}. Rules change, so look at the official pages before you book: {JFT_EXAM.sources.map((s, i) => <span key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noreferrer" className="underline">{s.label}</a></span>)}.</p>
        </Section>
        <Fact>{JFT_LABEL} Recordings use synthetic voices. Nothing here changes your daily reviews.</Fact>
      </div>
    </ExamFrame>
  );
}

function Practice() {
  const sec = useParams().sec as JftSection;
  const { data: p, error } = useApi<Progress>("/exams/progress/jft");
  const { data: results } = useApi<ExamResult[]>("/exams/results/jft");
  if (!(sec in JFT_SECTIONS)) return <div className="p-6">Not found.</div>;
  if (error) return <ErrorNote error={error} />;
  if (!p || !results) return <Loading />;
  return <ExamFrame title={JFT_SECTIONS[sec].label} right={<Link to={HOME} className="hover:text-accent">JFT-Basic</Link>}><Round key={sec} sec={sec} items={openItems(results, sec)} p={p} /></ExamFrame>;
}

const ROUND = 6;
function Round({ sec, items, p }: { sec: JftSection; items: typeof JFT_ITEMS; p: Progress }) {
  // Not seen or last answered wrong first; later rounds go on through the rest.
  const queue = useMemo(() => {
    const seen = (id: string) => p[id] ?? p[`${id}-1`], rank = (id: string) => { const x = seen(id); return !x ? 1 : x.last ? 2 + x.at / 1e14 : 0; };
    return shuffled(items, Math.random).sort((a, b) => rank(a.id) - rank(b.id));
  }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [from, setFrom] = useState(0);
  const total = Math.min(ROUND, queue.length);
  const next = useCallback((i: number) => {
    if (i >= total) { setFrom((f) => (f + total) % queue.length); return null; }
    return jftScreen(queue[(from + i) % queue.length], Math.random);
  }, [from, queue, total]);
  return <Drill drill={`jft_${sec}`} glossary={G} late days={days} next={next} home={HOME} total={total} />;
}
