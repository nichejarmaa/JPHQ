// What the keyboard does on a review card (src/pages/Review.tsx), and the meanings a typed answer is checked
// against. The typed answer only suggests a grade: the learner always gives it.
import { RATINGS } from "../../shared/model.ts";
import type { ReviewCard } from "./types.ts";

/** The English meanings of a kanji or word meaning card; null on every other card. */
export function cardMeanings(card: Pick<ReviewCard, "dimension" | "kanji" | "word">): string[] | null {
  if (card.dimension === "kanji_meaning" && card.kanji) return card.kanji.meanings;
  if (card.dimension === "vocab_meaning" && card.word) return card.word.word.sense.flatMap((s) => s.gloss.map((g) => g.text));
  return null;
}

/** Keys pressed in a box belong to its text. The meaning box is optional: while it's empty they still work the card. */
export const keysAreText = (box: { meaning: boolean; value: string } | null) => box !== null && !(box.meaning && !box.value.trim());

type Grade = (typeof RATINGS)[number]["value"];
/** "reveal" the answer, give a grade, or null: the key does nothing to the card. */
export function cardKey(key: string, s: { revealed: boolean; text: boolean; meaning: boolean; verdict: boolean | null }): "reveal" | Grade | null {
  if (!s.revealed) return key === "Enter" || (key === " " && !s.text) ? "reveal" : null;
  const r = RATINGS.find((x) => x.key === key);
  if (r) return r.value;
  return key === "Enter" || key === " " ? suggested(s) : null;
}

/** The grade that Enter and Space give once the answer shows. None after an unlisted meaning: it may be a good synonym. */
export const suggested = (s: { meaning: boolean; verdict: boolean | null }): Grade | null =>
  s.verdict !== false ? 3 : s.meaning ? null : 1;
