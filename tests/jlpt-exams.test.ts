// Mock exams (official structure) and official workbook papers: keys, timed sections, scoring.
import { describe, it, expect } from "vitest";
import { officialPapers } from "../server/jlptOfficial.ts";
import { MOCK } from "../server/jlptMock.ts";
import { answerQuestion, createOfficial, getTest, mockScore, mockStep, markup } from "../server/jlpt.ts";
import { fixtureDb } from "./fixture.ts";

describe("official workbook keys", () => {
  // Question counts per paper, from the official 正答表 ranges.
  const COUNTS: Record<string, number[]> = {
    "2018-1": [70, 37], "2018-2": [75, 32], "2018-3": [35, 39, 28], "2018-4": [35, 35, 28], "2018-5": [35, 32, 24],
    "2012-1": [69, 36], "2012-2": [75, 31], "2012-3": [33, 39, 27], "2012-4": [34, 35, 28], "2012-5": [33, 32, 24],
  };
  it("has every question of every paper, answers 1-4", () => {
    for (const [key, counts] of Object.entries(COUNTS)) {
      const [set, level] = key.split("-") as ["2018" | "2012", string];
      const papers = officialPapers(set, Number(level));
      expect(papers.map((p) => p.questions.length), key).toEqual(counts);
      for (const p of papers) for (const q of p.questions) expect(q.answer >= 0 && q.answer <= 3, `${key} ${q.label}`).toBe(true);
    }
  });
  it("splits language knowledge from reading where the official scoring does", () => {
    const n2 = officialPapers("2018", 2)[0].questions;
    expect(n2.filter((q) => q.scoring === "language").length).toBe(5 + 5 + 5 + 7 + 5 + 5 + 12 + 5 + 5);
    expect(n2.filter((q) => q.scoring === "reading").length).toBe(5 + 9 + 2 + 3 + 2);
    expect(officialPapers("2018", 5).flatMap((p) => p.questions).every((q) => q.scoring === "langread" || q.scoring === "listening")).toBe(true);
  });
  it("labels the two-question 統合理解 at the end of N1/N2 listening, and links 第一集 問題2 audio to sample2017", () => {
    const l = officialPapers("2018", 1)[1];
    expect(l.questions.slice(-4).map((q) => q.label)).toEqual(["5-1", "5-2", "5-3 質問1", "5-3 質問2"]);
    expect(officialPapers("2012", 3)[2].audio[1].url).toBe("https://www.jlpt.jp/samples/sample2017/mp3/N3Q2.mp3");
  });
});

describe("timed papers", () => {
  it("only accepts answers in the running paper, then scores against the official key", () => {
    const db = fixtureDb();
    const t0 = 1_000_000;
    const t = createOfficial(db, "2018", 5, { now: t0 });
    const [vocab, gr] = t.mock!.sections;
    expect(() => answerQuestion(db, t.id, { questionId: vocab.ids[0], choice: 0 }, t0)).toThrow(/not running/);
    mockStep(db, t.id, "start", t0);
    // First answer of the N5 2018 vocabulary paper is 4.
    answerQuestion(db, t.id, { questionId: vocab.ids[0], choice: 3 }, t0 + 1000);
    expect(() => answerQuestion(db, t.id, { questionId: gr.ids[0], choice: 0 }, t0 + 1000)).toThrow(/not running/);
    // Time runs out: the paper is over even without pressing End.
    expect(() => answerQuestion(db, t.id, { questionId: vocab.ids[1], choice: 0 }, t0 + 26 * 60_000)).toThrow(/not running/);
    mockStep(db, t.id, "start", t0 + 27 * 60_000);
    mockStep(db, t.id, "end", t0 + 28 * 60_000);
    mockStep(db, t.id, "start", t0 + 29 * 60_000);
    const done = mockStep(db, t.id, "end", t0 + 30 * 60_000);
    expect(done.finishedAt).not.toBeNull();
    const after = getTest(db, t.id);
    expect((after as { mockScore?: { sections: { key: string; correct: number }[] } }).mockScore!.sections.find((s) => s.key === "langread")!.correct).toBe(1);
  });

  it("maps raw scores onto the official ranges with minimums and pass mark", () => {
    const items = [
      { id: "a", answer: 0, scoring: "langread" }, { id: "b", answer: 0, scoring: "langread" }, { id: "c", answer: 0, scoring: "listening" },
    ] as never[];
    const s = mockScore(5, items, { a: { choice: 0, ms: 0, at: 0 }, b: { choice: 1, ms: 0, at: 0 }, c: { choice: 0, ms: 0, at: 0 } });
    expect(s.sections.map((x) => [x.key, x.estimate, x.meetsMinimum])).toEqual([["langread", 60, true], ["listening", 60, true]]);
    expect(s.total).toBe(120);
    expect(s.passed).toBe(true);
    expect(MOCK[5].pass).toBe(80);
  });
});

describe("item markup", () => {
  it("underlines __marked__ words", () => {
    expect(markup("彼は__さっそく__始めた。")).toEqual([{ text: "彼は" }, { text: "さっそく", mark: "underline" }, { text: "始めた。" }]);
  });
});
