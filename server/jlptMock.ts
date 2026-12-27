// Full-length mock exams in the current official JLPT structure: the same test sections and times,
// the same question types (問題) in the same order with about the same number of questions, and the
// official scoring sections, pass marks and sectional minimums.
//
// Sources (jlpt.jp, read 2026-12 from the Wayback Machine because jlpt.jp was under maintenance):
//   sections and times: https://www.jlpt.jp/guideline/testsections.html
//   question types and counts: https://www.jlpt.jp/samples/pdf/sample_kousei.pdf (approximate,
//     2009), with the reduced N4/N5 counts from December 2020
//     (https://www.jlpt.jp/e/topics/202009091599642827.html) and the N1 聴解 counts from
//     December 2022 (https://www.jlpt.jp/e/topics/202208051659677223.html)
//   scoring: https://www.jlpt.jp/e/guideline/results.html
// The questions are Japanese HQ originals (generated from the dictionary and grammar curriculum, or
// AI-drafted items in content/jlpt), never official ones, and the score is a raw score with a rough
// linear estimate on the official scale: real JLPT scores are equated (IRT), not raw percentages.
import type { Part } from "./jlptContent.ts";

export type Gen = "kanji_reading" | "orthography" | "context" | "grammar";
export type Scoring = "language" | "reading" | "listening" | "langread";
// sizes: questions per item where a 問題 mixes them (統合理解 of listening: single talks, then one with two questions).
export interface Mondai { gen?: Gen; part?: Part; type?: string; count: number; scoring: Scoring; sizes?: number[] }
export interface MockSection { key: string; jp: string; label: string; minutes: number; mondai: Mondai[] }
export interface MockLevel { sections: MockSection[]; scoring: { key: Scoring; jp: string; label: string; max: number; min: number }[]; pass: number }

const g = (gen: Gen, count: number, scoring: Scoring): Mondai => ({ gen, count, scoring });
const c = (part: Part, type: string, count: number, scoring: Scoring, sizes?: number[]): Mondai => ({ part, type, count, scoring, ...(sizes ? { sizes } : {}) });
const L = "language", R = "reading", H = "listening", LR = "langread";

const THREE = (pass: number): Pick<MockLevel, "scoring" | "pass"> => ({
  pass,
  scoring: [
    { key: "language", jp: "言語知識（文字・語彙・文法）", label: "Language knowledge", max: 60, min: 19 },
    { key: "reading", jp: "読解", label: "Reading", max: 60, min: 19 },
    { key: "listening", jp: "聴解", label: "Listening", max: 60, min: 19 },
  ],
});
const TWO = (pass: number): Pick<MockLevel, "scoring" | "pass"> => ({
  pass,
  scoring: [
    { key: "langread", jp: "言語知識（文字・語彙・文法）・読解", label: "Language knowledge and reading", max: 120, min: 38 },
    { key: "listening", jp: "聴解", label: "Listening", max: 60, min: 19 },
  ],
});
const listening = (minutes: number, mondai: Mondai[]): MockSection => ({ key: "listening", jp: "聴解", label: "Listening", minutes, mondai });

export const MOCK: Record<number, MockLevel> = {
  1: {
    ...THREE(100),
    sections: [
      { key: "lang-read", jp: "言語知識（文字・語彙・文法）・読解", label: "Language knowledge and reading", minutes: 110, mondai: [
        g("kanji_reading", 6, L), g("context", 7, L), c("language", "paraphrase", 6, L), c("language", "usage", 6, L),
        g("grammar", 10, L), c("language", "ordering", 5, L), c("language", "textgrammar", 5, L),
        c("reading", "short", 4, R), c("reading", "mid", 9, R), c("reading", "long", 4, R), c("reading", "integrated", 3, R),
        c("reading", "thematic", 4, R), c("reading", "info", 2, R),
      ] },
      listening(55, [c("listening", "task", 5, H), c("listening", "point", 6, H), c("listening", "summary", 5, H), c("listening", "quick", 11, H), c("listening", "integrated", 3, H, [1, 2])]),
    ],
  },
  2: {
    ...THREE(90),
    sections: [
      { key: "lang-read", jp: "言語知識（文字・語彙・文法）・読解", label: "Language knowledge and reading", minutes: 105, mondai: [
        g("kanji_reading", 5, L), g("orthography", 5, L), c("language", "formation", 5, L), g("context", 7, L),
        c("language", "paraphrase", 5, L), c("language", "usage", 5, L), g("grammar", 12, L), c("language", "ordering", 5, L),
        c("language", "textgrammar", 5, L),
        c("reading", "short", 5, R), c("reading", "mid", 9, R), c("reading", "integrated", 2, R), c("reading", "thematic", 3, R), c("reading", "info", 2, R),
      ] },
      listening(50, [c("listening", "task", 5, H), c("listening", "point", 6, H), c("listening", "summary", 5, H), c("listening", "quick", 12, H), c("listening", "integrated", 4, H, [1, 1, 2])]),
    ],
  },
  3: {
    ...THREE(95),
    sections: [
      { key: "vocab", jp: "言語知識（文字・語彙）", label: "Language knowledge (vocabulary)", minutes: 30, mondai: [
        g("kanji_reading", 8, L), g("orthography", 6, L), g("context", 11, L), c("language", "paraphrase", 5, L), c("language", "usage", 5, L),
      ] },
      { key: "grammar-read", jp: "言語知識（文法）・読解", label: "Language knowledge (grammar) and reading", minutes: 70, mondai: [
        g("grammar", 13, L), c("language", "ordering", 5, L), c("language", "textgrammar", 5, L),
        c("reading", "short", 4, R), c("reading", "mid", 6, R), c("reading", "long", 4, R), c("reading", "info", 2, R),
      ] },
      listening(40, [c("listening", "task", 6, H), c("listening", "point", 6, H), c("listening", "summary", 3, H), c("listening", "utterance", 4, H), c("listening", "quick", 9, H)]),
    ],
  },
  4: {
    ...TWO(90),
    sections: [
      { key: "vocab", jp: "言語知識（文字・語彙）", label: "Language knowledge (vocabulary)", minutes: 25, mondai: [
        g("kanji_reading", 7, LR), g("orthography", 5, LR), g("context", 8, LR), c("language", "paraphrase", 4, LR), c("language", "usage", 4, LR),
      ] },
      { key: "grammar-read", jp: "言語知識（文法）・読解", label: "Language knowledge (grammar) and reading", minutes: 55, mondai: [
        g("grammar", 13, LR), c("language", "ordering", 4, LR), c("language", "textgrammar", 4, LR),
        c("reading", "short", 3, LR), c("reading", "mid", 3, LR), c("reading", "info", 2, LR),
      ] },
      listening(35, [c("listening", "task", 8, H), c("listening", "point", 7, H), c("listening", "utterance", 5, H), c("listening", "quick", 8, H)]),
    ],
  },
  5: {
    ...TWO(80),
    sections: [
      { key: "vocab", jp: "言語知識（文字・語彙）", label: "Language knowledge (vocabulary)", minutes: 20, mondai: [
        g("kanji_reading", 7, LR), g("orthography", 5, LR), g("context", 6, LR), c("language", "paraphrase", 3, LR),
      ] },
      { key: "grammar-read", jp: "言語知識（文法）・読解", label: "Language knowledge (grammar) and reading", minutes: 40, mondai: [
        g("grammar", 9, LR), c("language", "ordering", 4, LR), c("language", "textgrammar", 4, LR),
        c("reading", "short", 2, LR), c("reading", "mid", 2, LR), c("reading", "info", 1, LR),
      ] },
      listening(30, [c("listening", "task", 7, H), c("listening", "point", 6, H), c("listening", "utterance", 5, H), c("listening", "quick", 6, H)]),
    ],
  },
};

export const MOCK_DISCLAIMER =
  "Mock exam in the official JLPT structure (sections, times, question types and counts). The questions are Japanese HQ originals, not official JLPT questions; " +
  "the estimate maps your raw score linearly onto the official scale, while the real JLPT uses equated scaled scores, so treat it as a rough guide.";
