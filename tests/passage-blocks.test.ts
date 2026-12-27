// Tables in practice passages keep their columns on a phone (shared/passageBlocks.ts).
import { describe, it, expect } from "vitest";
import { passageBlocks } from "../shared/passageBlocks.ts";
import { contentItems } from "../server/jlptContent.ts";

const kinds = (id: string, level: number) => passageBlocks(contentItems(level, "reading").find((i) => i.id === id)!.texts![0].body);

describe("passage blocks", () => {
  it("keeps a whole table together, including rows without a wide gap", () => {
    const tables = kinds("n4-r-info-01", 4).filter((b) => b.kind === "table");
    expect(tables).toHaveLength(1);
    expect(tables[0].lines).toHaveLength(7);
    expect(tables[0].lines[3]).toContain("子どもと　いっしょに");
  });

  it("leaves sentences, bullets and two-space lists to wrap, and puts signatures on the right", () => {
    expect(passageBlocks("一行目です。\n　対象：大人　　定員：10名\n　費用：無料　　会場：駅前")).toHaveLength(1);
    expect(passageBlocks("お元気ですか。\n　　　　　　　　　　　山下").at(-1)).toEqual({ kind: "right", lines: ["山下"] });
  });

  it("loses no text, and every information search with prices or times in columns gets a table", () => {
    for (const level of [5, 4, 3, 2, 1]) for (const part of ["reading", "language"] as const) for (const it of contentItems(level, part)) for (const t of it.texts ?? []) {
      const blocks = passageBlocks(t.body);
      expect(blocks.flatMap((b) => b.lines).map((l) => l.trim()), it.id).toEqual(t.body.split("\n").map((l) => l.trim()));
      if (/[^\s　]　{4,}[^\s　].*\n.*[^\s　]　{4,}[^\s　]/.test(t.body)) expect(blocks.some((b) => b.kind === "table"), it.id).toBe(true);
    }
  });
});
