// Questions and mock exams for the exam sections (JFT-Basic, the SSW1 car mechanic exam). Both turn
// their content into screens, which the same pages show, time and mark (src/pages/exams/).

export type ToolName = "caliper" | "micrometer" | "dial" | "feeler" | "torque" | "spanner" | "ring" | "tyreGauge" | "compression" | "hydrometer" | "stand";
/** One of our own drawings, made from numbers (src/pages/exams/figures.tsx). */
export type Figure =
  | { f: "caliper" | "micrometer" | "dial" | "tester"; value: number }
  | { f: "nuts"; order: number[] } // number at each position, clockwise from the top
  | { f: "head"; order: number[] } // ten bolts: upper row, then lower row, left to right
  | { f: "tool"; name: ToolName }
  | { f: "align"; kind: "camber" | "toe" | "toeout" }
  | { f: "dipstick"; level: number } // 0-1; L is at 0.3 and F at 0.8
  | { f: "lift"; on: "stands" | "jack" }
  | { f: "wear"; at: "center" | "edges" }
  | { f: "caliperJaws" | "battery" | "discBrake" | "belt" };
export type Choice = string | Figure;

export interface ExamQ {
  id: string;
  jp?: string; // the question in Japanese (car exam)
  ask?: string; // or in English, as JFT-Basic asks it
  en?: string; // what the Japanese says: shown after answering
  choices: Choice[];
  choicesEn?: string[];
  answer: number;
  why: string;
  keys?: { jp: string; reading: string; en: string }[]; // words worth learning from it, shown with the answer
  learn?: { to: string; title: string }; // the lesson that explains it
}
export type Line = [who: string, text: string, voice?: "M" | "F" | "N"];
// plain: the table has no heading row.
export interface Doc { title?: string; body?: string; table?: string[][]; plain?: boolean; note?: string }
export interface Screen {
  id: string;
  cat?: string;
  task?: { jp: string; en: string };
  intro?: string; // the situation, in English
  fig?: Figure;
  pic?: string; // emoji standing in for an illustration
  sentence?: string; // Japanese to read: __underlined__, ＿ marks the blank
  talk?: Line[]; // printed conversation
  audio?: Line[]; // heard, not printed until answered
  doc?: Doc;
  qs: ExamQ[];
}
export interface ExamPart {
  key: string; label: string; jp?: string;
  minutes?: number; // its own clock; none: the whole exam shares one
  forward?: boolean; // no going back to an earlier screen
  need?: number; // right answers needed to pass this part
  screens: Screen[];
}
export type ExamId = "auto" | "jft";
export interface ExamForm { exam: ExamId; mock: number; minutes: number; parts: ExamPart[] }
export interface ExamResult {
  id: string; exam: ExamId; mock: number; seed: number; at: number; ms: number;
  parts: { key: string; correct: number; total: number }[];
  answers: Record<string, number>; // question id → choice shown (order from the seed)
}

/** Repeatable random numbers, so a mock can be rebuilt with the same order after a reload. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** The same question with its choices in another order (never pairs that name labels in a picture). */
export function mixChoices(q: ExamQ, rng: () => number): ExamQ {
  if (q.choices.every((c) => typeof c === "string" && /^[A-D○×]$/.test(c))) return q;
  const order = shuffled(q.choices.map((_, i) => i), rng);
  return { ...q, choices: order.map((i) => q.choices[i]), answer: order.indexOf(q.answer), ...(q.choicesEn ? { choicesEn: order.map((i) => q.choicesEn![i]) } : {}) };
}
export const questionsOf = (p: ExamPart) => p.screens.flatMap((s) => s.qs);
export const markPart = (p: ExamPart, answers: Record<string, number>) => {
  const qs = questionsOf(p);
  return { key: p.key, correct: qs.filter((q) => answers[q.id] === q.answer).length, total: qs.length };
};
