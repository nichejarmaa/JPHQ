// What a study reminder says: how many reviews will be due at each reminder time, and whether
// anything was studied today (so today's reminder can be skipped). The schedule itself lives on
// each device (src/lib/reminders.ts); this only counts.
import type { DB } from "./core/db.ts";
import { getSettings } from "./settings.ts";
import { askedSql } from "./kanaAsked.ts";
import { dayStart, queue } from "./srs.ts";

export function reminderCounts(db: DB, times: number[], now = Date.now()) {
  const dueBy = db.prepare(`SELECT count(*) n FROM cards WHERE status = 'active' AND state != 0 AND due_at <= ? AND ${askedSql(db)}`);
  const today = dayStart(now, getSettings(db).rolloverHour);
  const studied = (db.prepare(`SELECT count(*) n FROM review_logs WHERE reviewed_at >= ?`).get(today) as { n: number }).n;
  return {
    studiedToday: studied > 0,
    newAvailable: queue(db, { limit: 0, now }).newAvailable,
    at: times.map((t) => ({ at: t, due: (dueBy.get(t) as { n: number }).n })),
  };
}
