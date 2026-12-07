// Conversation cards: questions to answer about yourself. A question (from shared/convo.ts, or one
// you added) becomes a review item of kind 'convo' once you save your answer; the answer is kept as
// the item's notes, so it syncs with the item. Your own questions are settings rows
// (convo.q:<id>, item ref "u:<id>"), deleted with a tombstone because setting deletions don't sync.
import type { DB } from "./core/db.ts";
import { CONVO_QUESTIONS, convoQuestion, type ConvoTopic } from "../shared/convo.ts";
import { addItem, HttpError, masteryMap, removeItem } from "./srs.ts";
import { audioFor, type NativeAudio } from "./audio.ts";
import type { Mastery } from "../shared/model.ts";

export interface ConvoView {
  ref: string;
  jp: string;
  en: string | null;
  level: number | null;              // rough JLPT level (bank questions only)
  topic: ConvoTopic | "My questions";
  source: "tatoeba" | "ai" | "mine"; // who wrote the question
  tatoeba?: number;
  frames: string[];                  // AI-written answer patterns
  audio: NativeAudio | null;         // native recording of the question, when Tatoeba has one
  answer: string | null;             // yours; null until saved
  mastery?: Mastery;
  check: ConvoCheck | null;          // Claude's check of your answer, if any
}

// A check of your answer by Claude (through the MCP connection). AI-written, labelled as such in the
// app; you decide whether to use the correction. `stale` once you've changed the answer since.
export interface ConvoCheck {
  answer: string;          // the answer that was checked
  verdict: "natural" | "fix";
  corrected?: string;      // a corrected version, for "fix"
  notes: string;           // why, in English
  by: string;              // who checked it ("Claude (AI)")
  at: number;
  stale?: boolean;
}

interface Custom { id: string; jp: string; en: string; at: number; deleted?: boolean }

const PREFIX = "convo.q:";
const CHECK = "convo.check:";
const JAPANESE = /[぀-ヿ㐀-鿿]/;

function customs(db: DB): Custom[] {
  const rows = db.prepare(`SELECT value FROM settings WHERE key LIKE '${PREFIX}%'`).all() as { value: string }[];
  return rows.map((r) => JSON.parse(r.value) as Custom).filter((q) => !q.deleted).sort((a, b) => a.at - b.at);
}
function custom(db: DB, id: string): Custom | null {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(PREFIX + id) as { value: string } | undefined;
  const q = row ? (JSON.parse(row.value) as Custom) : null;
  return q && !q.deleted ? q : null;
}

type Base = Omit<ConvoView, "audio" | "answer" | "mastery" | "check">;
function base(db: DB, ref: string): Base | null {
  if (ref.startsWith("u:")) {
    const q = custom(db, ref.slice(2));
    return q && { ref, jp: q.jp, en: q.en || null, level: null, topic: "My questions", source: "mine", frames: [] };
  }
  const q = convoQuestion(ref);
  return q ? { ref, jp: q.jp, en: q.en, level: q.level, topic: q.topic, source: q.tatoeba ? "tatoeba" : "ai", tatoeba: q.tatoeba, frames: q.frames } : null;
}

export const convoExists = (db: DB, ref: string) => base(db, ref) !== null;

function complete(db: DB, list: Base[]): ConvoView[] {
  const audio = audioFor(db, list.flatMap((q) => (q.tatoeba ? [q.tatoeba] : [])));
  const answers = new Map((db.prepare(`SELECT ref, notes FROM items WHERE kind = 'convo'`).all() as { ref: string; notes: string }[]).map((r) => [r.ref, r.notes]));
  const mastery = masteryMap(db, "convo", list.map((q) => q.ref));
  const checks = new Map((db.prepare(`SELECT key, value FROM settings WHERE key LIKE '${CHECK}%'`).all() as { key: string; value: string }[])
    .map((r) => [r.key.slice(CHECK.length), JSON.parse(r.value) as ConvoCheck & { dismissed?: boolean }]));
  return list.map((q) => {
    const answer = answers.has(q.ref) ? answers.get(q.ref) || null : null;
    const c = checks.get(q.ref);
    return {
      ...q,
      audio: (q.tatoeba && audio.get(q.tatoeba)) || null,
      answer,
      mastery: mastery.get(q.ref)?.convo_answer,
      check: answer && c && !c.dismissed ? { ...c, stale: c.answer !== answer } : null,
    };
  });
}

export function listConvo(db: DB): ConvoView[] {
  const all: Base[] = [...CONVO_QUESTIONS.map((q) => base(db, q.id)!), ...customs(db).map((q) => base(db, `u:${q.id}`)!)];
  return complete(db, all);
}

export function getConvo(db: DB, ref: string): ConvoView | null {
  const b = base(db, ref);
  return b && complete(db, [b])[0];
}

function need(db: DB, ref: string) {
  const v = getConvo(db, ref);
  if (!v) throw new HttpError(404, "No such question");
  return v;
}

// Saving an answer adds the question to your reviews (or updates the answer it already has).
export function saveAnswer(db: DB, ref: string, answer: string, now = Date.now()) {
  need(db, ref);
  const a = answer.trim().slice(0, 500);
  if (!a) throw new HttpError(400, "Write your answer first");
  addItem(db, "convo", ref, { now });
  db.prepare(`UPDATE items SET notes = ? WHERE kind = 'convo' AND ref = ?`).run(a, ref);
  return need(db, ref);
}

// Takes the question out of your reviews (its review history goes with it).
export function forgetAnswer(db: DB, ref: string) {
  removeItem(db, "convo", ref);
  return { removed: true };
}

export function addQuestion(db: DB, o: { jp: string; en?: string }, now = Date.now()) {
  const jp = o.jp.trim().slice(0, 200);
  if (!JAPANESE.test(jp)) throw new HttpError(400, "Write the question in Japanese");
  const q: Custom = { id: crypto.randomUUID(), jp, en: (o.en ?? "").trim().slice(0, 200), at: now };
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)`).run(PREFIX + q.id, JSON.stringify(q));
  return need(db, `u:${q.id}`);
}

export function deleteQuestion(db: DB, ref: string, now = Date.now()) {
  const q = ref.startsWith("u:") ? custom(db, ref.slice(2)) : null;
  if (!q) throw new HttpError(404, "Only your own questions can be deleted");
  db.prepare(`UPDATE settings SET value = ? WHERE key = ?`).run(JSON.stringify({ id: q.id, jp: "", en: "", at: now, deleted: true }), PREFIX + q.id);
  removeItem(db, "convo", ref);
  return { deleted: true };
}

// ---- Checks by Claude (MCP) and what you said aloud ----

export function saveCheck(db: DB, ref: string, c: { answer: string; verdict: ConvoCheck["verdict"]; corrected?: string; notes: string }, now = Date.now()) {
  const v = need(db, ref);
  if (!v.answer) throw new HttpError(400, "That question has no saved answer to check");
  // Checked against the answer as it is now, so a check never lands on an answer it didn't see.
  if (c.answer.trim() !== v.answer) throw new HttpError(409, `The answer has changed; it is now: ${v.answer}`);
  if (c.verdict === "fix" && !c.corrected?.trim()) throw new HttpError(400, "Give the corrected answer for a fix");
  const check: ConvoCheck = {
    answer: v.answer, verdict: c.verdict, ...(c.verdict === "fix" ? { corrected: c.corrected!.trim().slice(0, 500) } : {}),
    notes: c.notes.trim().slice(0, 1000), by: "Claude (AI)", at: now,
  };
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(CHECK + ref, JSON.stringify(check));
  return check;
}

// Hides a check (kept as a row so the dismissal syncs; setting deletions don't).
export function dismissCheck(db: DB, ref: string, now = Date.now()) {
  db.prepare(`UPDATE settings SET value = json_set(value, '$.dismissed', json('true'), '$.dismissedAt', ?) WHERE key = ?`).run(now, CHECK + ref);
  return { dismissed: true };
}

// Use the corrected answer from a check (your choice, from the app).
export function acceptCheck(db: DB, ref: string, now = Date.now()) {
  const v = need(db, ref);
  if (!v.check?.corrected || v.check.stale) throw new HttpError(400, "No correction to use for the current answer");
  const out = saveAnswer(db, ref, v.check.corrected, now);
  dismissCheck(db, ref, now);
  return out;
}

export interface SpokenAttempt { key: string; heard: string; expected: string | null; understood: boolean; at: number }

// What speech recognition heard you say against what you meant (Conversation and Speaking).
export function logSpoken(db: DB, key: string, heard: string, expected: string, score: number, now = Date.now()) {
  db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES ('speech', ?, ?, ?, ?, NULL, ?)`)
    .run(key, score >= 80 ? 1 : 0, heard.slice(0, 500), expected.slice(0, 500), now);
}

export function spokenAttempts(db: DB, o: { key?: string; limit?: number } = {}): SpokenAttempt[] {
  const rows = db.prepare(
    `SELECT key, answer, expected, correct, at FROM practice_log WHERE drill = 'speech' ${o.key ? "AND key = ?" : ""} ORDER BY at DESC LIMIT ?`,
  ).all(...(o.key ? [o.key] : []), o.limit ?? 20) as { key: string; answer: string; expected: string | null; correct: number; at: number }[];
  return rows.map((r) => ({ key: r.key, heard: r.answer, expected: r.expected, understood: !!r.correct, at: r.at }));
}

// Your answered questions, most recently answered or practised first: for "check my last few answers".
export function recentAnswers(db: DB, o: { limit?: number; uncheckedOnly?: boolean } = {}) {
  const active = new Map((db.prepare(
    `SELECT i.ref, max(i.created_at, coalesce(max(r.reviewed_at), 0)) last FROM items i
     LEFT JOIN cards c ON c.item_id = i.id LEFT JOIN review_logs r ON r.card_id = c.id
     WHERE i.kind = 'convo' GROUP BY i.id`,
  ).all() as { ref: string; last: number }[]).map((r) => [r.ref, r.last]));
  const list = listConvo(db).filter((q) => q.answer && (!o.uncheckedOnly || !q.check || q.check.stale));
  return list
    .map((q) => {
      const spoken = spokenAttempts(db, { key: `convo:${q.ref}`, limit: 3 });
      return { q, last: Math.max(active.get(q.ref) ?? 0, spoken[0]?.at ?? 0), spoken };
    })
    .sort((a, b) => b.last - a.last)
    .slice(0, o.limit ?? 10)
    .map(({ q, last, spoken }) => ({
      ref: q.ref, question: q.jp, questionEnglish: q.en, answer: q.answer, lastActivity: new Date(last).toISOString(),
      spokenRecently: spoken.map((s) => ({ heard: s.heard, understood: s.understood, at: new Date(s.at).toISOString() })),
      check: q.check ? { verdict: q.check.verdict, corrected: q.check.corrected, notes: q.check.notes, stale: !!q.check.stale } : null,
    }));
}
