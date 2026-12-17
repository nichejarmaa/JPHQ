// Types and constants shared by the server, the client and the MCP server.

// Each learnable skill is tracked on its own FSRS card. Knowing one never marks another as known.
// Word-first design: words carry meaning + reading by default; kanji carry only their meaning by
// default (so you recognise them inside words). Every other skill is opt-in per item.
export const DIMENSIONS = {
  kanji_meaning: { kind: "kanji", label: "Meaning", prompt: "What does this kanji mean?", order: 0, defaultOn: true },
  kanji_onyomi: { kind: "kanji", label: "On'yomi", prompt: "On'yomi (音読み)?", order: 1, defaultOn: false },
  kanji_kunyomi: { kind: "kanji", label: "Kun'yomi", prompt: "Kun'yomi (訓読み)?", order: 2, defaultOn: false },
  kanji_writing: { kind: "kanji", label: "Writing", prompt: "Write this kanji", order: 3, defaultOn: false },
  vocab_meaning: { kind: "vocab", label: "Meaning", prompt: "What does this word mean?", order: 0, defaultOn: true },
  vocab_reading: { kind: "vocab", label: "Reading", prompt: "How is this word read?", order: 1, defaultOn: true },
  vocab_recall: { kind: "vocab", label: "Recall", prompt: "Which Japanese word is this?", order: 2, defaultOn: false },
  vocab_listening: { kind: "vocab", label: "Listening", prompt: "What did you hear?", order: 3, defaultOn: false },
  vocab_cloze: { kind: "vocab", label: "Fill the blank", prompt: "Which word fits?", order: 4, defaultOn: false },
  vocab_context: { kind: "vocab", label: "In a sentence", prompt: "What does the highlighted word mean here?", order: 5, defaultOn: false },
  grammar_meaning: { kind: "grammar", label: "Meaning", prompt: "What does the highlighted grammar express?", order: 0, defaultOn: true },
  kana_reading: { kind: "kana", label: "Reading", prompt: "How is this read?", order: 0, defaultOn: true },
  kana_listening: { kind: "kana", label: "Listening", prompt: "Which kana did you hear?", order: 1, defaultOn: true },
  convo_answer: { kind: "convo", label: "Answer", prompt: "Answer the question", order: 0, defaultOn: true },
  radical_meaning: { kind: "radical", label: "Meaning", prompt: "What does this part mean?", order: 0, defaultOn: true },
  // Cards you write yourself (server/custom.ts): front → back, optionally back → front, or cloze.
  note_front: { kind: "note", label: "Front", prompt: "Front", order: 0, defaultOn: true },
  note_back: { kind: "note", label: "Reverse", prompt: "Back", order: 1, defaultOn: false },
  note_cloze: { kind: "note", label: "Cloze", prompt: "Fill in the blank", order: 2, defaultOn: false },
} as const;

export type Dimension = keyof typeof DIMENSIONS;
export const ITEM_KINDS = ["kanji", "vocab", "grammar", "kana", "convo", "radical", "note"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
// What a review or study session can be narrowed to: one kind, or kana of one script.
export const SECTIONS = [...ITEM_KINDS, "hiragana", "katakana"] as const;
export type Section = (typeof SECTIONS)[number];

// Dimensions that are introduced only after the item's meaning card has been seen once.
export const AFTER_MEANING: Dimension[] = [
  "kanji_onyomi", "kanji_kunyomi", "kanji_writing", "vocab_reading", "vocab_recall", "vocab_listening", "vocab_cloze", "vocab_context",
  "kana_listening",
];
// The first card of each item kind; the others wait until it has been seen once.
export const MEANING_DIMENSIONS: Dimension[] = ["kanji_meaning", "vocab_meaning", "grammar_meaning", "kana_reading", "convo_answer", "radical_meaning", "note_front", "note_cloze"];

export function dimensionsFor(kind: ItemKind): Dimension[] {
  return (Object.keys(DIMENSIONS) as Dimension[])
    .filter((d) => DIMENSIONS[d].kind === kind)
    .sort((a, b) => DIMENSIONS[a].order - DIMENSIONS[b].order);
}

// How well a dimension is known, derived from its card. 'known' means the learner marked it
// as already known (no reviews), which is kept distinct from FSRS-earned maturity.
export type Mastery = "none" | "new" | "learning" | "young" | "mature" | "known" | "suspended";
export const MATURE_STABILITY_DAYS = 21;

// Target retention choices: the chance of still remembering a card when it comes due. Higher
// means shorter intervals and more reviews. 0.9 is the default (and what reviews without one used).
export const RETENTIONS = [0.8, 0.85, 0.9, 0.95] as const;
export const DEFAULT_RETENTION = 0.9;

export const RATINGS = [
  { value: 1, label: "Again", key: "1" },
  { value: 2, label: "Hard", key: "2" },
  { value: 3, label: "Good", key: "3" },
  { value: 4, label: "Easy", key: "4" },
] as const;

export interface KanjiData {
  meanings: string[];
  on: string[];
  kun: string[];
  nanori: string[];
}

export interface KanjiSummary {
  literal: string;
  meanings: string[];
  on: string[];
  kun: string[];
  strokes: number | null;
  grade: number | null;
  freq: number | null;
  jlptOld: number | null;
  mastery: Partial<Record<Dimension, Mastery>>;
}

export interface Gloss {
  text: string;
}
export interface Example {
  source: { type: string; value: string };
  text: string;
  sentences: { lang: string; text: string }[];
}
export interface Sense {
  partOfSpeech: string[];
  appliesToKanji: string[];
  appliesToKana: string[];
  misc: string[];
  info: string[];
  field: string[];
  dialect: string[];
  gloss: Gloss[];
  examples?: Example[];
}
export interface JmdictWord {
  id: string;
  kanji: { common: boolean; text: string; tags: string[] }[];
  kana: { common: boolean; text: string; tags: string[]; appliesToKanji: string[] }[];
  sense: Sense[];
}

export interface WordSummary {
  id: number;
  text: string;          // headword (first kanji form, else first kana)
  reading: string;
  common: boolean;
  gloss: string;         // first senses, joined
  mastery?: Partial<Record<Dimension, Mastery>>;
}

export type GraphNodeKind = "kanji" | "component" | "word";
export interface GraphNode {
  id: string;            // 'k:火', 'c:⺅', 'w:1193910'
  kind: GraphNodeKind;
  label: string;
  meaning?: string;
  freq?: number | null;
  mastery?: Mastery;           // meaning mastery (fill)
  readingMastery?: Mastery;    // best of on/kun mastery (ring)
}
export type GraphEdgeKind = "element" | "compound" | "in_word";
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  label?: string;
}
export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface ReviewSubmission {
  id: string;            // UUID generated on the device; makes sync idempotent
  cardId: number;
  rating: 1 | 2 | 3 | 4;
  reviewedAt: number;    // epoch ms on the device
  durationMs?: number;
  mode?: "scheduled" | "practice";
}

// Words whose meaning or reading does not come from their kanji, according to JMdict tags.
export const NON_COMPOSITIONAL_TAGS: Record<string, string> = {
  ateji: "Ateji: the kanji were chosen for their sound, so their meanings don't explain the word.",
  gikun: "Jukujikun/gikun: the reading belongs to the whole word, not to the individual kanji.",
};
