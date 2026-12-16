// Radicals (部首) as things to learn: the meaning parts common kanji are built from (氵 water in
// 海 池 泳). Which part of a kanji carries its meaning comes from server/kanjiMeaning.ts (the
// classical radical, when it is one of the kanji's parts and not its sound part).
//
// A radical is studied like anything else (an item of kind 'radical' with one meaning card), but
// only when you choose to: nothing adds radicals on its own. Radicals you know steer the word path
// (server/learn.ts): among the next words you'd meet soon anyway, the ones whose new kanji are
// built on radicals you know come first.
import { json, type DB } from "./core/db.ts";
import { displayPart as display, meaningPart, radicalName } from "./kanjiMeaning.ts";
import { addItem, masteryMap } from "./srs.ts";
import { kanjiSummaries } from "./kanji.ts";
import type { Dimension, Mastery } from "../shared/model.ts";

export interface Radical {
  radical: string;   // the Kangxi radical (水)
  form: string;      // how it usually appears inside kanji (氵)
  forms: string[];   // every form seen, most common first
  name: string;      // what it means as a meaning part
  kanji: string[];   // common kanji that carry their meaning with it, most frequent first
}

interface Index { list: Radical[]; byRadical: Map<string, Radical>; ofKanji: Map<string, { radical: string; form: string }> }
const cache = new WeakMap<DB, Index>();

// Common enough to list a radical for: kanji in newspapers, taught in school or on the old JLPT.
const COMMON = `(k.freq IS NOT NULL OR k.grade IS NOT NULL OR k.jlpt_old IS NOT NULL)`;

export function radicalIndex(db: DB): Index {
  const hit = cache.get(db);
  if (hit) return hit;
  const rows = db.prepare(
    `SELECT k.literal, k.freq, ${COMMON} common,
       (SELECT component FROM kanji_components WHERE kanji = k.literal AND role = 'classical_radical') radical,
       (SELECT group_concat(component, '') FROM kanji_components WHERE kanji = k.literal AND role = 'element') parts,
       (SELECT json_group_array(component) FROM kanji_components WHERE kanji = k.literal AND role = 'phonetic') sound
     FROM kanji k ORDER BY k.freq IS NULL, k.freq, k.literal`,
  ).all() as { literal: string; freq: number | null; common: number; radical: string | null; parts: string | null; sound: string }[];

  const ofKanji = new Map<string, { radical: string; form: string }>();
  const acc = new Map<string, { kanji: string[]; forms: Map<string, number> }>();
  const none: string[] = [];
  for (const r of rows) {
    if (!r.radical || !radicalName(r.radical)) continue;
    const parts = [...(r.parts ?? "")].filter((p) => p !== r.literal);
    const sound = json<string[] | null>(r.sound) ?? none;
    // The radical counts as the meaning part when the kanji is the radical itself, or is a sound
    // + meaning compound (海 = 氵 + 毎), or is put together from a few parts (休 = 亻 + 木). Kanji
    // that are a jumble of strokes with a radical assigned by convention (来 under 木) don't count.
    const raw = r.literal === r.radical ? r.literal : meaningPart(r.radical, parts, sound);
    if (!raw || (r.literal !== r.radical && !sound.length && parts.length > 3)) continue;
    const form = display(raw);
    ofKanji.set(r.literal, { radical: r.radical, form });
    if (!r.common) continue;
    const a = acc.get(r.radical) ?? { kanji: [] as string[], forms: new Map<string, number>() };
    a.kanji.push(r.literal);
    // The radical written alone (木 as a kanji) says nothing about how it looks inside others.
    if (r.literal !== r.radical) a.forms.set(form, (a.forms.get(form) ?? 0) + 1);
    acc.set(r.radical, a);
  }
  const list = [...acc.entries()]
    .filter(([, a]) => a.kanji.length >= 2)
    .map(([radical, a]) => {
      const forms = [...a.forms.entries()].sort((x, y) => y[1] - x[1]).map(([f]) => f);
      return { radical, form: forms[0] ?? radical, forms: forms.length ? forms : [radical], name: radicalName(radical)!, kanji: a.kanji };
    })
    .sort((a, b) => b.kanji.length - a.kanji.length || a.radical.localeCompare(b.radical));
  const index = { list, byRadical: new Map(list.map((r) => [r.radical, r])), ofKanji };
  cache.set(db, index);
  return index;
}

export const radicalExists = (db: DB, radical: string) => radicalIndex(db).byRadical.has(radical);

// Radicals you know: ones you've studied (seen at least once, or marked known), and ones that are
// themselves a kanji you've studied (know 金 and you'll spot it in 銀).
export function knownRadicals(db: DB): Set<string> {
  const seen = (kind: string, dimension: string) => (db.prepare(
    `SELECT i.ref FROM items i JOIN cards c ON c.item_id = i.id
     WHERE i.kind = ? AND c.dimension = ? AND c.status != 'suspended' AND (c.state != 0 OR c.status = 'known')`,
  ).all(kind, dimension) as { ref: string }[]).map((r) => r.ref);
  const out = new Set(seen("radical", "radical_meaning"));
  const kanji = new Set(seen("kanji", "kanji_meaning"));
  for (const r of radicalIndex(db).list) if ([r.radical, ...r.forms].some((f) => kanji.has(f))) out.add(r.radical);
  return out;
}

// The radical list with your progress on each.
export function listRadicals(db: DB) {
  const { list } = radicalIndex(db);
  const mastery = masteryMap(db, "radical", list.map((r) => r.radical));
  const known = knownRadicals(db);
  const studiedKanji = new Set((db.prepare(`SELECT ref FROM items WHERE kind = 'kanji'`).all() as { ref: string }[]).map((r) => r.ref));
  return list.map((r) => ({
    radical: r.radical, form: r.form, forms: r.forms, name: r.name, count: r.kanji.length,
    mastery: mastery.get(r.radical)?.radical_meaning ?? ("none" as const),
    known: known.has(r.radical),
    yourKanji: r.kanji.filter((k) => studiedKanji.has(k)).length,
  }));
}

export function radicalDetail(db: DB, radical: string) {
  const r = radicalIndex(db).byRadical.get(radical);
  if (!r) return null;
  const cards = db.prepare(
    `SELECT c.id, c.dimension, c.status, c.state, c.fsrs, c.due_at dueAt FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = 'radical' AND i.ref = ?`,
  ).all(radical) as { id: number; dimension: Dimension; status: string; dueAt: number }[];
  const mastery = masteryMap(db, "radical", [radical]).get(radical) ?? {};
  return {
    ...r, kanji: kanjiSummaries(db, r.kanji.slice(0, 60)), total: r.kanji.length, known: knownRadicals(db).has(radical),
    cards: cards.map((c) => ({ id: c.id, dimension: c.dimension, status: c.status, dueAt: c.dueAt, mastery: (mastery[c.dimension] ?? "new") as Mastery })),
    notes: (db.prepare(`SELECT notes FROM items WHERE kind = 'radical' AND ref = ?`).get(radical) as { notes: string } | undefined)?.notes ?? "",
  };
}

// What a radical's review card shows: the part, its name, and common kanji built on it.
export function radicalCardContent(db: DB, radical: string) {
  const r = radicalIndex(db).byRadical.get(radical);
  if (!r) return null;
  return { radical: r.radical, form: r.form, forms: r.forms, name: r.name, examples: kanjiSummaries(db, r.kanji.slice(0, 6)) };
}

// The next radicals worth learning: the ones the most common kanji are built on.
export function studyNextRadicals(db: DB, count: number) {
  const studied = new Set((db.prepare(`SELECT ref FROM items WHERE kind = 'radical'`).all() as { ref: string }[]).map((r) => r.ref));
  const next = radicalIndex(db).list.filter((r) => !studied.has(r.radical)).slice(0, count);
  const now = Date.now();
  next.forEach((r, i) => addItem(db, "radical", r.radical, { now: now + i * 10 }));
  return next.map((r) => r.form);
}

// For each new kanji (not yet on your list) in a word: the radical it's built on, if you know it.
// A word "fits" when it brings new kanji and every one of them is built on a radical you know.
export function radicalFit(db: DB, newKanji: string[], known: Set<string>) {
  const { ofKanji, byRadical } = radicalIndex(db);
  const parts = newKanji.map((k) => {
    const p = ofKanji.get(k);
    return p && known.has(p.radical) ? { kanji: k, form: p.form, name: byRadical.get(p.radical)?.name ?? radicalNameOr(p.radical) } : null;
  });
  return { fits: parts.length > 0 && parts.every(Boolean), radicals: parts.filter((p) => p !== null) };
}
const radicalNameOr = (r: string) => radicalName(r) ?? r;
