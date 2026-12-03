// Original JLPT-format items: content/jlpt/n<level>-<part>.json (part = language | reading | listening).
//
// These are ORIGINAL items written for Japanese HQ in the official JLPT question formats, following
// the official descriptions of each question type (jlpt.jp, 大問のねらい). They were drafted with AI
// and are labelled that way wherever they appear; they are NOT official JLPT questions and are not
// taken from any JLPT publication. Listening scripts are read by the device's text-to-speech
// (synthetic voices), not recorded speakers; illustrations are replaced by a written scene.
import { z } from "zod";
import n1l from "../content/jlpt/n1-language.json" with { type: "json" };
import n1r from "../content/jlpt/n1-reading.json" with { type: "json" };
import n1h from "../content/jlpt/n1-listening.json" with { type: "json" };
import n2l from "../content/jlpt/n2-language.json" with { type: "json" };
import n2r from "../content/jlpt/n2-reading.json" with { type: "json" };
import n2h from "../content/jlpt/n2-listening.json" with { type: "json" };
import n3l from "../content/jlpt/n3-language.json" with { type: "json" };
import n3r from "../content/jlpt/n3-reading.json" with { type: "json" };
import n3h from "../content/jlpt/n3-listening.json" with { type: "json" };
import n4l from "../content/jlpt/n4-language.json" with { type: "json" };
import n4r from "../content/jlpt/n4-reading.json" with { type: "json" };
import n4h from "../content/jlpt/n4-listening.json" with { type: "json" };
import n5l from "../content/jlpt/n5-language.json" with { type: "json" };
import n5r from "../content/jlpt/n5-reading.json" with { type: "json" };
import n5h from "../content/jlpt/n5-listening.json" with { type: "json" };

// Question types by part, in the official order. (漢字読み, 表記, 文脈規定 and 文法形式の判断 are
// generated from the dictionary and the grammar curriculum instead: server/jlpt.ts.)
export const TYPES = {
  language: {
    formation: { jp: "語形成", label: "Word formation" },
    paraphrase: { jp: "言い換え類義", label: "Paraphrases" },
    usage: { jp: "用法", label: "Usage" },
    ordering: { jp: "文の組み立て", label: "Sentence composition" },
    textgrammar: { jp: "文章の文法", label: "Text grammar" },
  },
  reading: {
    short: { jp: "内容理解（短文）", label: "Comprehension (short passages)" },
    mid: { jp: "内容理解（中文）", label: "Comprehension (mid-size passages)" },
    long: { jp: "内容理解（長文）", label: "Comprehension (long passage)" },
    integrated: { jp: "統合理解", label: "Integrated comprehension" },
    thematic: { jp: "主張理解（長文）", label: "Thematic comprehension" },
    info: { jp: "情報検索", label: "Information retrieval" },
  },
  listening: {
    task: { jp: "課題理解", label: "Task-based comprehension" },
    point: { jp: "ポイント理解", label: "Comprehension of key points" },
    summary: { jp: "概要理解", label: "Comprehension of general outline" },
    utterance: { jp: "発話表現", label: "Verbal expressions" },
    quick: { jp: "即時応答", label: "Quick response" },
    integrated: { jp: "統合理解", label: "Integrated comprehension" },
  },
} as const;
export type Part = keyof typeof TYPES;
export const PARTS = Object.keys(TYPES) as Part[];
export const typeInfo = (part: Part, type: string) => (TYPES[part] as Record<string, { jp: string; label: string }>)[type];

const question = z.object({
  // As printed (listening: as spoken after the talk). __word__ marks an underlined word.
  q: z.string().min(1),
  choices: z.array(z.string().min(1)).min(3).max(4),
  answer: z.number().int().min(0).max(3),
  why: z.string().min(1),                     // English: why the answer is right (and the others not)
  spokenChoices: z.boolean().optional(),      // listening: choices are heard, not printed
}).refine((x) => x.answer < x.choices.length, "answer out of range")
  .refine((x) => new Set(x.choices).size === x.choices.length, "duplicate choices");

const line = z.object({ who: z.enum(["N", "M", "F"]), text: z.string().min(1) });
const item = z.object({
  id: z.string().regex(/^n[1-5]-[a-z]+-[a-z0-9-]+$/),
  type: z.string(),
  // Reading and 文章の文法: the text(s); 統合理解 has two (A, B).
  texts: z.array(z.object({ label: z.string().optional(), title: z.string().optional(), body: z.string().min(1) })).max(2).optional(),
  // Listening: printed in place of the illustration (発話表現, picture-based 課題理解).
  scene: z.string().optional(),
  intro: z.array(line).optional(),            // listening: read before the talk
  lines: z.array(line).optional(),            // listening: the talk
  questions: z.array(question).min(1),
});
const file = z.object({ level: z.number().int().min(1).max(5), part: z.enum(PARTS as [Part, ...Part[]]), items: z.array(item) });

export type Item = z.infer<typeof item> & { part: Part };
export type Line = z.infer<typeof line>;

const FILES = [n1l, n1r, n1h, n2l, n2r, n2h, n3l, n3r, n3h, n4l, n4r, n4h, n5l, n5r, n5h];

// Checks one content file; the content test runs this on every file.
export function parseContentFile(raw: unknown) {
  const f = file.parse(raw);
  for (const it of f.items) {
    if (!it.id.startsWith(`n${f.level}-`)) throw new Error(`${it.id}: id must start with n${f.level}-`);
    if (!typeInfo(f.part, it.type)) throw new Error(`${it.id}: unknown ${f.part} type "${it.type}"`);
    if (f.part === "reading" && !it.texts?.length) throw new Error(`${it.id}: reading items need texts`);
    if (f.part === "listening" && !it.lines?.length) throw new Error(`${it.id}: listening items need lines`);
  }
  return f;
}

let cache: Map<string, Item[]> | null = null;
export function contentItems(level: number, part: Part): Item[] {
  if (!cache) {
    cache = new Map();
    for (const raw of FILES) {
      const f = parseContentFile(raw);
      cache.set(`${f.level}:${f.part}`, f.items.map((x) => ({ ...x, part: f.part })));
    }
  }
  return cache.get(`${level}:${part}`) ?? [];
}

export const CONTENT_LABEL =
  "Original practice item written for Japanese HQ in the JLPT format (AI-drafted). Not from an official JLPT test or workbook.";
export const VOICE_LABEL = "Read by your device's text-to-speech (synthetic voices); the real test uses recorded speakers.";
