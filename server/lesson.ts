// Quick study: a Review session for one area (kana, words, kanji, grammar) that you can start any
// time. Due cards of that kind come first, then new ones; when no new card is waiting it adds the
// next batch itself (the next kana row, the next words on the path, the next kanji or grammar
// points), like a teacher picking what's next. Asking for a session is asking for more, so its new
// cards don't wait for today's new-card allowance.
import type { DB } from "./core/db.ts";
import type { ItemKind } from "../shared/model.ts";
import { addItem, queue } from "./srs.ts";
import { STUDYABLE, studyKana } from "./kana.ts";
import { addNextWords, studyKanji } from "./learn.ts";
import { recommend } from "./kanji.ts";

export const LESSON_AREAS = ["kana", "vocab", "kanji", "grammar"] as const;
export type LessonArea = (typeof LESSON_AREAS)[number];
const NEW_PER_LESSON = 10;

// The Kana page's suggested order: hiragana basic, voiced, combinations, then katakana the same way, then extended.
const KANA_ORDER = (["hiragana", "katakana"] as const).flatMap((script) =>
  (["basic", "voiced", "combo", "extended"] as const).map((group) => STUDYABLE.filter((k) => k.group === group && k.script === script)));

function studying(db: DB, kind: ItemKind): Set<string> {
  return new Set((db.prepare(`SELECT ref FROM items WHERE kind = ?`).all(kind) as { ref: string }[]).map((r) => r.ref));
}

// Adds the next batch for an area; returns what was added, in words, or null when there's nothing left.
function addNext(db: DB, area: LessonArea): string | null {
  if (area === "kana") {
    const have = studying(db, "kana");
    for (const list of KANA_ORDER) {
      const row = list.find((k) => !have.has(k.kana))?.row;
      if (row === undefined) continue;
      const kana = list.filter((k) => k.row === row && !have.has(k.kana)).map((k) => k.kana);
      studyKana(db, kana);
      return kana.join(" ");
    }
    return null;
  }
  if (area === "vocab") {
    const { words } = addNextWords(db, 5);
    return words.length ? words.join("、") : null;
  }
  if (area === "kanji") {
    const next = recommend(db, 3).map((k) => k.literal);
    next.forEach((k) => studyKanji(db, k));
    return next.length ? next.join(" ") : null;
  }
  const have = studying(db, "grammar");
  const next = (db.prepare(`SELECT id, json_extract(data, '$.pattern') pattern FROM grammar_points ORDER BY level DESC, json_extract(data, '$.order'), id`)
    .all() as { id: string; pattern: string }[]).filter((g) => !have.has(g.id)).slice(0, 2);
  next.forEach((g) => addItem(db, "grammar", g.id));
  return next.length ? next.map((g) => g.pattern).join("、") : null;
}

export function lesson(db: DB, area: LessonArea | "all", now = Date.now()) {
  if (area === "all") return mixedLesson(db, now);
  const waiting = queue(db, { kind: area, limit: 0, newLimit: NEW_PER_LESSON, now }).newAvailable;
  const added = waiting ? null : addNext(db, area);
  return { ...queue(db, { kind: area, limit: 100, newLimit: NEW_PER_LESSON, now }), added };
}

// Everything: what's due anywhere, then a few new cards from each area, each area topped up with its
// next batch when it has nothing new waiting.
const NEW_PER_AREA = 3;
function mixedLesson(db: DB, now: number) {
  const added: string[] = [];
  const fresh = LESSON_AREAS.flatMap((area) => {
    if (!queue(db, { kind: area, limit: 0, newLimit: NEW_PER_AREA, now }).newAvailable) {
      const a = addNext(db, area);
      if (a) added.push(a);
    }
    return queue(db, { kind: area, limit: 100, newLimit: NEW_PER_AREA, now }).cards.filter((c) => c.state === 0);
  });
  for (let i = fresh.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [fresh[i], fresh[j]] = [fresh[j], fresh[i]]; }
  const due = queue(db, { limit: 100, newLimit: 0, now });
  return { ...due, cards: [...due.cards, ...fresh], newAvailable: fresh.length, added: added.length ? added.join(" · ") : null };
}
