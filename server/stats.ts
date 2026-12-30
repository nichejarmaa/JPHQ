// Dashboard numbers. Each learning dimension is reported separately; nothing is rolled into one score.
import type { DB } from "./core/db.ts";
import { DIMENSIONS, MATURE_STABILITY_DAYS, type Dimension } from "../shared/model.ts";
import { dayStart, newIntroducedToday } from "./srs.ts";
import { getSettings } from "./settings.ts";
import { askedSql } from "./kanaAsked.ts";
import { dayGrid, studyDays, toMinutes } from "./studyTime.ts";

export function dashboard(db: DB, now = Date.now()) {
  const s = getSettings(db);
  const today = dayStart(now, s.rolloverHour);

  // Per-dimension knowledge: counts by maturity. "known" = marked known by the learner (no reviews).
  const perDim = db.prepare(
    `SELECT dimension,
       sum(status = 'known') known,
       sum(status = 'active' AND state = 2 AND json_extract(fsrs, '$.stability') >= ${MATURE_STABILITY_DAYS}) mature,
       sum(status = 'active' AND state = 2 AND json_extract(fsrs, '$.stability') < ${MATURE_STABILITY_DAYS}) young,
       sum(status = 'active' AND state IN (1, 3)) learning,
       sum(status = 'active' AND state = 0) unseen,
       sum(status = 'active' AND state != 0 AND due_at <= ?) due
     FROM cards WHERE ${askedSql(db)} GROUP BY dimension`,
  ).all(now) as { dimension: Dimension; known: number; mature: number; young: number; learning: number; unseen: number; due: number }[];

  const todayLog = db.prepare(
    `SELECT count(*) reviews, coalesce(sum(duration_ms), 0) ms, sum(rating = 1) again FROM review_logs WHERE reviewed_at >= ?`,
  ).get(today) as { reviews: number; ms: number; again: number | null };

  // True retention: share of reviews of cards already in review state that were not "Again".
  const retention = (since: number) => {
    const r = db.prepare(
      `SELECT count(*) n, sum(rating > 1) passed FROM review_logs WHERE mode = 'scheduled' AND state_before = 2 AND reviewed_at >= ?`,
    ).get(since) as { n: number; passed: number | null };
    return r.n ? { rate: (r.passed ?? 0) / r.n, reviews: r.n } : null;
  };

  // Reviews due on each of the next 14 days (day 0 includes overdue).
  const forecast = Array.from({ length: 14 }, (_, i) => {
    const end = today + (i + 1) * 86_400_000;
    const start = i === 0 ? 0 : today + i * 86_400_000;
    return (db.prepare(`SELECT count(*) n FROM cards WHERE status = 'active' AND state != 0 AND due_at >= ? AND due_at < ? AND ${askedSql(db)}`)
      .get(start, end) as { n: number }).n;
  });

  // Study per day over the last 14 days: reviews (minutes) and drills beside them (drillMinutes).
  const study = studyDays(db, dayGrid(now, 14, s.rolloverHour));
  const history = study.map((d) => ({
    day: d.day, reviews: d.reviews + d.practice, minutes: toMinutes(d.ms), drills: d.drills, drillMinutes: toMinutes(d.drillMs),
  }));

  const items = db.prepare(`SELECT kind, count(*) n FROM items GROUP BY kind`).all() as { kind: string; n: number }[];

  return {
    dimensions: perDim.map((d) => ({ ...d, label: DIMENSIONS[d.dimension]?.label ?? d.dimension, kind: DIMENSIONS[d.dimension]?.kind })),
    today: { ...todayLog, again: todayLog.again ?? 0, newIntroduced: newIntroducedToday(db, now), newLimit: s.newPerDay, drills: study[13].drills, drillMs: study[13].drillMs },
    retention: { last7: retention(now - 7 * 86_400_000), last30: retention(now - 30 * 86_400_000) },
    forecast,
    history,
    items: Object.fromEntries(items.map((i) => [i.kind, i.n])),
  };
}
