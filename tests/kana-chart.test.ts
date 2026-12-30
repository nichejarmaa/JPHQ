// The kana chart grid: rows line up after switching between hiragana and katakana, and Japanese text
// uses fonts that give kana their full width.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { KanaRows } from "../src/components/kana/KanaRows.tsx";
import { BASIC_ROWS, COMBO_ROWS, VOICED_ROWS, comboRow, gridRow } from "../src/components/kana/logic.ts";
import type { Kana, KanaScript } from "../shared/kana.ts";

// React matches old and new children by key within each list, so every list needs keys of its own.
function lists(node: ReactNode): ReactElement[][] {
  if (Array.isArray(node)) return [node.filter((x) => isValidElement(x)), ...node.filter((x) => Array.isArray(x) || isValidElement(x)).flatMap((x) => (Array.isArray(x) ? lists(x) : lists((x as ReactElement<{ children?: ReactNode }>).props.children)))];
  return isValidElement(node) ? lists((node as ReactElement<{ children?: ReactNode }>).props.children) : [];
}

describe("the kana chart grid", () => {
  const grids: [string, string[], (s: KanaScript, r: string) => (Kana | null)[], number][] = [
    ["basic", BASIC_ROWS, (s, r) => gridRow(s, "basic", r), 5],
    ["voiced", VOICED_ROWS, (s, r) => gridRow(s, "voiced", r), 5],
    ["combinations", COMBO_ROWS, comboRow, 3],
  ];
  // The chart's own keys: the kana, or its place in the row for a gap (src/pages/kana/KanaChart.tsx).
  const cell = (k: Kana | null, i: number) => createElement("div", { key: k ? k.kana : i });

  for (const [name, rows, of, width] of grids) for (const script of ["hiragana", "katakana"] as const) {
    it(`${name}, ${script}: full rows, and no two cells of a list share a key`, () => {
      for (const r of rows) expect(of(script, r), r).toHaveLength(width);
      const tree = KanaRows({ rows, cellsOf: (r) => of(script, r), label: (r) => r, cell });
      const keyed = lists(tree).filter((l) => l.some((x) => x.key !== null));
      expect(keyed).toHaveLength(rows.length + 1);
      for (const l of keyed) expect(new Set(l.map((x) => x.key)).size).toBe(l.length);
      expect(Children.count(tree.props.children)).toBe(rows.length);
    });
  }
});

it("Japanese text never uses a Windows menu font with squeezed kana", () => {
  const css = readFileSync(join(import.meta.dirname, "..", "src", "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect(css).not.toMatch(/(Yu Gothic|Meiryo) UI/);
  const sans = /--font-sans:([^;]+);/.exec(css)![1];
  expect(sans.indexOf("system-ui")).toBeGreaterThan(sans.indexOf("Meiryo"));
});
