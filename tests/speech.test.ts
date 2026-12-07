// Speech input: what was heard against what you meant, by reading (kanji choices and punctuation
// don't count), and the diff behind the score.
import { describe, expect, it } from "vitest";
import { compareSpoken, diffChars, matchScore } from "../server/speech.ts";

describe("spoken answer check", () => {
  it("diffs characters into same / missing / extra runs", () => {
    expect(diffChars("おさけはよくのみます", "おさけはのみますか")).toEqual([
      { t: "same", text: "おさけは" }, { t: "missing", text: "よく" }, { t: "same", text: "のみます" }, { t: "extra", text: "か" },
    ]);
    expect(matchScore(diffChars("あいう", "あいう"))).toBe(100);
    expect(matchScore(diffChars("あいう", ""))).toBe(0);
  });

  it("compares by reading: a different kanji with the same reading still matches", async () => {
    const c = await compareSpoken(["男女館の友情って成立すると思いますか?"], "男女間の友情って成立すると思いますか？");
    expect(c.score).toBe(100);
    expect(c.diff).toEqual([{ t: "same", text: c.expectedReading }]);
  });

  it("picks the recogniser's guess that matches best and marks what wasn't heard", async () => {
    const c = await compareSpoken(["お酒は飲まれますか", "お酒はよく飲まれますか"], "お酒はよく飲まれますか。");
    expect(c.heard).toBe("お酒はよく飲まれますか");
    expect(c.score).toBe(100);
    const partial = await compareSpoken(["お酒は飲まれますか"], "お酒はよく飲まれますか。");
    expect(partial.diff.filter((p) => p.t === "missing").map((p) => p.text)).toEqual(["よく"]);
    expect(partial.score).toBeLessThan(100);
  });
});
