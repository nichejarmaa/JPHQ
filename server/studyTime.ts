// Study per day: reviews (review_logs) and drills (practice_log), counted side by side.
//
// Review time is what the app timed on each card. A drill row stores only the time to answer, so
// the moments between questions would be lost; its time is therefore the time since the answer
// before it (a review or a drill) when that is at most 30 s, else the time to answer, at most 90 s.
// Measuring from reviews too means no minute counts twice.
//
// "speech" rows (what the recogniser heard, logged beside your own rating of the same attempt) give
// time but aren't answers. Not in here at all: Kansai-ben, a separate track with its own progress page
// (server/kansai/); mock exams, reading and listening pages, which log no answers; and timed study
// sessions (server/study.ts), which cover the same minutes.
import type { DB } from "./core/db.ts";
import { dayStart } from "./srs.ts";

export const SHORT_GAP_MS = 30_000;
export const MAX_ANSWER_MS = 90_000; // as reviews are capped (src/pages/Review.tsx)

// Local study days (starting at the rollover hour) ending with today.
export function dayGrid(now: number, days: number, rolloverHour: number) {
  const today = dayStart(now, rolloverHour);
  const starts: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    starts.push(d.getTime());
  }
  const end = new Date(today);
  end.setDate(end.getDate() + 1);
  const ends = [...starts.slice(1), end.getTime()];
  // First day whose end is after t (0 for anything before the window, days for anything after it).
  const index = (t: number) => {
    let lo = 0, hi = ends.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid] > t) hi = mid; else lo = mid + 1; }
    return lo;
  };
  return { starts, ends, index, from: starts[0] };
}
export type DayGrid = ReturnType<typeof dayGrid>;

export interface StudyDay {
  day: number;
  reviews: number;  // scheduled reviews
  practice: number; // practice-mode reviews (Practise, Weak spots): cards again, schedule untouched
  started: number;  // cards seen for the first time
  ms: number;       // review time, both kinds
  drills: number;   // drill answers
  drillMs: number;
}

export function studyDays(db: DB, grid: DayGrid): StudyDay[] {
  const out = grid.starts.map((day): StudyDay => ({ day, reviews: 0, practice: 0, started: 0, ms: 0, drills: 0, drillMs: 0 }));
  const reviews = db.prepare(
    `SELECT reviewed_at AS at, mode, duration_ms AS ms, state_before AS state FROM review_logs WHERE reviewed_at >= ? ORDER BY reviewed_at`,
  ).all(grid.from) as { at: number; mode: string; ms: number | null; state: number | null }[];
  for (const r of reviews) {
    const d = out[grid.index(r.at)];
    if (!d) continue;
    if (r.mode === "practice") d.practice++; else d.reviews++;
    if (r.mode === "scheduled" && r.state === 0) d.started++;
    d.ms += r.ms ?? 0;
  }
  const drills = db.prepare(
    `SELECT at, ms, drill <> 'speech' AS answer FROM practice_log WHERE at >= ? AND drill NOT LIKE 'kansai%' ORDER BY at, id`,
  ).all(grid.from) as { at: number; ms: number | null; answer: number }[];
  let last = -Infinity, next = 0; // the answer before; the first review not before this drill row
  for (const r of drills) {
    while (next < reviews.length && reviews[next].at <= r.at) last = Math.max(last, reviews[next++].at);
    const gap = r.at - last, own = Math.min(r.ms ?? 0, MAX_ANSWER_MS);
    last = r.at;
    const d = out[grid.index(r.at)];
    if (!d) continue;
    d.drills += r.answer;
    d.drillMs += gap <= SHORT_GAP_MS ? Math.max(gap, own) : own;
  }
  return out;
}

export const toMinutes = (ms: number) => Math.round(ms / 60_000);
