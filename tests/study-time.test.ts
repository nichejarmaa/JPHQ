// Study per day: reviews and drills counted side by side, with one rule for a drill's time.
import { beforeEach, describe, expect, it } from "vitest";
import { fixtureDb, uid } from "./fixture.ts";
import type { DB } from "../server/db.ts";
import { addItem, itemCards } from "../server/srs.ts";
import { dashboard } from "../server/stats.ts";
import { progress } from "../server/progress.ts";
import { dayGrid, studyDays } from "../server/studyTime.ts";

const DAY = 86_400_000, S = 1000;
const NOW = new Date(2026, 5, 15, 18, 0, 0).getTime(); // local time, as the 4:00 rollover is
const T = new Date(2026, 5, 15, 12, 0, 0).getTime();
let db: DB, card: number;
beforeEach(() => {
  db = fixtureDb();
  addItem(db, "kana", "あ", { now: NOW - 100 * DAY });
  card = itemCards(db, "kana", "あ")[0].id;
});
const drill = (at: number, ms: number | null = null, drillName = "kana", answer: string | null = "a") =>
  db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, ms, at) VALUES (?,?,1,?,?,?)`).run(drillName, "k", answer, ms, at);
const review = (at: number, ms: number | null, mode = "scheduled") =>
  db.prepare(`INSERT INTO review_logs (id, card_id, rating, reviewed_at, duration_ms, mode, state_before, created_at) VALUES (?,?,3,?,?,?,2,?)`).run(uid(), card, at, ms, mode, at);
const today = () => studyDays(db, dayGrid(NOW, 14, 4)).at(-1)!;

describe("drill time", () => {
  it("runs from the answer before when that is recent, else is the time to answer", () => {
    drill(T, 2 * S);            // first: its own 2 s
    drill(T + 5 * S, 1 * S);    // 5 s after
    drill(T + 35 * S, 1 * S);   // 30 s after: still counts whole
    drill(T + 66 * S, 3 * S);   // 31 s after: only its own 3 s
    expect(today()).toMatchObject({ drills: 4, drillMs: (2 + 5 + 30 + 3) * S });
  });

  it("is capped, and never less than the time to answer", () => {
    drill(T, 600 * S);                      // left open
    drill(T + 3600 * S, 8 * S); drill(T + 3600 * S, 6 * S); // two rows sent together
    drill(T + 7200 * S, 40 * S); drill(T + 7245 * S, 42 * S); // slow questions
    expect(today().drillMs).toBe((90 + 8 + 6 + 40 + 42) * S);
  });

  it("doesn't count a review's minutes again", () => {
    drill(T, 2 * S);
    review(T + 20 * S, 18 * S);
    drill(T + 25 * S, 2 * S); // 5 s since the review, not 25 s since the drill
    expect(today()).toMatchObject({ reviews: 1, ms: 18 * S, drills: 2, drillMs: (2 + 5) * S });
  });

  it("gives untimed rows the gap only, counts one answer per spoken attempt, and leaves Kansai-ben out", () => {
    drill(T, null, "shadow"); drill(T + 12 * S, null, "shadow");
    drill(T + 1000 * S, null, "speech", "はい"); drill(T + 1010 * S, null, "speaking");
    drill(T + 2000 * S, 4 * S, "kansai", "3");
    drill(T + 3000 * S, null, "kansai-talk", null); drill(T + 4000 * S, 5 * S, "kansai-convert", "食べへん");
    expect(today()).toMatchObject({ drills: 3, drillMs: (12 + 10) * S }); // shadow 2, speaking 1
    drill(T + 5000 * S, 1 * S, "flash", null); // no answer typed is still an answer
    expect(today().drills).toBe(4);
  });
});

describe("days", () => {
  it("change at 4:00, and fill in from the log already there", () => {
    const four = new Date(2026, 5, 15, 4, 0, 0).getTime();
    drill(four - 1, 60 * S); drill(four, 60 * S); drill(NOW - 13 * DAY, 120 * S); drill(NOW - 20 * DAY, 60 * S); drill(NOW + 2 * DAY, 60 * S);
    const days = studyDays(db, dayGrid(NOW, 14, 4));
    expect([days[12].drills, days[13].drills, days[0].drills, days.reduce((n, d) => n + d.drills, 0)]).toEqual([1, 1, 1, 3]);
  });

  it("show on Today and Progress beside the reviews, which stay as they were", () => {
    review(T, 60 * S); review(T + 100 * S, 60 * S, "practice");
    const before = dashboard(db, NOW);
    for (let i = 0; i < 30; i++) drill(T + 1000 * S + i * 10 * S, 2 * S);
    const d = dashboard(db, NOW);
    expect(d.today).toEqual({ ...before.today, drills: 30, drillMs: (2 + 29 * 10) * S });
    expect(d.today).toMatchObject({ reviews: 2, ms: 120 * S });
    expect(d.retention).toEqual(before.retention);
    expect(d.history.at(-1)).toMatchObject({ reviews: 2, minutes: 2, drills: 30, drillMinutes: 5 });
    expect(progress(db, 30, NOW).activity.at(-1)).toMatchObject({ reviews: 1, practice: 1, minutes: 2, drills: 30, drillMinutes: 5 });
  });
});
