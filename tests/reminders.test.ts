// Study reminders: when they fall, what they say, and the counts the server gives them.
import { describe, it, expect } from "vitest";
import { nextTimes, reminderText, DEFAULT_REMINDERS } from "../src/lib/reminders.ts";
import { reminderCounts } from "../server/reminders.ts";
import { addItem } from "../server/srs.ts";
import { fixtureDb, WORDS } from "./fixture.ts";

describe("reminder times", () => {
  const wed = new Date(2026, 11, 2, 12, 0); // Wednesday noon
  it("takes today's time if it is still ahead, then the following days", () => {
    const t = nextTimes({ time: "19:00", days: [0, 1, 2, 3, 4, 5, 6] }, wed, 3);
    expect(t.map((d) => [d.getDate(), d.getHours()])).toEqual([[2, 19], [3, 19], [4, 19]]);
  });
  it("skips a time already past and days not chosen", () => {
    const t = nextTimes({ time: "08:30", days: [1, 3] }, wed, 3); // Mon, Wed
    expect(t.map((d) => [d.getDay(), d.getDate(), d.getMinutes()])).toEqual([[1, 7, 30], [3, 9, 30], [1, 14, 30]]);
  });
  it("is empty with no days", () => {
    expect(nextTimes({ time: "19:00", days: [] }, wed)).toEqual([]);
  });
});

describe("reminder text", () => {
  it("counts reviews and new items", () => {
    expect(reminderText(DEFAULT_REMINDERS, 12, 5, false)?.body).toBe("12 reviews due · 5 new waiting.");
    expect(reminderText(DEFAULT_REMINDERS, 1, 0, false)?.body).toBe("1 review due.");
    expect(reminderText(DEFAULT_REMINDERS, 0, 0, false)?.body).toMatch(/Nothing due/);
  });
  it("skips when asked to", () => {
    expect(reminderText(DEFAULT_REMINDERS, 3, 0, true)).toBeNull();
    expect(reminderText({ ...DEFAULT_REMINDERS, onlyIfDue: true }, 0, 0, false)).toBeNull();
    expect(reminderText({ ...DEFAULT_REMINDERS, onlyIfDue: true }, 0, 2, false)).not.toBeNull();
  });
});

describe("reminder counts", () => {
  it("counts cards due by each time and whether anything was studied today", () => {
    const db = fixtureDb();
    addItem(db, "vocab", WORDS.yama.id);
    const now = Date.now();
    db.prepare(`UPDATE cards SET state = 2, due_at = ?`).run(now + 3600_000);
    const c = reminderCounts(db, [now, now + 7200_000], now);
    const cards = (db.prepare(`SELECT count(*) n FROM cards`).get() as { n: number }).n;
    expect(c.at).toEqual([{ at: now, due: 0 }, { at: now + 7200_000, due: cards }]);
    expect(c.studiedToday).toBe(false);
  });
});
