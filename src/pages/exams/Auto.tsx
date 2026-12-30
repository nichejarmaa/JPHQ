// The SSW1 automotive exam: word deck, true/false drills, picture practice and timed mocks.
import { useCallback, useMemo, useState } from "react";
import { Link, Route, Routes, useParams } from "react-router-dom";
import {
  AUTO_EXAM, AUTO_GLOSSARY as G, AUTO_LABEL, AUTO_MOCKS, LESSONS, PICTURE_KINDS, STATEMENTS, TASKS, TOPICS, WORDS, WORD_GROUPS, autoMock, pictureQuestion, statementScreen, taskScreens,
  type AutoWord, type PictureKind, type Topic, type WordGroup,
} from "../../../shared/exams/auto.ts";
import { shuffled, type ExamResult, type Screen } from "../../../shared/exams/types.ts";
import type { examProgress } from "../../../server/exams.ts";
import { api, useApi } from "../../lib/api.ts";
import { Button, ErrorNote, Loading, Section, cx } from "../../components/ui.tsx";
import { PlayButton } from "../../components/Pitch.tsx";
import { VoiceNote } from "../../components/VoiceNote.tsx";
import { Drill } from "./Drill.tsx";
import { LessonList, LessonPage, LessonQuiz, WORD_G, learned, nextLesson, wordScreen } from "./Lessons.tsx";
import { MockList, MockPage, ResultPage, type ExamKit } from "./Mock.tsx";
import { ExamFrame, Fact, Ja, ReadingsToggle } from "./view.tsx";

const HOME = "/exams/auto";
type Progress = ReturnType<typeof examProgress>;
const KIT: ExamKit = {
  exam: "auto", name: "Car mechanic exam", home: HOME, label: AUTO_LABEL, glossary: G, form: autoMock, mocks: AUTO_MOCKS,
  verdict: (parts, form) => {
    const ok = parts.every((p, i) => p.correct >= (form.parts[i]?.need ?? 0));
    const missed = parts.filter((p, i) => p.correct < (form.parts[i]?.need ?? 0)).map((p) => form.parts.find((x) => x.key === p.key)?.label.toLowerCase());
    return { ok, head: ok ? "Pass" : "Not a pass yet", body: ok ? "Both parts are over their pass marks." : `You need to pass both parts. Below the mark: ${missed.join(" and ")}.` };
  },
};

export function Auto() {
  return (
    <Routes>
      <Route index element={<Home />} />
      <Route path="lessons" element={<LessonList />} />
      <Route path="lessons/:id" element={<LessonPage />} />
      <Route path="lessons/:id/quiz" element={<LessonQuiz />} />
      <Route path="words" element={<Words />} />
      <Route path="words/drill/:group" element={<WordDrill />} />
      <Route path="drill/:topic" element={<Statements />} />
      <Route path="pictures/:kind" element={<Pictures />} />
      <Route path="tasks" element={<TaskDrill />} />
      <Route path="mock/:mock" element={<MockPage kit={KIT} />} />
      <Route path="result/:id" element={<ResultPage kit={KIT} />} />
      <Route path="*" element={<div className="p-6">Not found.</div>} />
    </Routes>
  );
}

const pct = (list: { n: number; right: number }[]) => { const n = list.reduce((s, x) => s + x.n, 0); return n ? `${Math.round((100 * list.reduce((s, x) => s + x.right, 0)) / n)}% right` : null; };

// Statements kept for a mock join the drills once you have finished that mock, so practice never spoils one.
const openStatements = (results: ExamResult[]) => STATEMENTS.filter((s) => s.mock === 0 || results.some((r) => r.mock === s.mock));

function Tile({ to, title, sub, right }: { to: string; title: string; sub: string; right?: string | null }) {
  return (
    <Link to={to} className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2.5 hover:border-ink-faint">
      <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-xs text-ink-soft">{sub}</span></span>
      {right && <span className="text-xs text-ink-soft tabular-nums whitespace-nowrap">{right}</span>}
    </Link>
  );
}

function Home() {
  const { data: p } = useApi<Progress>("/exams/progress/auto");
  const { data: results } = useApi<ExamResult[]>("/exams/results/auto");
  const open = openStatements(results ?? []), waiting = STATEMENTS.length - open.length;
  const known = WORDS.filter((w) => p?.[`auto_word:${w.id}`]?.last).length;
  const { written, practical } = AUTO_EXAM, next = nextLesson(p), done = LESSONS.filter((l) => learned(l, p)).length;
  return (
    <ExamFrame title={<>Car mechanic exam <span lang="ja" className="jp text-base font-normal text-ink-faint">自動車整備</span></>}>
      <div className="space-y-4">
        <Section title="Start here: lessons">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm flex-1 min-w-56">Never worked on a car? {LESSONS.length} short lessons explain it from the beginning, in plain English with drawings. {p && done > 0 && <span className="text-ink-soft">{done} of {LESSONS.length} learned.</span>}</p>
            <Link to={`${HOME}/lessons`}><Button>All lessons</Button></Link>
            {next && <Link to={`${HOME}/lessons/${next.id}`}><Button variant="primary">{done ? "Continue" : "Start"}: {next.title}</Button></Link>}
          </div>
        </Section>
        <Section title="Words">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink-soft flex-1 min-w-48">{WORDS.length} workshop words: parts, tools, faults and work words. {known > 0 && `${known} right last time.`}</p>
            <Link to={`${HOME}/words`}><Button>See the words</Button></Link>
            <Link to={`${HOME}/words/drill/all`}><Button variant="primary">Drill them</Button></Link>
          </div>
        </Section>
        <Section title="True or false, by topic">
          <div className="grid sm:grid-cols-2 gap-2">
            {(Object.keys(TOPICS) as Topic[]).map((t) => {
              const list = open.filter((s) => s.topic === t);
              return <Tile key={t} to={`${HOME}/drill/${t}`} title={TOPICS[t]} sub={`${list.length} statements · ${AFTER[t]}`} right={p && pct(list.flatMap((s) => p[s.id] ?? []))} />;
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3"><Link to={`${HOME}/drill/all`}><Button>All topics mixed</Button></Link>
            {waiting > 0 && <Fact>{waiting} more wait in the mocks. They join these drills once you have finished their mock.</Fact>}</div>
        </Section>
        <Section title="Pictures and measuring">
          <div className="grid sm:grid-cols-2 gap-2">
            {(Object.keys(PICTURE_KINDS) as PictureKind[]).map((k) => <Tile key={k} to={`${HOME}/pictures/${k}`} title={PICTURE_KINDS[k]} sub="A new picture every time" right={p && pct([p[`auto_pic:${k}`] ?? []].flat())} />)}
            <Tile to={`${HOME}/tasks`} title="Practical tasks" sub={`${TASKS.filter((t) => t.mock === 0).length} jobs, three questions each`} />
          </div>
        </Section>
        <Section title="Mock exams">
          <MockList kit={KIT} />
        </Section>
        <Section title="The real exam">
          <ul className="text-sm space-y-1.5 list-disc pl-5">
            <li>Its Japanese name is <span lang="ja" className="jp">自動車整備分野特定技能1号評価試験</span> (<span lang="ja" className="jp">じどうしゃ せいび ぶんや とくてい ぎのう 1ごう ひょうか しけん</span>). It is taken on a computer, in Japanese only.</li>
            <li><b>Written:</b> {written.questions} true or false (○ ×) questions in {written.minutes} minutes. Pass: 65%, so {written.need} right.</li>
            <li><b>Practical:</b> 3 tasks with {practical.questions} questions in {practical.minutes} minutes, choosing between two answers, often from pictures. Pass: 60%, so {practical.need} right.</li>
            <li>Kanji have their reading in brackets, and katakana terms have the English beside them.</li>
            <li>After a fail you wait 45 days before you can take it again.</li>
          </ul>
          <p className="mt-3 text-sm">Try the official samples too: {AUTO_EXAM.samples.map((s, i) => <span key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">{s.label.replace("Official ", "")}</a></span>)}.</p>
          <p className="mt-2 text-xs text-ink-faint">Checked on {AUTO_EXAM.checked}. Rules change, so look at the official pages before you book: {AUTO_EXAM.sources.map((s, i) => <span key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noreferrer" className="underline">{s.label}</a></span>)}.</p>
        </Section>
        <Fact>{AUTO_LABEL} Nothing here changes your daily reviews.</Fact>
      </div>
    </ExamFrame>
  );
}

// Which lessons explain a topic, shown beside its drill.
const AFTER: Record<Topic, string> = { engine: "after lessons 1 to 4", electric: "after lesson 5", chassis: "after lessons 6 to 9", tools: "after lessons 10 and 11", materials: "after lesson 12", service: "after all lessons" };

// ---------- Drills ----------

const ROUND = 10;
function Statements() {
  const topic = useParams().topic as Topic | "all";
  const { data: p, error } = useApi<Progress>("/exams/progress/auto");
  const { data: results } = useApi<ExamResult[]>("/exams/results/auto");
  if (error) return <ErrorNote error={error} />;
  if (!p || !results) return <Loading />;
  const list = openStatements(results).filter((s) => topic === "all" || s.topic === topic);
  return <ExamFrame title={topic === "all" ? "True or false: all topics" : `True or false: ${TOPICS[topic] ?? ""}`} right={<Link to={HOME} className="hover:text-accent">All drills</Link>}><StatementRound list={list} p={p} /></ExamFrame>;
}
function StatementRound({ list, p }: { list: typeof STATEMENTS; p: Progress }) {
  // New ones and the ones missed last time come first; later rounds move on through the rest.
  const queue = useMemo(() => shuffled(list, Math.random).sort((a, b) => rank(p[a.id]) - rank(p[b.id])), [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [from, setFrom] = useState(0);
  const total = Math.min(ROUND, queue.length);
  const next = useCallback((i: number): Screen | null => {
    if (i >= total) { setFrom((f) => (f + total) % queue.length); return null; }
    return statementScreen(queue[(from + i) % queue.length]);
  }, [from, queue, total]);
  return <Drill drill="auto_tf" glossary={G} next={next} home={HOME} total={total} />;
}
const rank = (x: Progress[string] | undefined) => (!x ? 1 : x.last ? 2 + x.at / 1e14 : 0);

function Pictures() {
  const kind = useParams().kind as PictureKind;
  const next = useCallback((i: number) => (i >= ROUND ? null : pictureQuestion(kind)), [kind]);
  if (!(kind in PICTURE_KINDS)) return <div className="p-6">Not found.</div>;
  return <ExamFrame title={PICTURE_KINDS[kind]} right={<Link to={HOME} className="hover:text-accent">All drills</Link>}><Drill key={kind} drill="auto_pic" glossary={G} next={next} home={HOME} total={ROUND} /></ExamFrame>;
}

function TaskDrill() {
  const { data: results } = useApi<ExamResult[]>("/exams/results/auto");
  if (!results) return <Loading />;
  return <ExamFrame title="Practical tasks" right={<Link to={HOME} className="hover:text-accent">All drills</Link>}><TaskRound results={results} /></ExamFrame>;
}
function TaskRound({ results }: { results: ExamResult[] }) {
  const [screens, setScreens] = useState<Screen[]>([]);
  const make = useCallback(() => shuffled(TASKS.filter((t) => t.mock === 0 || results.some((r) => r.mock === t.mock)), Math.random).slice(0, 3).flatMap((t) => taskScreens(t, Math.random)), [results]);
  const list = useMemo(() => (screens.length ? screens : make()), [screens, make]);
  const next = useCallback((i: number) => { if (i >= list.length) { setScreens(make()); return null; } return list[i]; }, [list, make]);
  return <Drill drill="auto_tf" glossary={G} next={next} home={HOME} total={list.length} />;
}

// ---------- Words ----------

function Words() {
  const { data: added, error, setData } = useApi<string[]>("/exams/words");
  const [group, setGroup] = useState<WordGroup>("engine");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const list = WORDS.filter((w) => w.cat === group), missing = list.filter((w) => !added?.includes(w.id));
  const add = async (words: AutoWord[]) => {
    setBusy(true);
    try {
      const r = await api<{ added: number; words: string[] }>("/exams/words", { body: { ids: words.map((w) => w.id) } });
      setData(r.words); setNote(`Added ${r.added} word${r.added === 1 ? "" : "s"} to your reviews. New cards arrive with your daily new-card allowance.`);
    } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  };
  return (
    <ExamFrame title="Workshop words" right={<Link to={HOME} className="hover:text-accent">Car mechanic exam</Link>}>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-1.5 mb-3">
        {(Object.keys(WORD_GROUPS) as WordGroup[]).map((k) => <button key={k} type="button" aria-pressed={k === group} onClick={() => { setGroup(k); setNote(null); }}
          className={cx("h-8 rounded-md border px-3 text-sm", k === group ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-paper")}>{WORD_GROUPS[k]}</button>)}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link to={`${HOME}/words/drill/${group}`}><Button variant="primary">Drill this group</Button></Link>
        {missing.length > 0 && <Button disabled={busy || !added} onClick={() => void add(missing)}>Add {missing.length === list.length ? "all" : "the other"} {missing.length} to my reviews</Button>}
        <span className="ml-auto"><ReadingsToggle /></span>
      </div>
      {note && <p className="mb-3 text-sm" role="status">{note}</p>}
      <ul className="rounded-lg border border-line bg-panel divide-y divide-line">
        {list.map((w) => (
          <li key={w.id} className="flex items-start gap-3 px-3 py-2.5">
            <PlayButton text={w.reading} />
            <div className="min-w-0 flex-1">
              <p><span className="text-lg"><Ja text={w.jp} g={{ terms: {}, readings: G.readings, free: G.free }} /></span> <span className="ml-1">{w.en}</span></p>
              <p className="text-sm text-ink-soft"><Ja text={w.ex} g={{ terms: {}, readings: G.readings, free: G.free }} /> <span className="block sm:inline">{w.exEn}</span></p>
            </div>
            {added?.includes(w.id) ? <span className="text-xs text-m-mature whitespace-nowrap pt-1.5">In reviews</span> : <Button className="h-7 text-xs" disabled={busy || !added} onClick={() => void add([w])}>Add</Button>}
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1"><VoiceNote /><Fact>Nothing is added to your reviews unless you press Add. Words in the dictionary are added as normal words, the others as cards of your own. {AUTO_LABEL}</Fact></div>
    </ExamFrame>
  );
}

function WordDrill() {
  // One group of the deck, one lesson's words, or all of them.
  const group = useParams().group ?? "all", lesson = LESSONS.find((l) => `lesson-${l.id}` === group);
  const { data: p, error } = useApi<Progress>("/exams/progress/auto");
  if (error) return <ErrorNote error={error} />;
  if (!p) return <Loading />;
  const list = WORDS.filter((w) => group === "all" || (lesson ? lesson.words.includes(w.id) : w.cat === group));
  if (!list.length) return <div className="p-6">Not found.</div>;
  const back = lesson ? `${HOME}/lessons/${lesson.id}` : `${HOME}/words`;
  return <ExamFrame title={`Words: ${lesson?.title ?? WORD_GROUPS[group as WordGroup] ?? "all groups"}`} right={<Link to={back} className="hover:text-accent">{lesson ? "Back to the lesson" : "Word list"}</Link>}><WordRound key={group} list={list} back={back} p={p} /></ExamFrame>;
}
function WordRound({ list, back, p }: { list: AutoWord[]; back: string; p: Progress }) {
  const queue = useMemo(() => shuffled(list, Math.random).sort((a, b) => rank(p[`auto_word:${a.id}`]) - rank(p[`auto_word:${b.id}`])), [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [from, setFrom] = useState(0);
  const total = Math.min(ROUND, queue.length);
  const next = useCallback((i: number) => {
    if (i >= total) { setFrom((f) => (f + total) % queue.length); return null; }
    const w = queue[(from + i) % queue.length];
    return wordScreen(w, !!p[`auto_word:${w.id}`]?.last && i % 2 === 1); // known words are also asked the other way round
  }, [from, queue, total, p]);
  return <Drill drill="auto_word" glossary={WORD_G} next={next} home={back} total={total} />;
}
