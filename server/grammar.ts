// Grammar curriculum. Explanations come from content/grammar/*.json (AI-drafted unless marked
// otherwise, and labelled as such); every example sentence is a real Tatoeba sentence matched by
// the point's pattern — none are invented.
import { json, type DB } from "./core/db.ts";
import { itemCards, mastery, masteryMap } from "./srs.ts";
import { audioFor } from "./audio.ts";
import { grammarTexts, readingsIn } from "./grammarReadings.ts";

export interface GrammarData {
  id: string;
  level: number;
  pattern: string;
  variants?: string[];
  meaning: string;
  formation: string[];
  explanation: string;
  register?: string;
  mistakes?: string[];
  similar?: string[];
  contrasts?: { with: string; difference: string }[];
  match?: string | null;
  ask?: "title";           // review cards ask about the title, not a word in a sentence (lessons about a whole system)
  drill?: string;          // the conjugation drill's filter for this form (its URL parameters)
}

interface Row { id: string; level: number; data: string; source_kind: string; validation: string }

// Your own check of an AI-drafted explanation against a grammar reference: "reviewed" (it's right)
// or "flagged" (something is wrong, with a note). Stored as settings rows (grammar.check:<id>) so
// they sync between devices like other settings; the curriculum itself stays as imported and the
// explanation stays labelled as AI-drafted either way.
export type CheckStatus = "reviewed" | "flagged" | "unreviewed";
export interface GrammarCheck { status: CheckStatus; note: string; at: number }
const CHECK = "grammar.check:";

export function grammarChecks(db: DB): Map<string, GrammarCheck> {
  const rows = db.prepare(`SELECT key, value FROM settings WHERE key LIKE '${CHECK}%'`).all() as { key: string; value: string }[];
  const out = new Map<string, GrammarCheck>();
  for (const r of rows) {
    const c = json<GrammarCheck>(r.value);
    if (c.status !== "unreviewed") out.set(r.key.slice(CHECK.length), c);
  }
  return out;
}

export function setGrammarCheck(db: DB, id: string, status: CheckStatus, note = "", now = Date.now()) {
  if (!db.prepare(`SELECT 1 FROM grammar_points WHERE id = ?`).get(id)) return null;
  const check: GrammarCheck = { status, note: status === "flagged" ? note.trim() : "", at: now };
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(CHECK + id, JSON.stringify(check));
  return check;
}

export function listGrammar(db: DB, level?: number) {
  const rows = db.prepare(`SELECT * FROM grammar_points ${level ? "WHERE level = ?" : ""} ORDER BY level DESC, json_extract(data, '$.order'), id`)
    .all(...(level ? [level] : [])) as unknown as Row[];
  const m = masteryMap(db, "grammar", rows.map((r) => r.id));
  const checks = grammarChecks(db);
  const counts = new Map((db.prepare(`SELECT grammar_id, count(*) n FROM grammar_examples GROUP BY grammar_id`).all() as { grammar_id: string; n: number }[])
    .map((r) => [r.grammar_id, r.n]));
  return rows.map((r) => {
    const d = json<GrammarData>(r.data);
    return {
      id: r.id, level: r.level, pattern: d.pattern, meaning: d.meaning, sourceKind: r.source_kind, validation: r.validation,
      examples: counts.get(r.id) ?? 0, mastery: m.get(r.id)?.grammar_meaning ?? "none", check: checks.get(r.id) ?? null,
    };
  });
}

export function grammarExamples(db: DB, id: string, limit = 12) {
  const rows = db.prepare(
    `SELECT s.id, s.jp, s.en, g.span_start spanStart, g.span_length spanLength FROM grammar_examples g JOIN sentences s ON s.id = g.sentence_id
     WHERE g.grammar_id = ?
     ORDER BY EXISTS (SELECT 1 FROM sentence_audio a WHERE a.sentence_id = s.id) DESC, length(s.jp) LIMIT ?`,
  ).all(id, limit) as { id: number; jp: string; en: string | null; spanStart: number | null; spanLength: number | null }[];
  const audio = audioFor(db, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, audio: audio.get(r.id) ?? null }));
}

export function grammarDetail(db: DB, id: string) {
  const r = db.prepare(`SELECT * FROM grammar_points WHERE id = ?`).get(id) as unknown as Row | undefined;
  if (!r) return null;
  const raw = json<GrammarData>(r.data);
  // Curriculum prose sometimes refers to other points by id ("(n3-koto-ni-shite-iru)"): show the
  // pattern instead and list them as related.
  const idRe = /\bn[1-5]-[a-z0-9]+(?:-[a-z0-9]+)*\b/g;
  const prose = [raw.explanation, ...(raw.mistakes ?? []), ...(raw.contrasts ?? []).map((c) => c.difference)].join(" ");
  const mentioned = [...new Set(prose.match(idRe) ?? [])].filter((x) => x !== id);
  const patterns = new Map((mentioned.length
    ? db.prepare(`SELECT id, json_extract(data, '$.pattern') p FROM grammar_points WHERE id IN (${mentioned.map(() => "?").join(",")})`).all(...mentioned) as { id: string; p: string }[]
    : []).map((x) => [x.id, x.p]));
  const fix = (t: string) => t.replace(idRe, (m) => patterns.get(m) ?? m);
  const d: GrammarData = {
    ...raw, explanation: fix(raw.explanation), mistakes: raw.mistakes?.map(fix),
    contrasts: raw.contrasts?.map((c) => ({ ...c, difference: fix(c.difference) })),
  };
  const related = [...new Set([...(d.similar ?? []), ...(d.contrasts ?? []).map((c) => c.with), ...patterns.keys()])];
  const relatedRows = related.length
    ? (db.prepare(`SELECT id, data FROM grammar_points WHERE id IN (${related.map(() => "?").join(",")})`).all(...related) as { id: string; data: string }[])
    : [];
  return {
    ...d,
    sourceKind: r.source_kind,
    validation: r.validation,
    check: grammarChecks(db).get(id) ?? null,
    examples: grammarExamples(db, id),
    related: relatedRows.map((x) => { const g = json<GrammarData>(x.data); return { id: x.id, pattern: g.pattern, meaning: g.meaning }; }),
    cards: itemCards(db, "grammar", id).map((c) => ({ id: c.id, dimension: c.dimension, status: c.status, mastery: mastery(c), dueAt: c.due_at })),
    notes: (db.prepare(`SELECT notes FROM items WHERE kind = 'grammar' AND ref = ?`).get(id) as { notes: string } | undefined)?.notes ?? "",
  };
}

// A grammar review shows a real sentence using the pattern (a different one each time).
export function grammarCardContent(db: DB, id: string) {
  const d = grammarDetail(db, id);
  if (!d) return null;
  const pool = d.examples;
  const example = d.ask === "title" ? null : pool.length ? pool[Math.floor(Math.random() * Math.min(pool.length, 8))] : null;
  return { id, ask: d.ask ?? null, pattern: d.pattern, variants: d.variants ?? [], meaning: d.meaning, formation: d.formation, explanation: d.explanation,
    readings: readingsIn(db, d.level, grammarTexts(d)), match: d.match ?? null, example, sourceKind: d.sourceKind, validation: d.validation, check: d.check, notes: d.notes };
}
