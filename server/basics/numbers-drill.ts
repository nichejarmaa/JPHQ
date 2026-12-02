// Numbers, dates, times and counters drill. Three modes:
//   read   — see the written form (digits or kanji numerals) → type the reading in kana
//   listen — hear the reading (synthetic voice, played by the client) → type the number
//   kana   — see the reading in kana → type the number
import { toHiragana } from "wanakana";
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { kataToHira } from "../reader.ts";
import {
  CATEGORY_LABEL, COUNTERS, NUMBER_CATEGORIES, itemDigits, itemHint, itemReading, itemWritten, parseDigits, pickItem,
  type Counter, type NumberCategory, type NumberItem,
} from "./numbers.ts";
import { logPractice, rng } from "./log.ts";

export type NumbersMode = "read" | "listen" | "kana";
export const NUMBER_MODES: NumbersMode[] = ["read", "listen", "kana"];

// Weekdays have no number to type, so they're only asked in "read" mode.
export const categoriesFor = (mode: NumbersMode) => NUMBER_CATEGORIES.filter((c) => mode === "read" || c !== "date:weekday");

export function numbersQuestion(o: { seed?: number; mode?: NumbersMode; categories?: NumberCategory[] } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const mode = o.mode ?? "read";
  const allowed = categoriesFor(mode);
  const cats = o.categories?.length ? o.categories.filter((c) => allowed.includes(c)) : allowed;
  if (!cats.length) throw new HttpError(400, "No category fits this mode");
  const category = cats[Math.floor(rand() * cats.length)];
  const item = pickItem(category, rand);
  const r = itemReading(item);
  const kanji = category.startsWith("number:") ? rand() < 0.25 : false;
  const counter = category.startsWith("counter:") ? (category.slice(8) as Counter) : null;
  return {
    seed, mode, category, label: CATEGORY_LABEL[category], item,
    counterUse: counter ? COUNTERS[counter].use : null,
    // Only what the mode shows: the written form for read, the kana for kana mode; listening gets
    // the text to speak (the client plays it and hides it).
    written: mode === "read" ? itemWritten(item, kanji) : null,
    kana: mode === "kana" ? r.main : null,
    speak: mode === "listen" ? r.main : null,
    hint: mode === "read" ? null : itemHint(item),
    answerType: mode === "read" ? "kana" : "digits",
  };
}

const normKana = (s: string) => kataToHira(toHiragana(s.normalize("NFKC").replace(/[\s　、,。]/g, ""), { passRomaji: false }));

export function answerNumbers(db: DB, a: { item: NumberItem; mode: NumbersMode; answer: string; ms?: number }) {
  let r;
  try { r = itemReading(a.item); } catch (e) { throw new HttpError(400, (e as Error).message); }
  let correct: boolean;
  if (a.mode === "read") correct = r.accepted.includes(normKana(a.answer));
  else {
    const p = parseDigits(a.answer, a.item.category === "time:clock");
    correct = !!p && p.n === a.item.n && (a.item.category !== "time:clock" || (p.m ?? 0) === (a.item.m ?? 0));
  }
  const expected = a.mode === "read" ? r.main : itemDigits(a.item);
  logPractice(db, { drill: "numbers", key: a.item.category, correct, answer: a.answer.slice(0, 100), expected, ms: a.ms });
  return {
    correct, expected, reading: r.main, accepted: r.accepted, notes: r.notes,
    written: itemWritten(a.item), digits: itemDigits(a.item),
  };
}
