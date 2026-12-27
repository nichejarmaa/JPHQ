// practice_log: every drill answer (drill, key, correct, answer, expected, ms, at). Drills are not
// FSRS cards; this log feeds the accuracy and weak-spot views on the Basics hub.
import type { DB } from "../core/db.ts";
import { CATEGORY_LABEL, type NumberCategory } from "./numbers.ts";
import { FORM_INFO, GROUP_LABEL, formLabel, type Form, type Group } from "./conjugate.ts";

export type Drill = "particle" | "conjugation" | "numbers" | "keigo" | "sounds" | "loanword" | "verbpair" | "lookalike" | "unscramble" | "wordchoice" | "soundword" | "writing" | "sayword" | "shadow" | "pitch";
export const DRILLS: Drill[] = ["particle", "conjugation", "numbers", "keigo", "sounds", "loanword", "verbpair", "lookalike", "unscramble", "wordchoice", "soundword", "writing", "sayword", "shadow", "pitch"];
const SOUND_LABEL: Record<string, string> = { long: "Long vowels", sokuon: "Small っ", yoon: "Small ゃゅょ", voicing: "Voicing (゛)" };

export interface LogEntry { drill: Drill; key: string; correct: boolean; answer: string | null; expected: string | null; ms?: number | null }

export function logPractice(db: DB, e: LogEntry, now = Date.now()) {
  db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES (?,?,?,?,?,?,?)`)
    .run(e.drill, e.key, e.correct ? 1 : 0, e.answer, e.expected, e.ms == null ? null : Math.min(Math.max(0, Math.round(e.ms)), 600_000), now);
}

// Seeded PRNG (mulberry32) so a question can be reproduced from its seed.
export function rng(seed?: number) {
  let a = (seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function keyLabel(drill: Drill, key: string): string {
  // Speaking drills (server/speaking.ts) are keyed by the word or sentence itself.
  if (drill === "particle" || drill === "lookalike" || drill === "writing" || drill === "sayword" || drill === "shadow" || drill === "pitch") return key;
  if (drill === "sounds") return SOUND_LABEL[key] ?? key;
  if (drill === "unscramble") return `${key} pieces`;
  if (drill === "verbpair" || drill === "wordchoice" || drill === "soundword") return key; // 開く・開ける, 傘をさす, ワクワク
  if (drill === "numbers") return CATEGORY_LABEL[key as NumberCategory] ?? key;
  if (drill === "keigo") { const [verb, kind] = key.split(":"); return `${verb} → ${kind === "sonkei" ? "尊敬語" : "謙譲語"}`; }
  const [a, b] = key.split(":");
  if (a === "listen") return `${FORM_INFO[b as Form]?.ja ?? b} (listening)`;
  return FORM_INFO[a as Form] && GROUP_LABEL[b as Group] ? `${formLabel(a as Form, b as Group).ja} of ${GROUP_LABEL[b as Group]}` : key;
}

// Labels that need the database: a loanword's key is its JMdict id.
function labelFor(db: DB, drill: Drill, key: string) {
  if (drill === "loanword") {
    return (db.prepare(`SELECT text FROM dict_forms WHERE entry_id = ? AND kind = 'kana' AND position = 0`).get(Number(key)) as { text: string } | undefined)?.text ?? key;
  }
  return keyLabel(drill, key);
}

export interface KeyStat { key: string; label: string; n: number; correct: number; accuracy: number }

// Accuracy per drill and per key over the last `days`, plus the weakest keys (at least 3 answers,
// under 85%), worst first.
export function practiceStats(db: DB, days = 30, now = Date.now()) {
  const since = now - days * 86_400_000;
  const rows = db.prepare(
    `SELECT drill, key, count(*) n, sum(correct) correct FROM practice_log WHERE at >= ? GROUP BY drill, key`,
  ).all(since) as { drill: Drill; key: string; n: number; correct: number }[];
  const out = {} as Record<Drill, { n: number; correct: number; accuracy: number | null; keys: KeyStat[]; weakest: KeyStat[] }>;
  for (const d of DRILLS) {
    const keys = rows.filter((r) => r.drill === d).map((r) => ({ key: r.key, label: labelFor(db, d, r.key), n: r.n, correct: r.correct, accuracy: r.correct / r.n }));
    const n = keys.reduce((s, k) => s + k.n, 0), correct = keys.reduce((s, k) => s + k.correct, 0);
    keys.sort((a, b) => b.n - a.n);
    const weakest = keys.filter((k) => k.n >= 3 && k.accuracy < 0.85).sort((a, b) => a.accuracy - b.accuracy || b.n - a.n).slice(0, 4);
    out[d] = { n, correct, accuracy: n ? correct / n : null, keys, weakest };
  }
  return { days, drills: out };
}
