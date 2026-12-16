// The newer drills' rules: sound-pair spellings, loanword answers, finding a verb's form in a
// sentence, phrase chunking for unscramble, and stroke checking for writing.
import { describe, expect, it } from "vitest";
import { variants } from "../server/basics/sounds.ts";
import { matches } from "../server/basics/loanwords.ts";
import { findForm } from "../server/basics/verbpairs.ts";
import { chunk } from "../server/basics/unscramble.ts";
import { judge, matchesLater, resample, type Pt } from "../src/lib/strokes.ts";
import type { Token } from "../server/reader.ts";

const texts = (r: string, kind: string) => variants(r).filter((v) => v.kind === kind).map((v) => v.text);

describe("sound pairs", () => {
  it("finds each kind of one-sound difference from the plainer word", () => {
    expect(texts("おばさん", "long")).toContain("おばあさん");
    expect(texts("きて", "sokuon")).toContain("きって");
    expect(texts("びょういん", "yoon")).toContain("びよういん");
    expect(texts("てんき", "voicing")).toContain("でんき");
    expect(texts("とる", "long")).toContain("とおる");
  });
  it("never doubles a consonant at the start or after ん", () => {
    expect(texts("かさ", "sokuon")).toEqual(["かっさ"]);
    expect(texts("きんこ", "sokuon")).toEqual([]);
  });
});

describe("loanword answers", () => {
  it("accepts the gloss with case, spaces and a leading article ignored, and one typo in longer words", () => {
    expect(matches("The Computer", ["computer"])).toBe(true);
    expect(matches("computr", ["computer"])).toBe(true);
    expect(matches("ice cream", ["ice cream"])).toBe(true);
    expect(matches("ice", ["ice cream"])).toBe(false);
    expect(matches("bas", ["bus"])).toBe(false);
  });
});

describe("verb pairs", () => {
  const akeru = { id: 1, text: "開ける", reading: "あける", cls: "v1" as const, gloss: "to open" };
  const aku = { id: 2, text: "開く", reading: "あく", cls: "v5k" as const, gloss: "to open" };
  it("finds the form the sentence uses, longest first", () => {
    expect(findForm("窓を開けました。", akeru)).toMatchObject({ form: "polite_past", text: "開けました" });
    expect(findForm("ドアが開いた。", aku)).toMatchObject({ form: "ta", text: "開いた" });
    expect(findForm("ドアが開いた。", akeru)).toBeNull();
  });
});

describe("unscramble phrases", () => {
  const t = (surface: string, pos: string): Token => ({ surface, base: surface, reading: "", pos, entryId: null, mastery: "none" as Token["mastery"], readingMastery: "none" as Token["mastery"], isContent: pos !== "助詞" && pos !== "助動詞" });
  it("keeps particles and endings with their word, compounds and て-forms together", () => {
    const tokens = [t("友達", "名詞"), t("と", "助詞"), t("日本", "名詞"), t("語", "名詞"), t("を", "助詞"), t("勉強", "名詞"), t("し", "動詞"), t("て", "助詞"), t("いる", "動詞")];
    expect(chunk(tokens).map((c) => c.text)).toEqual(["友達と", "日本語を", "勉強", "している"]);
  });
});

describe("stroke checking", () => {
  const line = (x1: number, y1: number, x2: number, y2: number, n = 20): Pt[] =>
    Array.from({ length: n }, (_, i) => [x1 + ((x2 - x1) * i) / (n - 1), y1 + ((y2 - y1) * i) / (n - 1)] as Pt);
  const across = line(20, 50, 90, 50), down = line(55, 15, 55, 95);
  it("accepts a stroke drawn roughly in place, the right way", () => {
    expect(judge(line(22, 53, 88, 48, 7), across)).toBe("ok");
  });
  it("tells a stroke drawn backwards from one drawn wrong", () => {
    expect(judge(line(90, 50, 20, 50), across)).toBe("reversed");
    expect(judge(line(20, 90, 90, 90), across)).toBe("off");
    expect(judge(line(20, 50, 40, 50), across)).toBe("off"); // much too short
  });
  it("names the later stroke a drawn one matches", () => {
    expect(matchesLater(line(55, 15, 55, 95), [across, down], 0)).toBe(1);
  });
  it("resamples to evenly spaced points", () => {
    const r = resample([[0, 0], [10, 0], [10, 10]], 5);
    expect(r).toHaveLength(5);
    expect(r[2][0]).toBeCloseTo(10);
    expect(r[4]).toEqual([10, 10]);
  });
});
