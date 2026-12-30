// JFT-Basic: every form has the official shape, content is complete, and the score is only an estimate.
import { describe, expect, it } from "vitest";
import { autoMock } from "../shared/exams/auto.ts";
import { deadline, nextPart, type Attempt } from "../shared/exams/attempt.ts";
import { gaps } from "../shared/exams/annotate.ts";
import { JFT_DAYS, JFT_GLOSSARY, JFT_ITEMS, JFT_MOCKS, JFT_ORDER, jftEstimate, jftItems, jftMock, jftScreen } from "../shared/exams/jft.ts";
import { markPart, questionsOf, seeded } from "../shared/exams/types.ts";
import { dayCell } from "../shared/exams/jft.ts";

describe("JFT-Basic", () => {
  it("has 12 questions in each section of every mock and of the practice set", () => {
    const seen = new Set<string>();
    for (const form of [...JFT_MOCKS, 0]) for (const sec of JFT_ORDER) expect(jftItems(form, sec).reduce((n, x) => n + x.qs.length, 0), `${form} ${sec}`).toBe(12);
    for (const m of JFT_MOCKS) {
      const f = jftMock(m, 5);
      expect(f.parts.map((p) => [p.key, !!p.forward, p.minutes])).toEqual([["vocab", false, undefined], ["expr", false, undefined], ["listen", true, undefined], ["read", false, undefined]]);
      expect(f.minutes).toBe(60);
      for (const q of f.parts.flatMap(questionsOf)) { expect(seen.has(q.id)).toBe(false); seen.add(q.id); }
      expect(jftMock(m, 5)).toEqual(f);
      const all = Object.fromEntries(f.parts.flatMap(questionsOf).map((q) => [q.id, q.answer]));
      expect(f.parts.map((p) => markPart(p, all).correct)).toEqual([12, 12, 12, 12]);
    }
  });

  it("is complete: distinct choices, an explanation, something to read or hear, and no two items alike", () => {
    expect(new Set(JFT_ITEMS.map((x) => x.id)).size).toBe(JFT_ITEMS.length);
    const texts = JFT_ITEMS.map((x) => JSON.stringify([x.pic, x.sentence, x.talk, x.audio, x.doc]));
    expect(new Set(texts).size).toBe(texts.length);
    for (const x of JFT_ITEMS) {
      expect(!!(x.pic || x.sentence || x.talk || x.audio || x.doc), x.id).toBe(true);
      if (x.sec === "listen") expect(x.audio!.every((l) => "MFN".includes(l[2]!)), x.id).toBe(true);
      for (const q of x.qs) { expect(q.choices.length, x.id).toBe(x.sec === "expr" ? 4 : 3); expect(new Set(q.choices).size).toBe(q.choices.length); expect(q.why.length, x.id).toBeGreaterThan(8); if (x.qs.length > 1) expect(q.ask).toBeTruthy(); }
      const blanks = JSON.stringify([x.sentence, x.talk]).match(/＿+/g)?.length ?? 0;
      expect(blanks, x.id).toBe(["usage", "kanji", "grammar", "expression"].includes(x.cat) ? 1 : 0);
    }
  });

  it("puts the right choice in every place about equally often", () => {
    const at = [0, 0, 0];
    for (let s = 0; s < 40; s++) for (const x of JFT_ITEMS.filter((i) => i.sec !== "expr")) for (const q of jftScreen(x, seeded(s)).qs) at[q.answer]++;
    const n = at[0] + at[1] + at[2];
    for (const k of at) expect(k / n).toBeGreaterThan(0.3);
  });

  it("has a reading for every kanji", () => {
    for (const x of JFT_ITEMS) {
      const t = [x.sentence?.replace(/__/g, ""), ...(x.talk ?? []).flatMap((l) => l.slice(0, 2)), ...(x.audio ?? []).flatMap((l) => l.slice(0, 2)), x.doc?.title, x.doc?.body, x.doc?.note, ...x.qs.flatMap((q) => q.choices)].filter((s): s is string => !!s);
      for (const s of t) expect(gaps(s, JFT_GLOSSARY).filter((g) => /[㐀-鿿]/.test(g)), `${x.id}: ${s}`).toEqual([]);
      for (const c of (x.doc?.table ?? []).flat()) expect(gaps(c, dayCell(c) ? { ...JFT_DAYS } : JFT_GLOSSARY).filter((g) => /[㐀-鿿]/.test(g)), `${x.id}: ${c}`).toEqual([]);
    }
  });

  it("moves on one part at a time, however often a part is ended", () => {
    const f = jftMock(1, 1), car = autoMock(1, 1);
    const a: Attempt = { id: "a", exam: "jft", mock: 1, seed: 1, startedAt: 1000, part: 0, partAt: 1000, screen: 5, answers: {}, ms: {}, plays: {}, flags: [] };
    const once = nextPart(a, f, 0);
    expect(once).toMatchObject({ part: 1, screen: 0, partAt: 1000 });
    expect(nextPart(once, f, 0)).toBe(once);
    expect(nextPart({ ...a, part: 3 }, f, 3).part).toBe(3); // the last part ends the exam instead
    expect(deadline(once, f)).toBe(1000 + 60 * 60_000); // one clock for everything
    const practical = nextPart(a, car, 0);
    expect([deadline(a, car), practical.partAt, deadline(practical, car), deadline({ ...practical, partAt: 5000 }, car)]).toEqual([1000 + 60 * 60_000, null, null, 5000 + 20 * 60_000]);
  });

  it("estimates the score between 10 and 250, and says so only as a guess", () => {
    expect([jftEstimate(0, 48), jftEstimate(48, 48)].map((e) => e.score)).toEqual([10, 250]);
    expect(jftEstimate(38, 48)).toEqual({ score: 200, level: "A2.2", passed: true });
    expect(jftEstimate(37, 48)).toMatchObject({ level: "A2.1", passed: false });
    expect(jftEstimate(20, 48).level).toBeNull();
  });
});
