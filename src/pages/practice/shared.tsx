// Types and small pieces shared by the JLPT practice screens.
import { cx } from "../../components/ui.tsx";

export type SectionId = "kanji_reading" | "orthography" | "context" | "grammar";

export const SECTIONS: { id: SectionId; jp: string; label: string; experimental?: boolean; blurb: string }[] = [
  { id: "kanji_reading", jp: "漢字読み", label: "Kanji reading", blurb: "Pick the reading of a word written in kanji." },
  { id: "orthography", jp: "表記", label: "Orthography", blurb: "Pick the kanji spelling of a word written in kana." },
  { id: "context", jp: "文脈規定", label: "Word in context", blurb: "Pick the word that fits a real sentence." },
  { id: "grammar", jp: "文法形式の判断", label: "Grammar form", experimental: true, blurb: "Pick the grammar form for the blank. Experimental: a blank can sometimes admit more than one answer." },
];
export const sectionInfo = (id: string) => SECTIONS.find((s) => s.id === id) ?? { id, jp: "", label: id, blurb: "", experimental: false };

export const OFFICIAL_SAMPLES = "https://www.jlpt.jp/e/samples/forlearners.html";

export interface Part { text: string; mark?: "underline" | "blank" }
export interface ClientQuestion { id: string; section: SectionId; instruction: string; parts: Part[]; choices: string[]; chosen: number | null }
export interface SectionScore { section: SectionId; label: string; jp: string; experimental: boolean; correct: number; total: number; answered: number; pct: number }
export interface Explain {
  headword?: string; readings?: string[]; glosses?: string[]; level?: number | null;
  pattern?: string; meaning?: string; grammarSourceKind?: string;
  sentence?: { id: number; jp: string; en: string | null; url: string };
  choiceNotes: (string | null)[]; source: string;
}
export interface ReviewQuestion extends ClientQuestion {
  answer: number; correct: boolean; ms: number | null;
  ref: { kind: "vocab"; id: number } | { kind: "grammar"; id: string };
  explain: Explain;
}
export interface TestView {
  id: number; level: number; sections: SectionId[]; startedAt: number; finishedAt: number | null;
  timeLimit: number | null; deadline: number | null; notes: string[]; disclaimer: string;
  questions: ClientQuestion[] | ReviewQuestion[];
  score?: number | null; scores?: SectionScore[];
}
export interface HistoryRow {
  id: number; level: number; sections: SectionId[]; startedAt: number; finishedAt: number | null; timeLimit: number | null;
  count: number; answered: number; score: number | null; scores: SectionScore[];
}
export type Status = "strong" | "ok" | "weak" | "no data";
export interface Readiness {
  level: number; band: "not enough data" | "building" | "approaching" | "likely ready"; reasons: string[];
  signals: { key: string; label: string; status: Status; value: number | null; evidence: string }[];
  disclaimer: string; officialSamples: string;
}

// Shown on every practice screen.
export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cx("rounded-md border border-line bg-panel px-3 py-2 text-[12px] leading-snug text-ink-soft", className)}>
      Japanese HQ original practice — not official JLPT questions; scores are raw percentages, not JLPT scaled scores.
    </p>
  );
}

// A sentence with its underlined word or blank. `fill` replaces the blank (used on the review screen).
export function Sentence({ parts, fill, className }: { parts: Part[]; fill?: string; className?: string }) {
  return (
    <p lang="ja" className={cx("jp leading-relaxed break-words", className)}>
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
