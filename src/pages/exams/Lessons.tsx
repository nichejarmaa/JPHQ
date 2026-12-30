// The car exam's beginner lessons: a map of the car, thirteen short lessons in study order, and a few
// questions on each. They assume no knowledge of cars (content/exams/auto-lessons.json).
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { AUTO_GLOSSARY as G, AUTO_LABEL, LESSONS, STATEMENTS, WORDS, lessonNo, quizKey, quizScreens, statementScreen, type AutoWord, type Lesson } from "../../../shared/exams/auto.ts";
import { shuffled, type ExamQ, type ExamResult, type Screen } from "../../../shared/exams/types.ts";
import type { examProgress } from "../../../server/exams.ts";
import { api, useApi } from "../../lib/api.ts";
import { Button, ErrorNote, Loading, Section, cx } from "../../components/ui.tsx";
import { PlayButton } from "../../components/Pitch.tsx";
import { VoiceNote } from "../../components/VoiceNote.tsx";
import { Drill } from "./Drill.tsx";
import { FigureView } from "./figures.tsx";
import { LessonFigure, type LessonFigureName } from "./lessonFigures.tsx";
import { PhotoNote, PhotoView, photoOf } from "./photos.tsx";
import { ExamFrame, Fact, Ja, ReadingsToggle } from "./view.tsx";

type Progress = ReturnType<typeof examProgress>;
const BASE = "/exams/auto/lessons";
/** Readings only: in a lesson the text itself says what a term means. */
export const WORD_G = { terms: {}, readings: G.readings, free: G.free };

/** A lesson counts as learned once each of its own questions was right the last time. */
export const learned = (l: Lesson, p: Progress | null | undefined) => l.quiz.every((_, i) => p?.[quizKey(l.id, i)]?.last);
export const nextLesson = (p: Progress | null | undefined) => LESSONS.find((l) => !learned(l, p));

function Text({ children, className }: { children: string; className?: string }) {
  return <p className={className}>{children.split(/\[\[(.+?)\]\]/).map((x, i) => (i % 2 ? <Ja key={i} text={x} g={WORD_G} className="font-medium" /> : x))}</p>;
}

export function LessonList() {
  const { data: p, error } = useApi<Progress>("/exams/progress/auto");
  const next = nextLesson(p);
  return (
    <ExamFrame title="Car lessons" right={<Link to="/exams/auto" className="hover:text-accent">Car mechanic exam</Link>}>
      <ErrorNote error={error} />
      <p className="mb-3">Never worked on a car? Start here. Take the lessons in this order, because each one only uses what came before it. One takes about ten minutes.</p>
      <div className="rounded-lg border border-line bg-panel p-3 mb-4"><LessonFigure name="map" /><p className="mt-1 text-xs text-ink-faint text-center">Where lessons 1 to 9 are in the car. This one has rear-wheel drive.</p></div>
      <ol className="rounded-lg border border-line bg-panel divide-y divide-line">
        {LESSONS.map((l, i) => {
          const done = learned(l, p);
          return (
            <li key={l.id}><Link to={`${BASE}/${l.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-paper">
              <span className={cx("size-6 shrink-0 rounded-full border text-xs flex items-center justify-center tabular-nums", done ? "border-m-mature bg-m-mature text-white" : "border-line text-ink-soft")} aria-label={done ? `${i + 1}, learned` : `${i + 1}`}>{done ? "✓" : i + 1}</span>
              <span className="min-w-0 flex-1 font-medium">{l.title}{p && l === next && <span className="ml-2 text-xs font-normal text-accent">next up</span>}</span>
              <span className="text-xs text-ink-soft whitespace-nowrap">{l.words.length} words</span>
            </Link></li>
          );
        })}
      </ol>
      <div className="mt-3"><Fact>{AUTO_LABEL}</Fact></div>
    </ExamFrame>
  );
}

// Lesson titles can be longer than a phone is wide.
const STEP_BUTTON = "h-auto min-h-8 max-w-full py-1.5 !whitespace-normal text-left";
const Card = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx("rounded-lg border border-line bg-panel p-4", className)}>{children}</div>;

export function LessonPage() {
  const { id = "" } = useParams();
  const l = LESSONS.find((x) => x.id === id), n = lessonNo(id);
  if (!l) return <div className="p-6">Not found.</div>;
  const before = LESSONS[n - 2], after = LESSONS[n];
  return (
    <ExamFrame key={id} title={l.title} right={<Link to={BASE} className="hover:text-accent">Lesson {n} of {LESSONS.length}</Link>}>
      <div className="space-y-4">
        <div className="space-y-2 leading-relaxed">{l.idea.map((t) => <Text key={t}>{t}</Text>)}</div>
        <Card><LessonFigure name={l.fig as LessonFigureName} /></Card>
        {l.steps && (
          <Card>
            <h2 className="font-semibold mb-2">{l.steps.title}</h2>
            {l.id === "engine" && <div className="mb-3"><LessonFigure name="strokes" /></div>}
            <ol className="space-y-1.5 list-decimal pl-5">{l.steps.list.map((t) => <li key={t}><Text>{t}</Text></li>)}</ol>
          </Card>
        )}
        <section>
          <h2 className="font-semibold mb-2">The parts</h2>
          <ol className="rounded-lg border border-line bg-panel divide-y divide-line">
            {l.parts.map((x, i) => { const photo = photoOf(l.id, i + 1); return (
              <li key={x.jp} className="flex gap-3 px-4 py-3">
                <span className="size-6 shrink-0 rounded-full bg-ink text-paper text-xs font-bold flex items-center justify-center mt-1">{i + 1}</span>
                <div className="min-w-0 flex-1 sm:flex sm:gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3><Ja text={x.jp} g={WORD_G} className="text-lg font-medium" /> <span className="text-ink-soft">{x.en}</span></h3>
                    <Text>{x.does}</Text>
                    <div className="text-sm text-ink-soft flex gap-1.5"><b className="font-medium text-accent shrink-0">Goes wrong:</b><Text>{x.fails}</Text></div>
                  </div>
                  {photo && <PhotoView p={photo} className="pt-2 sm:pt-1 max-w-72 sm:w-56 sm:shrink-0" />}
                </div>
              </li>
            ); })}
          </ol>
        </section>
        {l.more && (
          <Card className="space-y-2">
            <h2 className="font-semibold">{l.more.title}</h2>
            {l.more.text.map((t) => <Text key={t}>{t}</Text>)}
            {l.more.fig && <div className="pt-1"><FigureView fig={l.more.fig} /><p className="mt-1 text-sm text-ink-soft">{l.more.figText}</p></div>}
          </Card>
        )}
        <LessonWords l={l} />
        <Section title="Check yourself">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink-soft flex-1 min-w-56">Ten questions or fewer on just this lesson: how it works, its words, and some in the exam&apos;s own style.</p>
            <Link to={`${BASE}/${l.id}/quiz`}><Button variant="primary" className="h-10 px-4">Start the questions</Button></Link>
          </div>
        </Section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {before ? <Link to={`${BASE}/${before.id}`} className="max-w-full"><Button className={STEP_BUTTON}>← {before.title}</Button></Link> : <span />}
          {after && <Link to={`${BASE}/${after.id}`} className="max-w-full"><Button className={STEP_BUTTON}>{after.title} →</Button></Link>}
        </div>
        <div className="space-y-1"><PhotoNote lesson={l.id} /><VoiceNote /><Fact>{AUTO_LABEL}</Fact></div>
      </div>
    </ExamFrame>
  );
}

function LessonWords({ l }: { l: Lesson }) {
  const { data: added, setData } = useApi<string[]>("/exams/words");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = l.words.map((id) => WORDS.find((w) => w.id === id)!), missing = list.filter((w) => !added?.includes(w.id));
  const add = async () => {
    setBusy(true);
    try {
      const r = await api<{ added: number; words: string[] }>("/exams/words", { body: { ids: missing.map((w) => w.id) } });
      setData(r.words); setNote(`Added ${r.added} word${r.added === 1 ? "" : "s"} to your reviews.`);
    } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  };
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center gap-3"><h2 className="font-semibold">Words of this lesson</h2><span className="ml-auto"><ReadingsToggle /></span></div>
      <ul className="rounded-lg border border-line bg-panel grid sm:grid-cols-2 gap-x-4 px-3 py-1">
        {list.map((w) => <li key={w.id} className="flex items-center gap-2 py-1.5 min-w-0"><PlayButton text={w.reading} /><span className="min-w-0"><Ja text={w.jp} g={WORD_G} className="text-lg" /> <span className="text-sm text-ink-soft">{w.en}</span></span></li>)}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Link to={`/exams/auto/words/drill/lesson-${l.id}`}><Button>Drill these words</Button></Link>
        {added && (missing.length > 0 ? <Button disabled={busy} onClick={() => void add()}>Add {missing.length === list.length ? "them" : `the other ${missing.length}`} to my reviews</Button> : <span className="text-sm text-m-mature">All in your reviews</span>)}
        {note && <span className="text-sm" role="status">{note}</span>}
      </div>
    </section>
  );
}

// ---------- Questions on one lesson ----------

export function wordScreen(w: AutoWord, toJp: boolean, pool: AutoWord[] = WORDS): Screen {
  const near = shuffled(pool.filter((x) => x.id !== w.id && x.en !== w.en && (pool !== WORDS || x.cat === w.cat)), Math.random).slice(0, 3), all = shuffled([w, ...near], Math.random);
  return { id: w.id, qs: [{ id: w.id, ...(toJp ? { ask: w.en } : { jp: w.jp }), choices: all.map((x) => (toJp ? x.jp : x.en)), answer: all.indexOf(w), why: `${w.jp}${w.reading !== w.jp ? `（${w.reading}）` : ""}: ${w.en}. ${w.ex} ${w.exEn}` }] };
}

const logAs = (q: ExamQ) => (q.id.startsWith("les-") ? "auto_lesson" : /^w\d/.test(q.id) ? "auto_word" : "auto_tf");
export function LessonQuiz() {
  const { id = "" } = useParams();
  const l = LESSONS.find((x) => x.id === id);
  const { data: results, error } = useApi<ExamResult[]>("/exams/results/auto");
  if (!l) return <div className="p-6">Not found.</div>;
  if (error) return <ErrorNote error={error} />;
  if (!results) return <Loading />;
  return <ExamFrame title={l.title} right={<Link to={`${BASE}/${l.id}`} className="hover:text-accent">Back to the lesson</Link>}><QuizRound key={l.id} l={l} results={results} /></ExamFrame>;
}
function QuizRound({ l, results }: { l: Lesson; results: ExamResult[] }) {
  const [round, setRound] = useState(0);
  // How it works first, then three of its words, then statements as the exam puts them (never one kept for a mock not yet taken).
  const screens = useMemo(() => [
    ...shuffled(quizScreens(l, Math.random), Math.random),
    ...shuffled(l.words.map((id) => WORDS.find((w) => w.id === id)!), Math.random).slice(0, 3).map((w) => wordScreen(w, false, l.words.length > 3 ? l.words.map((id) => WORDS.find((x) => x.id === id)!) : WORDS)),
    ...shuffled(STATEMENTS.filter((s) => s.lesson === l.id && (s.mock === 0 || results.some((r) => r.mock === s.mock))), Math.random).slice(0, 3).map(statementScreen),
  ].map((s) => ({ ...s, qs: s.qs.map((q) => ({ ...q, learn: undefined })) })), [l, results, round]);
  const next = useCallback((i: number) => { if (i >= screens.length) { setRound((r) => r + 1); return null; } return screens[i]; }, [screens]);
  const n = lessonNo(l.id), after = LESSONS[n];
  // Statements carry the English beside their terms, as the exam prints it; the word questions must not.
  return <Drill drill={logAs} glossary={G} plain={(q) => (/^w\d/.test(q.id) ? WORD_G : undefined)} next={next} home={`${BASE}/${l.id}`} total={screens.length}
    after={<><p className="text-sm text-ink-soft">The lesson is ticked off when its own {l.quiz.length} questions were right the last time you answered them.</p>{after && <p><Link to={`${BASE}/${after.id}`} className="text-accent hover:underline">Next lesson: {after.title}</Link></p>}</>} />;
}
