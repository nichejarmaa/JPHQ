// The search box's page matching: what people type finds the page they mean.
import { describe, it, expect } from "vitest";
import { matchPages, PAGES } from "../src/lib/pages.ts";

const first = (q: string) => matchPages(q)[0]?.label;

describe("page search", () => {
  it("finds pages by what they are about, not only their name", () => {
    expect(first("numbers")).toBe("Numbers & time");
    expect(first("counters")).toBe("Numbers & time");
    expect(first("count")).toBe("Numbers & time");
    expect(first("particles")).toBe("Particles");
    expect(first("te form")).toBe("Conjugation");
    expect(first("mock")).toBe("Mock exam");
    expect(first("ocr")).toBe("Scan text");
    expect(first("hiragana")).toBe("Kana");
    expect(first("reminders")).toBe("Study reminders");
  });
  it("puts a name match before a keyword match", () => {
    expect(first("kana")).toBe("Kana");
    expect(first("review")).toBe("Review");
    expect(first("set")).toBe("Settings");
  });
  it("needs two letters for a prefix and three for a match inside a word", () => {
    expect(matchPages("c").every((p) => p.label.toLowerCase().startsWith("c"))).toBe(true);
    expect(matchPages("ount")).toEqual(expect.arrayContaining([PAGES.find((p) => p.label === "Numbers & time")]));
    expect(matchPages("zzz")).toEqual([]);
    expect(matchPages("  ")).toEqual([]);
  });
  it("caps the list", () => {
    expect(matchPages("s", 3).length).toBeLessThanOrEqual(3);
  });
});
