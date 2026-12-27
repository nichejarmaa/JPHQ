// Which practice and mock questions you have already seen, so a new test uses unseen ones first and
// can say how many are repeats. Tests themselves stay on the device they were taken on, so each test
// also leaves one small settings row, "jlpt.seen:<random id>" = { at, keys }, which syncs like any
// other setting. A mock's row grows as its sections start: a section never opened wasn't seen.
import { json, type DB } from "./core/db.ts";

const PREFIX = "jlpt.seen:";
export interface Seen { n: number; last: number }
/** A question's identity: the whole item for passages and talks, the word (per question type) or the
 *  grammar sentence for generated questions. Official workbook questions aren't tracked. */
export interface Identified { section: string; ref: { kind: string; id: string | number }; explain: { sentence?: { id: number } } }
export function seenKey(q: Identified): string | null {
  if (q.ref.kind === "content") { const id = String(q.ref.id); return id.startsWith("official-") ? null : id.replace(/#\d+$/, ""); }
  return q.ref.kind === "grammar" ? `g:${q.ref.id}:${q.explain.sentence?.id ?? ""}` : `${q.section}:${q.ref.id}`;
}
const keysOf = (qs: Identified[]) => [...new Set(qs.flatMap((q) => seenKey(q) ?? []))];

interface StoredTest { seenId?: string; items: (Identified & { id: string })[]; mock?: { sections: { ids: string[]; startedAt: number | null }[] } }

/** Everything seen, on this device and on the ones it syncs with. */
export function seenQuestions(db: DB): Map<string, Seen> {
  const out = new Map<string, Seen>();
  const add = (keys: string[], at: number) => { for (const k of keys) { const s = out.get(k); out.set(k, { n: (s?.n ?? 0) + 1, last: Math.max(s?.last ?? 0, at) }); } };
  const rows = db.prepare(`SELECT key, value FROM settings WHERE key LIKE '${PREFIX}%'`).all() as { key: string; value: string }[];
  const known = new Set<string>();
  for (const r of rows) {
    const v = json<{ at?: number; keys?: string[] }>(r.value);
    known.add(r.key.slice(PREFIX.length));
    if (Array.isArray(v?.keys)) add(v.keys, v.at ?? 0);
  }
  // Tests taken here before there were such rows.
  for (const t of db.prepare(`SELECT questions, started_at FROM practice_tests WHERE section NOT LIKE 'official-%'`).all() as { questions: string; started_at: number }[]) {
    const s = json<StoredTest>(t.questions);
    if (s.seenId && known.has(s.seenId)) continue;
    const opened = s.mock && new Set(s.mock.sections.filter((x) => x.startedAt).flatMap((x) => x.ids));
    add(keysOf(opened ? s.items.filter((q) => opened.has(q.id)) : s.items), t.started_at);
  }
  return out;
}

export const newSeenId = () => crypto.randomUUID().slice(0, 13);
export function recordSeen(db: DB, id: string, questions: Identified[], at: number) {
  const keys = keysOf(questions);
  if (!keys.length) return;
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(PREFIX + id, JSON.stringify({ at, keys }));
}

/** How many of these questions you had seen before the test was made. */
export const countSeen = (seen: Map<string, Seen>, questions: Identified[]) => questions.filter((q) => { const k = seenKey(q); return k !== null && seen.has(k); }).length;
/** Sorts unseen first, then the ones seen longest ago. */
export const bySeen = <T>(seen: Map<string, Seen>, key: (x: T) => string) => (a: T, b: T) => (seen.get(key(a))?.last ?? 0) - (seen.get(key(b))?.last ?? 0);
