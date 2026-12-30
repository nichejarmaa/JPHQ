// The SSW1 automotive exam (自動車整備分野特定技能1号評価試験): word deck, true/false statements, practical
// tasks, generated scale readings and three mocks. Everything is written for Japanese HQ (AI-drafted,
// not checked by a mechanic); nothing is taken from the official samples.
import raw from "../../content/exams/auto.json" with { type: "json" };
import rawLessons from "../../content/exams/auto-lessons.json" with { type: "json" };
import type { Glossary } from "./annotate.ts";
import { WORDS } from "./autoWords.ts";
import { mixChoices, seeded, shuffled, type Choice, type ExamForm, type ExamQ, type Figure, type Screen, type ToolName } from "./types.ts";

export const TOPICS = {
  engine: "Engine", chassis: "Chassis", electric: "Electrical", service: "Inspection and repair", tools: "Tools and testers", materials: "Materials, fuels and oils",
} as const;
export type Topic = keyof typeof TOPICS;
export * from "./autoWords.ts";

export interface Statement { id: string; mock: number; topic: Topic; jp: string; en: string; answer: boolean; why: string; lesson: string }
interface TaskQ { id: string; jp: string; en: string; fig?: Figure; choices?: Choice[]; choicesEn?: string[]; answer?: number; gen?: Reading; why: string }
export interface Task { id: string; mock: number; title: string; en: string; lesson: string; questions: TaskQ[] }

const data = raw as unknown as Glossary & { statements: Statement[]; tasks: Task[] };
export const AUTO_GLOSSARY: Glossary = { terms: data.terms, readings: data.readings, free: data.free };
export const STATEMENTS = data.statements;
export const TASKS = data.tasks;
export const AUTO_MOCKS = [1, 2, 3];

// ---------- Lessons: the subject itself, for someone who has never worked on a car ----------

/** [[...]] in any text is Japanese, shown with its reading. The first quiz choice is the right one. */
export interface Lesson {
  id: string; title: string;
  fig: string; // its drawing: src/pages/exams/lessonFigures.tsx
  idea: string[];
  steps?: { title: string; list: string[] };
  parts: { jp: string; en: string; does: string; fails: string }[]; // in the order the drawing numbers them
  more?: { title: string; text: string[]; fig?: Figure; figText?: string };
  words: string[]; // deck word ids; every deck word belongs to one lesson
  quiz: { ask: string; choices: string[]; why: string }[];
}
/** In study order: each lesson relies only on the ones before it. */
export const LESSONS = rawLessons as unknown as Lesson[];
export const lessonNo = (id: string) => LESSONS.findIndex((l) => l.id === id) + 1;
export const quizKey = (lesson: string, i: number) => `les-${lesson}-${i + 1}`;
const learn = (id: string) => ({ to: `/exams/auto/lessons/${id}`, title: `Lesson ${lessonNo(id)} · ${LESSONS[lessonNo(id) - 1].title}` });

export function quizScreens(l: Lesson, rng: () => number): Screen[] {
  return l.quiz.map((q, i) => { const id = quizKey(l.id, i); return { id, cat: "quiz", qs: [mixChoices({ id, ask: q.ask, choices: q.choices, answer: 0, why: q.why }, rng)] }; });
}

/** Exam facts shown on the pages, read on `checked` from the pages in `sources`. */
export const AUTO_EXAM = {
  checked: "2026-12-30",
  written: { questions: 30, minutes: 60, need: 20 }, // 65%: 19.5 of 30
  practical: { questions: 9, minutes: 20, need: 6 }, // 60%: 5.4 of 9
  sources: [
    { label: "JASPA: about the exam (Japanese)", url: "https://www.jaspa.or.jp/mechanic/specific-skill/index.html" },
    { label: "Prometric: format and booking", url: "https://prometric-jp.com/en/ssw/test_list/archives/7" },
  ],
  samples: [
    { label: "Official written sample (PDF)", url: "https://www.jaspa.or.jp/Portals/0/resources/jaspahp/user/specific-skill/pdf/3_2024_Theory_test_questions001.pdf" },
    { label: "Official practical sample (PDF)", url: "https://www.jaspa.or.jp/Portals/0/resources/jaspahp/user/specific-skill/pdf/4_2024_Theory_test_questions001.pdf" },
  ],
};

/** Deck words written with kanji that a sentence uses, in the order they come. (Katakana terms already carry their English.) */
export function keyWords(jp: string): NonNullable<ExamQ["keys"]> {
  const stem = (w: string) => w.replace(/(?<=[ぁ-ん])[うくすつぬむるぐぶ]$/, "");
  return WORDS.filter((w) => /[㐀-鿿]/.test(w.jp)).map((w) => ({ w, at: jp.indexOf(stem(w.jp)) })).filter((x) => x.at >= 0)
    .filter((x, _, all) => !all.some((y) => y !== x && y.w.jp.length > x.w.jp.length && y.at <= x.at && y.at + stem(y.w.jp).length >= x.at + stem(x.w.jp).length)) // 冷却水, not also a word inside it
    .sort((a, b) => a.at - b.at).map(({ w }) => ({ jp: w.jp, reading: w.reading, en: w.en }));
}

export const statementScreen = (s: Statement): Screen => ({
  id: s.id, cat: s.topic, qs: [{ id: s.id, jp: s.jp, en: s.en, choices: ["○", "×"], choicesEn: ["True", "False"], answer: s.answer ? 0 : 1, why: s.why, keys: keyWords(s.jp), learn: learn(s.lesson) }],
});

// ---------- Scale readings and other generated picture questions ----------

export type Reading = "caliper" | "micrometer" | "dial" | "tester";
export const PICTURE_KINDS = {
  caliper: "Vernier caliper", micrometer: "Micrometer", dial: "Dial gauge", tester: "Circuit tester", nuts: "Wheel nut order",
  tool: "Tools by name", align: "Wheel alignment", wear: "Tyre wear", dipstick: "Oil level",
} as const;
export type PictureKind = keyof typeof PICTURE_KINDS;

const round = (x: number, d = 2) => Number(x.toFixed(d));
const pick = <T,>(list: readonly T[], rng: () => number) => list[Math.floor(rng() * list.length)];
const pair = (right: number, wrong: number, unit: string, rng: () => number, d = 2) => {
  const first = rng() < 0.5, show = (x: number) => `${x.toFixed(d)}${unit}`;
  return { choices: first ? [show(right), show(wrong)] : [show(wrong), show(right)], answer: first ? 0 : 1 };
};

/** A value to read off a scale, the picture of it, and a wrong reading of the kind people make. */
export function reading(kind: Reading, rng: () => number): { fig: Figure; choices: string[]; answer: number } {
  if (kind === "caliper") {
    const main = 3 + Math.floor(rng() * 50), step = 1 + Math.floor(rng() * 19); // vernier: 1-19 twentieths of a mm
    const other = pick([-6, -5, -4, 4, 5, 6].map((x) => step + x).filter((x) => x > 0 && x < 20), rng);
    const value = round(main + step / 20);
    return { fig: { f: "caliper", value }, ...pair(value, round(main + other / 20), "mm", rng) };
  }
  if (kind === "micrometer") {
    // Kept clear of the half-millimetre lines, where the thimble's edge makes any reading doubtful.
    const value = round(1 + Math.floor(rng() * 40) / 2 + (5 + Math.floor(rng() * 41)) / 100);
    return { fig: { f: "micrometer", value }, ...pair(value, round(value % 1 >= 0.5 ? value - 0.5 : value + 0.5), "mm", rng) }; // the missed half-millimetre line
  }
  if (kind === "dial") {
    const v = pick([7, 13, 18, 24, 32, 37, 41, 46, 54, 58, 63, 69, 72, 77, 83, 88, 94], rng);
    return { fig: { f: "dial", value: v / 100 }, ...pair(v / 100, (100 - v) / 100, "mm", rng) }; // counted the wrong way round
  }
  const v = (3 + Math.floor(rng() * 25)) / 2;
  return { fig: { f: "tester", value: v }, ...pair(v, v > 12 ? v - 1.5 : v + 1.5, "V", rng, 1) };
}

/** Wheel nut numbers clockwise from the top: across the wheel (right) or round it (wrong). */
export function nutOrder(n: 4 | 5, right: boolean, rng: () => number): number[] {
  const start = Math.floor(rng() * n), dir = rng() < 0.5 ? 1 : -1, out = Array<number>(n);
  const steps = !right ? [...Array(n).keys()] : n === 5 ? [0, 2, 4, 1, 3] : [0, 2, 1, 3];
  steps.forEach((s, i) => { out[(((start + dir * s) % n) + n) % n] = i + 1; });
  return out;
}

const READ_JP: Record<Reading, [string, string, string]> = {
  caliper: ["ノギスの目盛りの読みは、どれか。", "Which is the reading of the caliper?", "Read the whole millimetres on the main scale just left of the vernier's 0. Then find the vernier line that lines up with a line above it: each vernier division is 0.05 mm."],
  micrometer: ["マイクロメータの目盛りの読みは、どれか。", "Which is the reading of the micrometer?", "Read the last whole millimetre you can see above the line. Add 0.5 if a line below it comes after that. Then add the hundredths on the thimble."],
  dial: ["ダイヤル・ゲージの読みは、どれか。1目盛りは0.01mmである。", "Which is the reading of the dial gauge? One division is 0.01 mm.", "Count clockwise from 0. Each small division is 0.01 mm, so 10 on the dial is 0.10 mm."],
  tester: ["サーキット・テスタの電圧の読みは、どれか。", "Which is the voltage on the circuit tester?", "The numbers are volts, and each small division is 0.5 V."],
};
const TOOL_NAME: Record<ToolName, string> = {
  caliper: "ノギス", micrometer: "マイクロメータ", dial: "ダイヤル・ゲージ", feeler: "シックネス・ゲージ", torque: "トルク・レンチ", spanner: "スパナ", ring: "めがねレンチ",
  tyreGauge: "タイヤ・ゲージ", compression: "コンプレッション・ゲージ", hydrometer: "比重計", stand: "リジッド・ラック",
};
const meaning = (jp: string) => WORDS.find((w) => w.jp === jp)?.en ?? AUTO_GLOSSARY.terms[jp] ?? jp;

/** An endless picture question. Its id names the kind, so progress is kept per kind. */
export function pictureQuestion(kind: PictureKind, rng: () => number = Math.random): Screen {
  const make = (q: Omit<ExamQ, "id">, fig?: Figure): Screen => ({ id: kind, cat: kind, ...(fig ? { fig } : {}), qs: [mixChoices({ id: kind, ...q }, rng)] });
  switch (kind) {
    case "caliper": case "micrometer": case "dial": case "tester": {
      const { fig, choices, answer } = reading(kind, rng), [jp, en, why] = READ_JP[kind];
      return { id: kind, cat: kind, fig, qs: [{ id: kind, jp, en, choices, answer, why }] };
    }
    case "nuts": {
      const n = rng() < 0.7 ? 5 : 4;
      return make({ jp: "ホイール・ナットを締め付ける正しい順番は、どれか。", en: "Which is the right order for tightening the wheel nuts?", choices: [{ f: "nuts", order: nutOrder(n, true, rng) }, { f: "nuts", order: nutOrder(n, false, rng) }],
        choicesEn: ["Across the wheel each time", "Round the circle"], answer: 0, why: "Go across the wheel, not round it, so that the wheel sits flat. It doesn't matter which nut you start with." });
    }
    case "tool": {
      const [a, b] = shuffled(Object.keys(TOOL_NAME) as ToolName[], rng);
      return make({ jp: `${TOOL_NAME[a]}は、どれか。`, en: `Which one is the ${meaning(TOOL_NAME[a])}?`, choices: [{ f: "tool", name: a }, { f: "tool", name: b }],
        choicesEn: [meaning(TOOL_NAME[a]), meaning(TOOL_NAME[b])], answer: 0, why: `The other one is the ${meaning(TOOL_NAME[b])}, ${TOOL_NAME[b]}.` });
    }
    case "align": {
      const NAME = { camber: ["キャンバ", "camber"], toe: ["トーイン", "toe-in"], toeout: ["トーアウト", "toe-out"] } as const, SEE = { camber: "Tilted, seen from the front", toe: "Narrower at the front, seen from above", toeout: "Wider at the front, seen from above" };
      const [a, b] = shuffled(["camber", "toe", "toeout"] as const, rng);
      return make({ jp: `${NAME[a][0]}を表している図は、どれか。`, en: `Which picture shows ${NAME[a][1]}?`, choices: [{ f: "align", kind: a }, { f: "align", kind: b }], choicesEn: [SEE[a], SEE[b]], answer: 0,
        why: "Camber is the tilt seen from the front. Toe is seen from above: in means narrower at the front, out means wider." });
    }
    case "wear": {
      const at = rng() < 0.5 ? "center" as const : "edges" as const;
      return make({ jp: "図のようにタイヤが摩耗しているとき、考えられる原因は、どれか。", en: "What probably caused the tyre wear in the picture?", choices: ["空気圧が高すぎた。", "空気圧が低すぎた。"], choicesEn: ["The pressure was too high.", "The pressure was too low."],
        answer: at === "center" ? 0 : 1, why: "Too much pressure makes the tyre round, so the centre wears. With too little, it stands on its edges." }, { f: "wear", at });
    }
    case "dipstick": {
      const low = rng() < 0.5, level = round(low ? 0.06 + rng() * 0.16 : 0.42 + rng() * 0.32);
      return make({ jp: "オイル・レベル・ゲージが図の状態のとき、正しい判断は、どれか。", en: "The dipstick looks like this. Which judgement is right?", choices: ["オイルの量は正常である。", "オイルの補充が必要である。"], choicesEn: ["The oil level is normal.", "The oil needs topping up."],
        answer: low ? 1 : 0, why: "The oil must reach a point between L (low) and F (full)." }, { f: "dipstick", level });
    }
  }
}

export function taskScreens(t: Task, rng: () => number): Screen[] {
  return t.questions.map((q) => {
    const r = q.gen ? reading(q.gen, rng) : null;
    const full: ExamQ = { id: q.id, jp: q.jp, en: q.en, why: q.why, keys: keyWords([q.jp, ...(q.choices ?? []).filter((c) => typeof c === "string")].join("。")), learn: learn(t.lesson), choices: r?.choices ?? q.choices!, answer: r?.answer ?? q.answer!, ...(q.choicesEn ? { choicesEn: q.choicesEn } : {}) };
    return { id: q.id, cat: t.id, task: { jp: t.title, en: t.en }, ...(r ? { fig: r.fig } : q.fig ? { fig: q.fig } : {}), qs: [r ? full : mixChoices(full, rng)] };
  });
}

export function autoMock(mock: number, seed: number): ExamForm {
  const rng = seeded(seed);
  return {
    exam: "auto", mock, minutes: AUTO_EXAM.written.minutes + AUTO_EXAM.practical.minutes,
    parts: [
      { key: "written", label: "Written exam", jp: "学科試験", minutes: AUTO_EXAM.written.minutes, need: AUTO_EXAM.written.need, screens: shuffled(STATEMENTS.filter((s) => s.mock === mock), rng).map(statementScreen) },
      { key: "practical", label: "Practical exam", jp: "実技試験", minutes: AUTO_EXAM.practical.minutes, need: AUTO_EXAM.practical.need, screens: TASKS.filter((t) => t.mock === mock).flatMap((t) => taskScreens(t, rng)) },
    ],
  };
}

export const AUTO_LABEL = "Written for Japanese HQ with AI and not checked by a mechanic or a native speaker. These are not official exam questions.";
