import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { addItem, itemCards, submitReview } from "../server/srs.ts";
import { progress, rescheduleCard, resetCard, leeches } from "../server/progress.ts";
import { fixtureDb, uid } from "./fixture.ts";

const DAY = 86_400_000;
const MIN = 60_000;
// Fixed "now": 15 June 2026, 12:00 local. Days start at 04:00 (default rollover).
const NOW = new Date(2026, 5, 15, 12).getTime();
const at = (daysAgo: number, hour = 12) => { const d = new Date(NOW); d.setDate(d.getDate() - daysAgo); d.setHours(hour, 0, 0, 0); return d.getTime(); };

let db: DB;
beforeEach(() => { db = fixtureDb(); });

const card = (kind: "kanji" | "vocab", ref: string, dim: string) => itemCards(db, kind, ref).find((c) => c.dimension === dim)!;
// A review log written directly, as submitReview would record it.
function log(cardId: number, t: number, rating: number, stateBefore: number, stabilityAfter: number, dueAfter: number) {
  db.prepare(
    `INSERT INTO review_logs (id, card_id, rating, reviewed_at, mode, state_before, stability_before, stability_after, due_after, created_at)
     VALUES (?,?,?,?, 'scheduled', ?, 0, ?, ?, ?)`,
  ).run(uid(), cardId, rating, t, stateBefore, stabilityAfter, dueAfter, t);
}
const setCard = (id: number, state: number, status = "active", updatedAt = NOW) =>
  db.prepare(`UPDATE cards SET state = ?, status = ?, updated_at = ? WHERE id = ?`).run(state, status, updatedAt, id);

describe("maturity over time", () => {
  it("reconstructs learning → young → mature per dimension from the review log", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi"], now: at(20) });
    const m = card("kanji", "火", "kanji_meaning");
    const on = card("kanji", "火", "kanji_onyomi");
    log(m.id, at(10), 3, 0, 2.3, at(10) + 10 * MIN);        // learning step
    log(m.id, at(10) + 10 * MIN, 3, 1, 3, at(7));             // graduates: young
    log(m.id, at(7), 3, 2, 10, at(5));
    log(m.id, at(5), 3, 2, 25, at(-20));                      // stability ≥ 21: mature
    setCard(m.id, 2);
    log(on.id, at(3), 1, 0, 0.2, at(3) + MIN);                // still learning (last review, card state 1)
    setCard(on.id, 1);

    const p = progress(db, 14, NOW);
    const meaning = p.maturity.find((x) => x.dimension === "kanji_meaning")!.series;
    const onyomi = p.maturity.find((x) => x.dimension === "kanji_onyomi")!.series;
    const day = (daysAgo: number) => meaning[13 - daysAgo];
    expect(day(11)).toMatchObject({ learning: 0, young: 0, mature: 0 });
    expect(day(10)).toMatchObject({ learning: 0, young: 1, mature: 0 }); // end of that day: graduated
    expect(day(6)).toMatchObject({ young: 1, mature: 0 });
    expect(day(5)).toMatchObject({ young: 0, mature: 1 });
    expect(day(0)).toMatchObject({ young: 0, mature: 1 });
    // The reading dimension is separate: its learning card never shows up under meaning.
    expect(onyomi[13 - 4]).toMatchObject({ learning: 0 });
    expect(onyomi[13 - 3]).toMatchObject({ learning: 1, young: 0, mature: 0 });
    expect(meaning.every((d) => d.learning === 0)).toBe(true);
  });

  it("counts marked-known cards from when they were marked, and a reset card as no longer learned", () => {
    addItem(db, "kanji", "山", { dimensions: ["kanji_meaning"], now: at(20) });
    addItem(db, "kanji", "木", { dimensions: ["kanji_meaning"], now: at(20) });
    const known = card("kanji", "山", "kanji_meaning");
    setCard(known.id, 0, "known", at(4));
    const c = card("kanji", "木", "kanji_meaning");
    // Real reviews, then a reset 2 days ago.
    submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: at(8) });
    submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: at(8) + 10 * MIN });
    resetCard(db, c.id, at(2));
    expect(card("kanji", "木", "kanji_meaning").state).toBe(0);
    expect((db.prepare(`SELECT count(*) n FROM review_logs WHERE card_id = ?`).get(c.id) as { n: number }).n).toBe(2); // history kept

    const s = progress(db, 14, NOW).maturity.find((x) => x.dimension === "kanji_meaning")!.series;
    expect(s[13 - 5].known).toBe(0);
    expect(s[13 - 4].known).toBe(1);
    expect(s[13 - 8].young).toBe(1);
    expect(s[13 - 3].young).toBe(1);
    expect(s[13 - 2].young).toBe(0); // reset
  });
});

describe("retention", () => {
  it("is the non-Again share of reviews of cards in review state, per dimension and window", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi"], now: at(60) });
    const m = card("kanji", "火", "kanji_meaning");
    const on = card("kanji", "火", "kanji_onyomi");
    log(m.id, at(50), 3, 0, 2, at(50) + MIN);               // learning reviews never count
    log(m.id, at(50) + MIN, 1, 1, 1, at(49));
    for (const [d, r] of [[2, 3], [3, 4], [4, 2], [5, 1], [20, 1], [40, 3]] as const) log(m.id, at(d), r, 2, 5, at(d - 1));
    log(on.id, at(2), 1, 2, 1, at(1));                        // other dimension

    const p = progress(db, 90, NOW);
    const r = p.retention.find((x) => x.dimension === "kanji_meaning")!;
    expect(r.last7).toMatchObject({ n: 4, passed: 3, rate: 0.75 });
    expect(r.last30).toMatchObject({ n: 5, passed: 3, rate: 0.6 });
    expect(r.last90).toMatchObject({ n: 6, passed: 4 });
    expect(r.weekly.reduce((s, w) => s + w.n, 0)).toBe(6);
    expect(r.weekly.at(-1)).toMatchObject({ n: 4, passed: 3 }); // the last 7 days
    expect(p.retention.find((x) => x.dimension === "kanji_onyomi")!.last7).toMatchObject({ n: 1, passed: 0, rate: 0 });
  });

  it("handles an empty history and an empty drill log", () => {
    const p = progress(db, 30, NOW);
    expect(p.maturity).toEqual([]);
    expect(p.retention).toEqual([]);
    expect(p.drills).toEqual([]);
    expect(p.activity).toHaveLength(30);
    expect(p.leeches).toEqual([]);
  });

  it("summarises drill accuracy per drill and key", () => {
    const ins = db.prepare(`INSERT INTO practice_log (drill, key, correct, at) VALUES (?,?,?,?)`);
    ins.run("particles", "に", 0, at(1)); ins.run("particles", "に", 1, at(1)); ins.run("particles", "は", 1, at(2));
    ins.run("conjugation", "て形", 1, at(20));
    const d = progress(db, 30, NOW).drills;
    expect(d.map((x) => x.drill)).toEqual(["particles", "conjugation"]);
    expect(d[0]).toMatchObject({ n: 3, passed: 2 });
    expect(d[0].keys[0]).toMatchObject({ key: "に", n: 2, passed: 1, rate: 0.5 });
  });
});

describe("struggling items", () => {
  it("lists cards with the most lapses per dimension, with a link", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning"], now: at(30) });
    const m = card("kanji", "火", "kanji_meaning");
    log(m.id, at(9), 1, 2, 1, at(8)); log(m.id, at(8), 1, 2, 1, at(7)); log(m.id, at(7), 3, 2, 2, at(5));
    const l = leeches(db);
    expect(l[0]).toMatchObject({ dimension: "kanji_meaning" });
    expect(l[0].items[0]).toMatchObject({ text: "火", lapses: 2, agains: 2, reviews: 3, href: "/kanji/%E7%81%AB" });
  });
});

describe("manual reschedule", () => {
  it("moves the due date and keeps the memory state", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning"] });
    const c = card("kanji", "火", "kanji_meaning");
    const t = Date.now();
    submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: t - 20 * MIN });
    submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: t - 10 * MIN });
    const before = JSON.parse(card("kanji", "火", "kanji_meaning").fsrs);
    const target = t + 7 * DAY;
    rescheduleCard(db, c.id, target, t);
    const row = card("kanji", "火", "kanji_meaning");
    const after = JSON.parse(row.fsrs);
    expect(row.due_at).toBe(target);
    expect(new Date(after.dueAt).getTime()).toBe(target);
    expect(after.stability).toBe(before.stability);
    expect(after.difficulty).toBe(before.difficulty);
    expect(row.state).toBe(before.state);
    // A past date means "due now".
    rescheduleCard(db, c.id, t - DAY, t);
    expect(card("kanji", "火", "kanji_meaning").due_at).toBe(t);
  });

  it("refuses new cards and absurd dates", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi"] });
    const c = card("kanji", "火", "kanji_meaning");
    expect(() => rescheduleCard(db, c.id, Date.now() + DAY)).toThrow(/hasn't been studied/);
    submitReview(db, { id: uid(), cardId: c.id, rating: 3, reviewedAt: Date.now() });
    expect(() => rescheduleCard(db, c.id, Date.now() + 11 * 365 * DAY)).toThrow(/10 years/);
    expect(() => rescheduleCard(db, c.id, Date.now() - 30 * DAY)).toThrow(/past/);
    expect(() => rescheduleCard(db, 9999, Date.now())).toThrow(/No card/);
  });
});
