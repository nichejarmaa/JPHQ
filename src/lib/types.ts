// Response types are derived from the server functions so client and server can't drift apart.
import type { kanjiDetail, recommend, listKanji } from "../../server/kanji.ts";
import type { dashboard } from "../../server/stats.ts";
import type { wordDetail } from "../../server/dict.ts";
import type { nextWords, coverage } from "../../server/learn.ts";
import type { grammarCardContent, grammarDetail, listGrammar } from "../../server/grammar.ts";
import type { ConvoView } from "../../server/convo.ts";
import type { listRadicals, radicalCardContent, radicalDetail } from "../../server/radicals.ts";
import type { Parts } from "../../server/basics/lookalike.ts";
import type { Dimension, ItemKind, KanjiSummary, WordSummary, Mastery } from "../../shared/model.ts";

export type KanjiDetail = NonNullable<ReturnType<typeof kanjiDetail>>;
export type Recommendation = ReturnType<typeof recommend>[number];
export type KanjiList = ReturnType<typeof listKanji>;
export type Dashboard = ReturnType<typeof dashboard> & {
  recommended: Recommendation[];
  queue: { dueTotal: number; newAvailable: number };
  due: Record<"kana" | "vocab" | "kanji" | "grammar", number>; // per quick-study area
  path: PathWord[];
  coverage: Coverage;
};
export type PathWord = ReturnType<typeof nextWords>[number];
export type Coverage = ReturnType<typeof coverage>;
export type GrammarListItem = ReturnType<typeof listGrammar>[number];
export type GrammarDetail = NonNullable<ReturnType<typeof grammarDetail>>;
export type GrammarCard = NonNullable<ReturnType<typeof grammarCardContent>>;
export type RadicalCard = NonNullable<ReturnType<typeof radicalCardContent>>;
export type RadicalListItem = ReturnType<typeof listRadicals>[number];
export type RadicalDetail = NonNullable<ReturnType<typeof radicalDetail>>;

export interface CardInfo { id: number; dimension: Dimension; status: string; mastery: Mastery; dueAt: number }

export type WordDetail = ReturnType<typeof wordDetail>;

export interface ReviewCard {
  id: number;
  dimension: Dimension;
  kind: ItemKind;
  ref: string;
  state: number;
  dueAt: number;
  intervals?: Record<number, number>;
  kanji?: {
    literal: string; meanings: string[]; on: string[]; kun: string[]; strokes: number | null;
    elements: ({ literal: string; component: true } | KanjiSummary)[]; notes: string; words: WordSummary[];
    readings: KanjiDetail["readings"]; strokePaths: string[] | null; lookalikes: { literal: string; meanings: string[] }[];
    parts: Parts | null;
  };
  radical?: RadicalCard;
  word?: WordDetail;
  grammar?: GrammarCard;
  convo?: ConvoView;
}

export interface Queue { cards: ReviewCard[]; dueTotal: number; newAvailable: number; reviewLimitReached: boolean; unavailable?: number }
