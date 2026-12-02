import { describe, it, expect, beforeEach } from "vitest";
import { openDb, type DB } from "../server/db.ts";
import {
  adjustBlock, clearPlan, currentSession, editSessionBlocks, endSession, ensureExampleTemplate, finishBlock, getPlan,
  listTemplates, pauseSession, resumeSession, saveTemplate, scalePlan, setPlan, skipBlock, startSession, studyStats,
  today, weekday, type Subject,
} from "../server/study.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

const MON = "2026-11-30"; // a Monday
const blocks = (spec: [Subject, number][]) => spec.map(([subject, minutes]) => ({ subject, minutes }));
const minutesOf = (p: { blocks: { subject: string; minutes: number }[] }) => Object.fromEntries(p.blocks.map((b) => [b.subject, b.minutes]));
const sum = (p: { blocks: { minutes: number }[] }) => p.blocks.reduce((s, b) => s + b.minutes, 0);

describe("plan resolution", () => {
  it("uses the day's own plan, else the weekday template, else nothing", () => {
    expect(weekday(MON)).toBe(1);
    expect(getPlan(db, MON).source).toBe("empty");

    const t = saveTemplate(db, { name: "Weekdays", weekdays: [1, 2, 3, 4, 5], blocks: blocks([["kanji", 25], ["grammar", 30]]) });
    expect(getPlan(db, MON)).toMatchObject({ source: "template", template: { id: t.id }, totalMinutes: 55 });
    expect(getPlan(db, "2026-11-29").source).toBe("empty"); // Sunday

    setPlan(db, MON, blocks([["immersion", 60]]), "mcp");
    expect(getPlan(db, MON)).toMatchObject({ source: "plan", origin: "mcp", totalMinutes: 60 });
    expect(clearPlan(db, MON).source).toBe("template");
  });

  it("gives each weekday to one template", () => {
    const a = saveTemplate(db, { name: "A", weekdays: [1, 2], blocks: blocks([["kanji", 10]]) });
    saveTemplate(db, { name: "B", weekdays: [2, 3], blocks: blocks([["grammar", 10]]) });
    expect(listTemplates(db).find((t) => t.id === a.id)!.weekdays).toEqual([1]);
    expect(getPlan(db, "2026-12-01").template?.name).toBe("B"); // Tuesday
  });

  it("creates the example template once, and not again after it is deleted", () => {
    ensureExampleTemplate(db);
    expect(listTemplates(db)).toHaveLength(1);
    expect(sum(listTemplates(db)[0])).toBe(155);
    db.exec(`DELETE FROM study_templates`);
    ensureExampleTemplate(db);
    expect(listTemplates(db)).toHaveLength(0);
  });
});

describe("scalePlan", () => {
  beforeEach(() => {
    setPlan(db, MON, blocks([["kanji", 25], ["vocabulary", 20], ["grammar", 30], ["listening", 20], ["immersion", 60]]));
  });

  it("hits the target exactly and keeps prioritized subjects whole", () => {
    const p = scalePlan(db, MON, 90, ["vocabulary", "kanji", "listening"]);
    expect(sum(p)).toBe(90);
    expect(minutesOf(p)).toMatchObject({ kanji: 25, vocabulary: 20, listening: 20 });
    expect((minutesOf(p).grammar ?? 0) + (minutesOf(p).immersion ?? 0)).toBe(25);
    expect(p.blocks.every((b) => b.minutes % 5 === 0)).toBe(true);
    expect(getPlan(db, MON).source).toBe("plan");
  });

  it("scales priorities down and drops the rest when they alone exceed the target", () => {
    const p = scalePlan(db, MON, 30, ["kanji", "grammar"]);
    expect(sum(p)).toBe(30);
    expect(Object.keys(minutesOf(p)).sort()).toEqual(["grammar", "kanji"]);
  });

  it("trims everything proportionally without priorities, and grows priorities only", () => {
    expect(sum(scalePlan(db, MON, 77))).toBe(77);
    setPlan(db, MON, blocks([["kanji", 20], ["grammar", 20]]));
    const p = scalePlan(db, MON, 60, ["kanji"]);
    expect(minutesOf(p)).toEqual({ kanji: 40, grammar: 20 });
  });

  it("reports prioritized subjects the day doesn't have", () => {
    expect(scalePlan(db, MON, 60, ["reading"]).missing).toEqual(["reading"]);
  });
});

describe("sessions", () => {
  const T0 = 1_800_000_000_000;
  const s = (sec: number) => T0 + sec * 1000;
  beforeEach(() => { setPlan(db, MON, blocks([["kanji", 10], ["vocabulary", 5], ["grammar", 5]])); });

  it("excludes paused time from actual time", () => {
    startSession(db, MON, T0);
    pauseSession(db, s(120));
    let v = currentSession(db, s(1200))!;          // 18 minutes paused
    expect(v.status).toBe("paused");
    expect(v.blocks[0].elapsedSeconds).toBe(120);
    resumeSession(db, s(1200));
    v = currentSession(db, s(1260))!;
    expect(v.status).toBe("running");
    expect(v.blocks[0].elapsedSeconds).toBe(180);
  });

  it("completes a block at its planned time and waits for the learner", () => {
    startSession(db, MON, T0);
    const v = currentSession(db, s(3600))!;          // walked away for an hour
    expect(v.blocks[0]).toMatchObject({ status: "done", actualSeconds: 600 });
    expect(v.status).toBe("paused");
    expect(v.current).toBe(1);
    expect(v.blocks[1].elapsedSeconds).toBe(0);
  });

  it("skip, finish early, adjust and end", () => {
    startSession(db, MON, T0);
    let v = adjustBlock(db, 5, undefined, s(60));
    expect(v.blocks[0].plannedSeconds).toBe(900);
    v = adjustBlock(db, -20, undefined, s(60));
    expect(v.blocks[0].plannedSeconds).toBe(60);     // never below a minute
    v = skipBlock(db, s(30));
    expect(v.blocks[0]).toMatchObject({ status: "skipped", actualSeconds: 30 });
    expect(v.blocks[1].runningSince).toBe(s(30));    // next one runs straight away
    v = finishBlock(db, s(90));
    expect(v.blocks[1]).toMatchObject({ status: "done", actualSeconds: 60 });
    v = endSession(db, s(100));
    expect(v.status).toBe("ended");
    expect(v.blocks[2]).toMatchObject({ status: "pending", actualSeconds: 10 });
    expect(currentSession(db, s(200))).toBeNull();
  });

  it("ends by itself after the last block and allows only one session at a time", () => {
    startSession(db, MON, T0);
    expect(() => startSession(db, MON, s(1))).toThrow(/already/);
    finishBlock(db, s(10));
    finishBlock(db, s(20));
    resumeSession(db, s(20));
    expect(currentSession(db, s(20 + 300))).toBeNull();
  });

  it("reorders, adds and removes upcoming blocks mid-session", () => {
    let v = startSession(db, MON, T0);
    const [k, voc, g] = v.blocks;
    v = editSessionBlocks(db, [
      { id: g.id, subject: "grammar", minutes: 15 },
      { subject: "custom", label: "Shadowing", minutes: 10 },
      { id: voc.id, subject: "vocabulary", minutes: 5 },
    ], s(120));
    expect(v.blocks.map((b) => b.subject)).toEqual(["kanji", "grammar", "custom", "vocabulary"]);
    expect(v.blocks[0]).toMatchObject({ id: k.id, status: "skipped", actualSeconds: 120 }); // removed after 2 min: kept as skipped
    expect(v.blocks[1]).toMatchObject({ runningSince: s(120), plannedSeconds: 900 });
    expect(v.blocks[2].label).toBe("Shadowing");
  });

  it("stats: planned vs actual per subject", () => {
    clearPlan(db, MON);
    const now = Date.now();
    const day = today(db, now);
    setPlan(db, day, blocks([["kanji", 10], ["grammar", 20]]));
    startSession(db, day, now);
    pauseSession(db, now + 4 * 60_000);
    const st = studyStats(db, 14, now + 10 * 60_000);
    expect(st.days).toHaveLength(14);
    const d = st.days.at(-1)!;
    expect(d.day).toBe(day);
    expect(d.subjects.kanji).toEqual({ planned: 10, actual: 4 });
    expect(d).toMatchObject({ planned: 30, actual: 4, sessions: 1 });
    expect(st.week.grammar).toEqual({ planned: 20, actual: 0 });
  });

  it("stats: a template doesn't make untouched past days look missed", () => {
    clearPlan(db, MON);
    saveTemplate(db, { name: "Every day", weekdays: [0, 1, 2, 3, 4, 5, 6], blocks: blocks([["kanji", 30]]) });
    const st = studyStats(db, 3);
    expect(st.days.map((d) => d.planned)).toEqual([0, 0, 30]);
  });
});
