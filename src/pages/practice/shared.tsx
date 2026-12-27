// Types and small pieces shared by the JLPT practice screens.
import { passageBlocks } from "../../../shared/passageBlocks.ts";
import { useEffect, useRef, useState } from "react";
import { cx } from "../../components/ui.tsx";
import { VoiceCredit } from "../../components/VoiceNote.tsx";
import { pause, sayLine, stopDialogue, voicesReady, type Speaker } from "../../lib/speech.ts";

export type SectionId = "kanji_reading" | "orthography" | "context" | "grammar" | "language" | "reading" | "listening";

export const SECTIONS: { id: SectionId; jp: string; label: string; experimental?: boolean; blurb: string }[] = [
  { id: "kanji_reading", jp: "漢字読み", label: "Kanji reading", blurb: "Pick the reading of a word written in kanji." },
  { id: "orthography", jp: "表記", label: "Orthography", blurb: "Pick the kanji spelling of a word written in kana." },
  { id: "context", jp: "文脈規定", label: "Word in context", blurb: "Pick the word that fits a real sentence." },
  { id: "grammar", jp: "文法形式の判断", label: "Grammar form", experimental: true, blurb: "Pick the grammar form for the blank. Experimental: a blank can sometimes admit more than one answer." },
  { id: "language", jp: "語彙・文法", label: "More vocabulary and grammar", blurb: "Paraphrases, usage, word formation, sentence composition (★) and text grammar. Original items (AI-drafted)." },
  { id: "reading", jp: "読解", label: "Reading", blurb: "Passages with questions in the official formats. Original items (AI-drafted), not from a JLPT test." },
  { id: "listening", jp: "聴解", label: "Listening", blurb: "Talks and conversations read by your device's voice, in the official formats. Original items (AI-drafted)." },
];
export const sectionInfo = (id: string) => SECTIONS.find((s) => s.id === id) ?? { id, jp: "", label: id, blurb: "", experimental: false };

export const OFFICIAL_SAMPLES = "https://www.jlpt.jp/e/samples/forlearners.html";

export interface Part { text: string; mark?: "underline" | "blank" }
export interface Line { who: Speaker; text: string }
export interface Passage { itemId: string; type: string; typeJp: string; texts: { label?: string; title?: string; body: string }[] }
export interface Listen { itemId: string; type: string; typeJp: string; scene: string | null; intro: Line[]; lines: Line[]; spokenChoices: boolean; voice: string; questions?: string[] }
export interface ClientQuestion {
  id: string; section: SectionId; instruction: string; parts: Part[]; choices: string[]; chosen: number | null;
  passage?: Passage; listen?: Listen; typeJp?: string;
}
export interface SectionScore { section: SectionId; label: string; jp: string; experimental: boolean; correct: number; total: number; answered: number; pct: number }
export interface Explain {
  headword?: string; readings?: string[]; glosses?: string[]; level?: number | null;
  pattern?: string; meaning?: string; grammarSourceKind?: string;
  sentence?: { id: number; jp: string; en: string | null; url: string };
  why?: string;
  choiceNotes: (string | null)[]; source: string;
}
export interface ReviewQuestion extends ClientQuestion {
  answer: number; correct: boolean; ms: number | null;
  ref: { kind: "vocab"; id: number } | { kind: "grammar"; id: string } | { kind: "content"; id: string };
  explain: Explain;
}
export interface TestView {
  id: number; level: number; sections: SectionId[]; startedAt: number; finishedAt: number | null;
  timeLimit: number | null; deadline: number | null; notes: string[]; disclaimer: string;
  mock?: { sections: { key: string; jp: string; label: string; minutes: number; ids: string[]; startedAt: number | null; deadline: number | null; state: "waiting" | "running" | "done" }[] };
  mockScore?: MockScore;
  repeats?: { seen: number; total: number }; // questions already seen in earlier tests, on any synced device
  questions: ClientQuestion[] | ReviewQuestion[];
  score?: number | null; scores?: SectionScore[];
}
export interface HistoryRow {
  id: number; level: number; sections: SectionId[]; startedAt: number; finishedAt: number | null; timeLimit: number | null;
  count: number; answered: number; score: number | null; scores: SectionScore[];
}
export interface MockScore {
  sections: { key: string; jp: string; label: string; max: number; min: number; correct: number; total: number; estimate: number | null; meetsMinimum: boolean }[];
  total: number; max: number; pass: number; passed: boolean;
}
export type Status = "strong" | "ok" | "weak" | "no data";
export interface Readiness {
  level: number; band: "not enough data" | "building" | "approaching" | "likely ready"; reasons: string[];
  signals: { key: string; label: string; status: Status; value: number | null; evidence: string }[];
  disclaimer: string; officialSamples: string;
}

// Repeats make a score look better than it is, so both the start and the results say how many there are.
export function RepeatsNote({ r, done, className }: { r: { seen: number; total: number } | undefined; done?: boolean; className?: string }) {
  if (!r) return null;
  return r.seen === 0
    ? <p className={cx("text-sm text-m-mature", className)}>{done ? `All ${r.total} questions were new to you.` : `All ${r.total} questions are new to you.`}</p>
    : (
      <p className={cx("rounded-md bg-m-learning/15 px-3 py-2 text-sm", className)}>
        <b className="font-medium">{r.seen} of {r.total} questions {done ? "were" : "are"} ones you've seen before.</b> {done ? "Remembered answers raise the score, so your real level may be lower than this result." : "Remembering them can make your score higher than your real level."}
      </p>
    );
}

// Shown on every practice screen.
export function Disclaimer({ className, mock }: { className?: string; mock?: boolean }) {
  return (
    <p className={cx("rounded-md border border-line bg-panel px-3 py-2 text-[12px] leading-snug text-ink-soft", className)}>
      {mock
        ? "Mock exam in the official JLPT structure (sections, times, question types and counts), with Japanese HQ original questions: not from an official JLPT test or workbook. Reading, listening and some vocabulary/grammar items are AI-drafted; the score estimate is not a JLPT scaled score."
        : "Japanese HQ original practice — not official JLPT questions (reading, listening and extra vocabulary/grammar items are AI-drafted); scores are raw percentages, not JLPT scaled scores."}
    </p>
  );
}

// A sentence with its underlined word or blank. `fill` replaces the blank (used on the review screen).
export function Sentence({ parts, fill, className }: { parts: Part[]; fill?: string; className?: string }) {
  return (
    <p lang="ja" className={cx("jp leading-relaxed break-words whitespace-pre-wrap", className)}>
      {parts.map((p, i) =>
        p.mark === "underline" ? (
          <span key={i} className="underline decoration-2 underline-offset-[6px] decoration-ink">{p.text}</span>
        ) : p.mark === "blank" ? (
          fill ? <span key={i} className="rounded bg-accent-soft px-1">{fill}</span> : <span key={i} className="text-ink-faint whitespace-nowrap">{p.text}</span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </p>
  );
}

export const pct = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x * 100)}%`);

export function ScoreBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cx("h-2 rounded-full bg-line overflow-hidden", className)}>
      <div className="h-full bg-ink-soft" style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  );
}

export function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// A reading passage (or the two texts of 統合理解), laid out like a test booklet.
export function PassageView({ p, className }: { p: Passage; className?: string }) {
  return (
    <div className={cx("space-y-3", className)}>
      {p.texts.map((t, i) => (
        <div key={i} className="rounded-md border border-line bg-paper p-3 md:p-4">
          {t.label && <p className="text-[12px] font-semibold text-ink-soft mb-1">{t.label}</p>}
          {t.title && <p lang="ja" className="jp font-medium mb-1 text-center">{t.title}</p>}
          <div lang="ja" className="jp text-[16px] md:text-[17px] leading-[1.9]">
            {passageBlocks(t.body).map((b, k) => (
              <div key={k} tabIndex={b.kind === "table" ? 0 : undefined} className={b.kind === "table" ? "whitespace-pre overflow-x-auto text-[14px] md:text-[15px]" : b.kind === "right" ? "whitespace-pre-wrap text-right" : "whitespace-pre-wrap"}>
                {b.lines.join("\n").split(/__(.+?)__/).map((x, j) => (j % 2 ? <span key={j} className="underline decoration-2 underline-offset-[6px]">{x}</span> : x))}
                {b.kind === "text" && !b.lines.at(-1)?.trim() && "\n"}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const SPOKEN_NUMBERS = ["いち", "に", "さん", "よん"];

// Plays a listening item with the device's voices: the intro (scene and question), the talk, the
// question again, then the choices when they are spoken. `once`: like the real test, no replay.
export function ListenPlayer({ l, question, choices, once, played, onPlayed, level }: {
  l: Listen; question: string; choices: string[]; once: boolean; played: boolean; onPlayed: () => void; level: number;
}) {
  // Speaking speed by level: the real N1/N2 tests use natural speed, N4/N5 a slower, clearer one.
  const rate = level <= 2 ? 1.05 : level === 3 ? 1 : 0.9;
  const [state, setState] = useState<"idle" | "playing" | "novoice">("idle");
  const [line, setLine] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; stopDialogue(); }; }, [l.itemId, question]);

  const play = async () => {
    if (!(await voicesReady())) { setState("novoice"); return; }
    setState("playing");
    const say = async (who: Speaker, text: string) => { if (!live.current) return false; setLine(who); return sayLine(text.replace(/　/g, ""), who, rate); }; // 分かち書き spaces are for reading, not speech
    let ok = true;
    for (const x of l.intro) ok = ok && (await say(x.who, x.text));
    if (ok) await pause(700);
    for (const x of l.lines) { if (!ok) break; ok = await say(x.who, x.text); if (ok) await pause(250); }
    // The question(s) after the talk: all of them when one talk has several (統合理解: 質問1, 質問2).
    // 即時応答 has no spoken question.
    const asked = !l.spokenChoices && (l.questions?.length ?? 0) > 1 ? l.questions!.map((q, i) => `質問${i + 1}。${q}`) : [question];
    // 発話表現 ends its situation with 「何と言いますか」 already, as the real test does.
    if (l.type !== "quick" && l.type !== "utterance") for (const q of asked) { if (!ok) break; await pause(700); ok = await say("N", q); }
    if (ok && l.spokenChoices) for (const [i, c] of choices.entries()) { if (!ok) break; await pause(400); ok = await say("N", `${SPOKEN_NUMBERS[i]}、${c}`); }
    if (!live.current) return;
    setLine(null);
    setState("idle");
    onPlayed();
  };

  const blocked = once && played;
  return (
    <div className="rounded-md border border-line bg-paper p-3 flex flex-wrap items-center gap-3">
      <button onClick={() => void play()} disabled={state === "playing" || blocked}
        className={cx("h-10 px-4 rounded-md border text-sm", blocked ? "border-line text-ink-faint" : "border-m-mature/50 text-m-mature hover:bg-m-mature/10")}>
        {state === "playing" ? `Playing… ${line === "M" ? "(man)" : line === "F" ? "(woman)" : ""}` : played ? (blocked ? "Played (once only, like the real test)" : "▶ Play again") : "▶ Play"}
      </button>
      {state === "novoice" && <span className="text-xs text-accent">This device has no Japanese text-to-speech voice. Install one (system settings) to use listening items.</span>}
      <span className="text-[11px] text-ink-faint">{l.voice}<VoiceCredit dialogue className="ml-1" /></span>
    </div>
  );
}
