// The built-in reading library: original texts for N5 to N2, in order from easiest to hardest
// (content/reading/n<level>.json). They ship with the app and aren't rows in the learner's own
// library. Written with AI and labelled so. Every reading is part of the text, checked in a second pass.
//
// The only thing stored (and synced) is that a text was read: a settings row "reader.read:<id>".
import type { DB } from "./core/db.ts";
import { json } from "./core/db.ts";
import { HttpError } from "./srs.ts";
import { analyze } from "./reader.ts";
import { parseMarked } from "../shared/markedText.ts";
import n5 from "../content/reading/n5.json" with { type: "json" };
import n4 from "../content/reading/n4.json" with { type: "json" };
import n3 from "../content/reading/n3.json" with { type: "json" };
import n2 from "../content/reading/n2.json" with { type: "json" };

export interface GradedText {
  id: string; title: string; en: string; about: string; kind: string; topic: string;
  tr?: string[]; // English for each paragraph of the body (N5 and N4), AI-written like the text
  body: string; // with readings in brackets: 今日[きょう]は…
}
export const GRADED: Record<number, GradedText[]> = { 5: n5, 4: n4, 3: n3, 2: n2 };
export const GRADED_LEVELS = [5, 4, 3, 2];
const BY_ID = new Map(GRADED_LEVELS.flatMap((level) => GRADED[level].map((t, i) => [t.id, { ...t, level, n: i + 1 }] as const)));

const READ = "reader.read:";
function readDates(db: DB): Map<string, number> {
  const rows = db.prepare(`SELECT key, value FROM settings WHERE key LIKE '${READ}%'`).all() as { key: string; value: string }[];
  return new Map(rows.flatMap((r) => { const at = json<number | null>(r.value); return at ? [[r.key.slice(READ.length), at] as const] : []; }));
}

// The title in pieces, with furigana.
function ruby(marked: string): { text: string; rt?: string }[] {
  const { text, runs } = parseMarked(marked);
  const out: { text: string; rt?: string }[] = [];
  let at = 0;
  for (const r of runs) { if (r.start > at) out.push({ text: text.slice(at, r.start) }); out.push({ text: text.slice(r.start, r.end), rt: r.rt }); at = r.end; }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
const card = (t: GradedText & { level: number; n: number }, read: Map<string, number>) => {
  const { text } = parseMarked(t.body);
  return { id: t.id, level: t.level, n: t.n, title: parseMarked(t.title).text, titleRuby: ruby(t.title), en: t.en, about: t.about, kind: t.kind, topic: t.topic,
    length: [...text.replace(/\s/g, "")].length, readAt: read.get(t.id) ?? null };
};

export function listGraded(db: DB, level: number) {
  if (!GRADED[level]) throw new HttpError(404, "No graded texts for that level");
  const read = readDates(db);
  return {
    level, texts: GRADED[level].map((t) => card(BY_ID.get(t.id)!, read)),
    levels: GRADED_LEVELS.map((l) => ({ level: l, total: GRADED[l].length, read: GRADED[l].filter((t) => read.has(t.id)).length })),
  };
}

export async function gradedText(db: DB, id: string) {
  const t = BY_ID.get(id);
  if (!t) throw new HttpError(404, "No such text");
  const { text, runs } = parseMarked(t.body);
  const near = GRADED[t.level][t.n]; // n counts from 1, so this is the next one
  return { ...card(t, readDates(db)), body: text, tr: t.tr ?? null, next: near ? { id: near.id, en: near.en, titleRuby: ruby(near.title) } : null, total: GRADED[t.level].length, ...(await analyze(db, text, runs)) };
}

export function setRead(db: DB, id: string, read: boolean, now = Date.now()) {
  if (!BY_ID.has(id)) throw new HttpError(404, "No such text");
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(READ + id, JSON.stringify(read ? now : null));
  return { readAt: read ? now : null };
}
