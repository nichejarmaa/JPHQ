// Mock exams use questions you haven't seen first, then the ones seen longest ago, and say how many
// are repeats. What you've seen is one settings row per test, so it holds across synced devices.
import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { answerQuestion, contentQuestions, createMock, createTest, finishTest, getTest, mockForecast, mockStep, rng } from "../server/jlpt.ts";
import { countSeen, seenKey, seenQuestions } from "../server/jlptSeen.ts";
import { contentItems } from "../server/jlptContent.ts";
import { MOCK } from "../server/jlptMock.ts";
import { fixtureDb } from "./fixture.ts";

let clock = Date.UTC(2026, 0, 1);
const stored = (db: DB, id: number) => (JSON.parse((db.prepare(`SELECT questions FROM practice_tests WHERE id = ?`).get(id) as { questions: string }).questions) as
  { seenId?: string; items: { id: string; section: string; ref: { kind: string; id: string | number }; explain: object }[]; mock?: { sections: { ids: string[] }[] } });
const keys = (db: DB, id: number) => new Set(stored(db, id).items.map((q) => seenKey(q)!));
/** A mock taken to the end; returns its id. */
function take(db: DB, level: number, seed: number) {
  const t = createMock(db, level, { seed, now: (clock += 86_400_000) });
  for (let i = 0; i < t.mock!.sections.length; i++) { mockStep(db, t.id, "start", clock + i * 1000); mockStep(db, t.id, "end", clock + i * 1000 + 500); }
  return t.id;
}

describe("seen questions", () => {
  let db: DB;
  beforeEach(() => { db = fixtureDb(); });

  it("come back only once everything of that type has been used, oldest first", () => {
    const items = contentItems(5, "listening").filter((i) => i.type === "quick");
    const per = MOCK[5].sections.flatMap((s) => s.mondai).find((m) => m.type === "quick")!.count;
    const rounds = Math.floor(items.length / per), seen: string[][] = [];
    for (let i = 0; i < rounds + 1; i++) {
      const id = take(db, 5, 10 + i);
      seen.push([...keys(db, id)].filter((k) => k.startsWith("n5-h-quick")).sort());
    }
    expect(new Set(seen.slice(0, rounds).flat()).size).toBe(rounds * per);
    const leftOver = items.length - rounds * per;
    // The round after that: what was left, then questions from the first mock, not a later one.
    const again = seen[rounds].filter((k) => seen.slice(0, rounds).flat().includes(k));
    expect(again).toHaveLength(per - leftOver);
    for (const k of again) expect(seen[0]).toContain(k);
  });

  it("last for three full mocks in a row without a repeat, at every level", () => {
    for (const level of [5, 4, 3, 2, 1]) {
      const all: string[] = [];
      for (let i = 0; i < 3; i++) {
        expect(mockForecast(db, level).repeats, `N${level}, mock ${i + 1}`).toBe(0);
        const id = take(db, level, 200 + i);
        all.push(...new Set(stored(db, id).items.filter((q) => q.ref.kind === "content").map((q) => seenKey(q)!)));
        expect(stored(db, id).items.filter((q) => q.ref.kind === "content")).toHaveLength(MOCK[level].sections.flatMap((x) => x.mondai).filter((m) => m.part).reduce((n, m) => n + m.count, 0));
      }
      expect(new Set(all).size, `N${level}`).toBe(all.length);
    }
  });

  it("keep the official mix of one- and two-question talks, and the forecast matches the test", () => {
    for (const level of [1, 2]) for (let i = 0; i < 4; i++) {
      const f = mockForecast(db, level);
      const t = createMock(db, level, { seed: 30 + i, now: (clock += 1000) });
      const items = stored(db, t.id).items.filter((q) => String(q.ref.id).includes("-h-integrated-"));
      const sizes = [...new Set(items.map((q) => seenKey(q)))].map((k) => items.filter((q) => seenKey(q) === k).length);
      expect(sizes).toEqual(level === 1 ? [1, 2] : [1, 1, 2]);
      const content = stored(db, t.id).items.filter((q) => q.ref.kind === "content");
      expect(countSeen(seenQuestions(db), content)).toBe(f.repeats);
      for (let k = 0; k < t.mock!.sections.length; k++) { mockStep(db, t.id, "start", clock); mockStep(db, t.id, "end", clock + 1); }
    }
  });

  it("are counted at the start and in the results", () => {
    const first = createMock(db, 5, { seed: 1, now: clock });
    expect(first.repeats).toEqual({ seen: 0, total: first.questions.length });
    expect(mockForecast(db, 5)).toMatchObject({ repeats: 0 });
    const rounds = Math.floor(contentItems(5, "listening").filter((i) => i.type === "quick").length / 6);
    for (let i = 0; i < rounds + 3; i++) take(db, 5, 50 + i);
    const f = mockForecast(db, 5);
    expect(f.repeats).toBe(f.total);
    const t = createMock(db, 5, { seed: 99, now: (clock += 1000) });
    expect(t.repeats).toEqual({ seen: f.total, total: t.questions.length });
    for (let i = 0; i < t.mock!.sections.length; i++) { mockStep(db, t.id, "start", clock); mockStep(db, t.id, "end", clock + 1); }
    expect(getTest(db, t.id)).toMatchObject({ finishedAt: expect.any(Number), repeats: { seen: f.total } });
  });

  it("don't include sections you never opened", () => {
    const t = createMock(db, 5, { seed: 3, now: clock });
    expect(seenQuestions(db).size).toBe(0);
    mockStep(db, t.id, "start", clock);
    const s = stored(db, t.id), opened = new Set(s.mock!.sections[0].ids);
    expect(new Set(seenQuestions(db).keys())).toEqual(new Set(s.items.filter((q) => opened.has(q.id)).map((q) => seenKey(q)!)));
  });

  it("carry over to another device through one ordinary settings row per test", () => {
    db.prepare(`UPDATE sync_control SET enabled = 1`).run();
    const a = take(db, 5, 7);
    const ops = db.prepare(`SELECT type, data FROM sync_outbox`).all() as { type: string; data: string }[];
    expect(new Set(ops.map((o) => o.type))).toEqual(new Set(["setting"]));
    expect(ops.length).toBeLessThanOrEqual(MOCK[5].sections.length);
    const phone = fixtureDb();
    for (const r of db.prepare(`SELECT key, value FROM settings`).all() as { key: string; value: string }[]) phone.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`).run(r.key, r.value);
    expect(new Set(seenQuestions(phone).keys())).toEqual(keys(db, a));
    const next = createMock(phone, 5, { seed: 7, now: clock + 1 });
    expect(next.repeats!.seen).toBe(0);
    expect([...keys(phone, next.id)].some((k) => keys(db, a).has(k))).toBe(false);
  });

  it("include tests taken before this was recorded, and practice tests", () => {
    const t = createTest(db, { level: 5, sections: ["reading"], count: 4, seed: 1, now: clock });
    const seen = keys(db, t.id);
    expect(new Set(seenQuestions(db).keys())).toEqual(seen);
    // An older version stored no row and no id.
    db.exec(`DELETE FROM settings; UPDATE practice_tests SET questions = json_remove(questions, '$.seenId', '$.repeats')`);
    expect(new Set(seenQuestions(db).keys())).toEqual(seen);
    expect(getTest(db, t.id).repeats).toBeUndefined();
    const q = t.questions[0];
    answerQuestion(db, t.id, { questionId: q.id, choice: 0 }, clock);
    expect(finishTest(db, t.id, clock).finishedAt).toBeTruthy();
    const more = contentQuestions(db, 5, "reading", 2, rng(5));
    expect(countSeen(seenQuestions(db), more)).toBe(0);
  });
});
