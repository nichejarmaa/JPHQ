// JFT-Basic (国際交流基金日本語基礎テスト): questions in its style, four sections, three mocks and a separate
// practice set. Everything is written for Japanese HQ (AI-drafted, not checked by a native speaker);
// the Japan Foundation's own samples are only linked. In the content the right choice comes first,
// and the choices are shuffled here.
import raw from "../../content/exams/jft.json" with { type: "json" };
import type { Glossary } from "./annotate.ts";
import { mixChoices, seeded, shuffled, type Doc, type ExamForm, type Line, type Screen } from "./types.ts";

export const JFT_SECTIONS = {
  vocab: { label: "Script and Vocabulary", sub: "Words, kanji readings and kanji in sentences" },
  expr: { label: "Conversation and Expression", sub: "Grammar and what people say in a situation" },
  listen: { label: "Listening Comprehension", sub: "Conversations, shops and announcements" },
  read: { label: "Reading Comprehension", sub: "Messages, notices and finding information" },
} as const;
export type JftSection = keyof typeof JFT_SECTIONS;
export const JFT_ORDER = Object.keys(JFT_SECTIONS) as JftSection[];
const ASK: Record<string, string> = {
  meaning: "Look at the picture and choose the right word.", usage: "Choose the word that fits best.",
  reading: "How do you read the underlined word? Choose the right hiragana.", kanji: "Choose the word in kanji that fits best.",
  grammar: "Read the conversation and choose what fits best.", expression: "Read the conversation and choose the expression that fits best.",
};

export interface JftItem { id: string; form: number; sec: JftSection; cat: string; intro?: string; pic?: string; sentence?: string; talk?: Line[]; audio?: Line[]; doc?: Doc; qs: { ask?: string; choices: string[]; why: string }[] }
const data = raw as unknown as { readings: Record<string, string>; items: JftItem[] };
export const JFT_ITEMS = data.items;
/** Readings, shown only after answering or when asked for: the test itself prints few or none. */
export const JFT_GLOSSARY: Glossary = { terms: {}, readings: data.readings };
export const JFT_DAYS: Glossary = { terms: {}, readings: { 月: "げつ", 火: "か", 水: "すい", 木: "もく", 金: "きん", 土: "ど", 日: "にち" } };
/** A table cell that starts with days of the week (月・木, 水　19:00): there 月 is げつ, not つき. */
export const dayCell = (c: string) => /^[月火水木金土日]([・～　]|$)/.test(c);
export const JFT_MOCKS = [1, 2, 3];
export const PRACTICE_FORM = 0;

export const JFT_EXAM = {
  checked: "2026-12-30", minutes: 60, pass: 200, min: 10, max: 250,
  levels: [{ from: 200, label: "A2.2" }, { from: 175, label: "A2.1" }, { from: 145, label: "A1" }],
  sources: [
    { label: "About the test", url: "https://www.jpf.go.jp/jft-basic/e/about/index.html" },
    { label: "Questions and answers", url: "https://www.jpf.go.jp/jft-basic/e/faq/index.html" },
  ],
  sample: "https://www.jpf.go.jp/jft-basic/sample/q01.html",
};

export function jftScreen(x: JftItem, rng: () => number): Screen {
  const { id, cat, intro, pic, sentence, talk, audio, doc } = x;
  return {
    id, cat, ...(intro ? { intro } : {}), ...(pic ? { pic } : {}), ...(sentence ? { sentence } : {}), ...(talk ? { talk } : {}), ...(audio ? { audio } : {}), ...(doc ? { doc } : {}),
    qs: x.qs.map((q, i) => mixChoices({ id: x.qs.length > 1 ? `${id}-${i + 1}` : id, ask: q.ask ?? ASK[cat], choices: q.choices, answer: 0, why: q.why }, rng)),
  };
}
export const jftItems = (form: number, sec?: JftSection) => JFT_ITEMS.filter((x) => x.form === form && (!sec || x.sec === sec));

/** One clock for everything, free movement inside a section except in Listening, as in the real test. */
export function jftMock(mock: number, seed: number): ExamForm {
  const rng = seeded(seed);
  return {
    exam: "jft", mock, minutes: JFT_EXAM.minutes,
    parts: JFT_ORDER.map((sec) => {
      const list = jftItems(mock, sec), cats = [...new Set(list.map((x) => x.cat))]; // question types stay together, mixed inside
      return { key: sec, label: JFT_SECTIONS[sec].label, ...(sec === "listen" ? { forward: true } : {}), screens: cats.flatMap((c) => shuffled(list.filter((x) => x.cat === c), rng)).map((x) => jftScreen(x, rng)) };
    }),
  };
}

/** A rough guess at the 10-250 score: a straight line from none to all right. The real test equates scores in a way it doesn't publish. */
export function jftEstimate(correct: number, total: number) {
  const score = Math.round(JFT_EXAM.min + (JFT_EXAM.max - JFT_EXAM.min) * (total ? correct / total : 0));
  return { score, level: JFT_EXAM.levels.find((l) => score >= l.from)?.label ?? null, passed: score >= JFT_EXAM.pass };
}
export const JFT_LABEL = "Written for Japanese HQ in the style of JFT-Basic, with AI, and not checked by a native speaker. These are not official questions.";
