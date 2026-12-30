// How exam questions look: Japanese with readings, pictures, conversations, recordings and choices.
// The same view practises (answers at once), sits a mock (no feedback) and goes over a finished one.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { annotate, type Glossary } from "../../../shared/exams/annotate.ts";
import type { Choice, Doc, ExamQ, Line, Screen } from "../../../shared/exams/types.ts";
import { Button, cx } from "../../components/ui.tsx";
import { VoiceCredit } from "../../components/VoiceNote.tsx";
import { pause, sayLine, stopDialogue, voicesReady, type Speaker } from "../../lib/speech.ts";
import { FigureView } from "./figures.tsx";

// ---------- Readings: above the kanji, or in brackets as the real car exam prints them ----------

const KEY = "jhq.examReadings", listeners = new Set<() => void>();
const readings = () => (localStorage.getItem(KEY) === "brackets" ? "brackets" : "above");
export const useReadings = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, readings);
export function ReadingsToggle() {
  const mode = useReadings();
  return (
    <button type="button" className="text-xs text-ink-soft hover:text-ink underline decoration-dotted underline-offset-2" title="The real exam prints readings in brackets"
      onClick={() => { localStorage.setItem(KEY, mode === "above" ? "brackets" : "above"); listeners.forEach((f) => f()); }}>
      Readings: {mode === "above" ? "above" : "in brackets, like the exam"}
    </button>
  );
}

// JFT-Basic prints few readings or none, so there they come with the answer, or earlier when asked for.
const SHOW = "jhq.examShowReadings";
const useShown = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => localStorage.getItem(SHOW) === "1");
export function ShowReadings() {
  const on = useShown();
  return (
    <label className="flex items-center gap-1.5 text-xs text-ink-soft"><input type="checkbox" checked={on} onChange={(e) => { localStorage.setItem(SHOW, e.target.checked ? "1" : "0"); listeners.forEach((f) => f()); }} />
      Show readings before I answer</label>
  );
}

/** Exam Japanese with its helps from the word list; without one, plain text. */
export function Ja({ text, g, className }: { text: string; g?: Glossary; className?: string }) {
  const mode = useReadings();
  if (!g) return <span lang="ja" className={cx("jp", className)}>{text}</span>;
  return (
    <span lang="ja" className={cx("jp", mode === "above" && "leading-[2.1] [ruby-align:center]", className)}>
      {annotate(text, g).map((p, i) => (
        <span key={i}>
          {!p.rt ? p.text : mode === "above" ? <ruby>{p.text}<rt className="text-[0.55em] text-reading font-normal">{p.rt}</rt></ruby> : <>{p.text}<span className="text-ink-soft">（{p.rt}）</span></>}
          {p.en && <span lang="en" className="font-sans text-[0.78em] text-ink-soft">（{p.en}）</span>}
        </span>
      ))}
    </span>
  );
}

// ---------- Pieces of a question ----------

function Marked({ text, g }: { text: string; g?: Glossary }) {
  return <>{text.split(/(__.+?__|＿+)/).map((x, i) => x.startsWith("__") ? <span key={i} className="underline decoration-2 underline-offset-[6px]"><Ja text={x.slice(2, -2)} g={g} /></span>
    : x.startsWith("＿") ? <span key={i} className="inline-block min-w-[5em] rounded border-2 border-accent align-middle">&nbsp;</span> : x && <Ja key={i} text={x} g={g} />)}</>;
}

function Talk({ lines, g }: { lines: Line[]; g?: Glossary }) {
  const first = lines[0]?.[0];
  return (
    <div lang="ja" className="jp space-y-2">
      {lines.map(([who, text], i) => (
        <div key={i} className={cx("flex items-start gap-2", who !== first && "flex-row-reverse")}>
          <span className="shrink-0 pt-2 text-xs text-ink-soft min-w-10 text-center"><Ja text={who} g={g} /></span>
          <p className={cx("max-w-[85%] rounded-xl px-3 py-2 leading-loose", who === first ? "bg-paper border border-line" : "bg-reading-soft")}><Marked text={text} g={g} /></p>
        </div>
      ))}
    </div>
  );
}

function DocView({ d, g, days }: { d: Doc; g?: Glossary; days?: (cell: string) => Glossary | undefined }) {
  return (
    <div lang="ja" className="jp rounded-md border border-line bg-paper p-3 md:p-4 text-[15px] leading-loose">
      {d.title && <p className="font-semibold text-center mb-1"><Ja text={d.title} g={g} /></p>}
      {d.body && <p className="whitespace-pre-wrap"><Ja text={d.body} g={g} /></p>}
      {d.table && (
        <div className="overflow-x-auto my-2"><table className="w-full text-sm border-collapse">
          <tbody>{d.table.map((r, i) => <tr key={i}>{r.map((x, j) => {
            const head = i === 0 && !d.plain, C = head ? "th" : "td";
            return <C key={j} className={cx("border border-line px-2 py-1 text-left align-top whitespace-pre-line", head && "bg-line/40 font-medium")}><Ja text={x} g={g && (days?.(x) ?? g)} /></C>;
          })}</tr>)}</tbody>
        </table></div>
      )}
      {d.note && <p className="text-sm whitespace-pre-wrap"><Ja text={d.note} g={g} /></p>}
    </div>
  );
}

/** A recording read by the device's voices. In a mock it plays twice at most, as in the real test. */
function Player({ lines, limit, played, onPlayed }: { lines: Line[]; limit?: number; played: number; onPlayed?: () => void }) {
  const [state, setState] = useState<"idle" | "playing" | "novoice">("idle");
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; stopDialogue(); }; }, []);
  const left = limit === undefined ? Infinity : limit - played;
  const play = async () => {
    if (!(await voicesReady())) { setState("novoice"); return; }
    if (!live.current) return;
    setState("playing"); onPlayed?.();
    for (const [, text, voice] of lines) {
      if (!live.current || !(await sayLine(text.replace(/　/g, ""), (voice ?? "N") as Speaker, 0.9))) break;
      await pause(350);
    }
    if (live.current) setState("idle");
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line bg-paper p-3">
      <Button className="h-10 px-4" disabled={state === "playing" || left <= 0} onClick={() => void play()}>
        {state === "playing" ? "Playing…" : left <= 0 ? "Played twice" : played ? "▶ Play again" : "▶ Play"}
      </Button>
      {limit !== undefined && left > 0 && <span className="text-xs text-ink-soft">{left} of {limit} plays left</span>}
      {state === "novoice" && <span className="text-xs text-accent">This device has no Japanese voice. Add one in your system&apos;s speech settings.</span>}
      <span className="text-[11px] text-ink-faint">Synthetic voices; the real test uses recorded speakers. <VoiceCredit dialogue /></span>
    </div>
  );
}

const EMOJI = /\p{Extended_Pictographic}/u;
function ChoiceFace({ c, g }: { c: Choice; g?: Glossary }) {
  if (typeof c !== "string") return <div className="w-full max-w-72 mx-auto pointer-events-none"><FigureView fig={c} /></div>;
  if (EMOJI.test(c)) return <span className="block text-center text-4xl leading-tight py-1">{c}</span>;
  return /[぀-ヿ㐀-鿿○×]/.test(c) ? <Ja text={c} g={g} /> : <span>{c}</span>;
}

export type ViewMode = "practice" | "exam" | "review";
export function QuestionBlock({ q, g, chosen, onChoose, mode, n, keys }: { q: ExamQ; g?: Glossary; chosen?: number; onChoose?: (i: number) => void; mode: ViewMode; n?: number; keys?: boolean }) {
  const shown = mode === "review" || (mode === "practice" && chosen !== undefined), pics = q.choices.some((c) => typeof c !== "string" || EMOJI.test(c));
  const short = q.choices.every((c) => typeof c === "string" && c.length <= 3);
  return (
    <div className="space-y-3">
      {(q.jp || q.ask) && <p className={cx(q.jp ? "text-lg" : "font-medium")}>{n !== undefined && <span className="text-ink-faint mr-1">({n})</span>}{q.jp ? <Ja text={q.jp} g={g} /> : q.ask}</p>}
      <div className={cx("grid gap-2", pics ? (q.choices.length === 2 ? "grid-cols-2" : "grid-cols-3") : short && (q.choices.length === 3 ? "grid-cols-3 max-w-md" : "grid-cols-2 max-w-md"))} role="group" aria-label="Choices">
        {q.choices.map((c, i) => {
          const right = shown && i === q.answer, wrong = shown && i === chosen && i !== q.answer;
          return (
            <button key={i} type="button" disabled={shown} onClick={() => onChoose?.(i)} aria-pressed={chosen === i}
              className={cx("relative min-h-11 rounded-md border px-3 py-2", short || pics ? "text-center text-xl" : "text-left",
                right ? "border-m-mature bg-m-mature/10" : wrong ? "border-accent bg-accent-soft" : chosen === i ? "border-ink bg-paper ring-1 ring-ink" : "border-line bg-panel", !shown && "hover:border-ink-faint")}>
              {(keys || pics) && !short && <span className="absolute left-2 top-1.5 text-[11px] text-ink-faint">{i + 1}</span>}
              <span className={cx("block", keys && !short && !pics && "pl-4")}><ChoiceFace c={c} g={g} /></span>
              {shown && q.choicesEn && <span className="block text-xs text-ink-soft mt-1 text-center">{q.choicesEn[i]}</span>}
              {(right || wrong) && <span className="absolute right-2 top-1.5 text-xs font-semibold">{right ? "✓" : "✗"}<span className="sr-only">{right ? "right answer" : "your answer"}</span></span>}
            </button>
          );
        })}
      </div>
      {shown && (
        <div className={cx("rounded-md border px-3 py-2 text-sm space-y-1", chosen === q.answer ? "border-m-mature/50" : "border-accent/50")}>
          <p className="font-medium">{chosen === undefined ? "Not answered" : chosen === q.answer ? "Right" : "Not right"}</p>
          {q.en && <p className="text-ink-soft">“{q.en}”</p>}
          <p>{q.why}</p>
          {!!q.keys?.length && <p className="text-ink-soft">{q.keys.map((k, i) => <span key={k.jp}>{i > 0 && " · "}<span lang="ja" className="jp text-ink">{k.jp}{k.reading !== k.jp && `（${k.reading}）`}</span> {k.en}</span>)}</p>}
          {q.learn && <p><Link to={q.learn.to} className="text-accent hover:underline">{q.learn.title}</Link></p>}
        </div>
      )}
    </div>
  );
}

export function ScreenView({ s, g: list, late, days, answers, onChoose, mode, plays = 0, onPlayed, keys }: {
  s: Screen; g?: Glossary; late?: boolean; days?: (cell: string) => Glossary | undefined; answers: Record<string, number>; onChoose?: (q: ExamQ, i: number) => void; mode: ViewMode; plays?: number; onPlayed?: () => void; keys?: boolean;
}) {
  const heard = mode === "review" || (mode === "practice" && s.qs.every((q) => answers[q.id] !== undefined));
  const early = useShown();
  const g = !late || heard || (mode === "practice" && early && s.cat !== "reading") ? list : undefined;
  return (
    <div className="space-y-4">
      {s.task && <p className="rounded-md bg-line/40 px-3 py-2 text-sm"><Ja text={`${s.task.jp}について、答えなさい。`} g={g} />{mode !== "exam" && <span className="block text-xs text-ink-soft">{s.task.en}</span>}</p>}
      {s.intro && <p className="rounded-md bg-reading-soft px-3 py-2">{s.intro}</p>}
      {s.pic && <p className="text-center text-7xl leading-tight" role="img" aria-label="Picture">{s.pic}</p>}
      {s.sentence && <p lang="ja" className="jp text-xl leading-loose"><Marked text={s.sentence} g={g} /></p>}
      {s.talk && <Talk lines={s.talk} g={g} />}
      {s.audio && <Player key={s.id} lines={s.audio} limit={mode === "exam" ? 2 : undefined} played={plays} onPlayed={onPlayed} />}
      {s.audio && heard && <div className="rounded-md border border-line p-3"><p className="mb-1 text-xs text-ink-soft">What was said</p><Talk lines={s.audio} g={g} /></div>}
      {s.doc && <DocView d={s.doc} g={g} days={days} />}
      {s.fig && <div className="flex justify-center"><div className="w-full flex justify-center [&>div]:w-full"><FigureView fig={s.fig} /></div></div>}
      {s.qs.map((q, i) => <QuestionBlock key={q.id} q={q} g={g} chosen={answers[q.id]} onChoose={(c) => onChoose?.(q, c)} mode={mode} n={s.qs.length > 1 ? i + 1 : undefined} keys={keys && s.qs.length === 1} />)}
    </div>
  );
}

// ---------- Page frame ----------

export function ExamFrame({ title, right, children }: { title: ReactNode; right?: ReactNode; children: ReactNode }) {
  // The page scrolls inside <main>, which keeps its place between pages: a new page starts at its top.
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { el.current?.closest("main")?.scrollTo(0, 0); }, []);
  return (
    <div ref={el} className="mx-auto w-full max-w-3xl px-4 md:px-6 py-4 md:py-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-4">
        <h1 className="text-xl font-semibold">{title}</h1>
        {right && <div className="text-sm text-ink-soft tabular-nums">{right}</div>}
      </div>
      {children}
    </div>
  );
}
export const Fact = ({ children }: { children: ReactNode }) => <p className="text-xs text-ink-faint">{children}</p>;
