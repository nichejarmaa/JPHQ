// The rows of a kana chart grid: each row's label, then its cells (null = a gap, as in や · ゆ · よ).
// A row is one keyed group, so gaps in different rows never share a key. They did once: every switch
// between hiragana and katakana then left old gaps behind and pushed the last rows out of place.
import { Fragment, type ReactNode } from "react";
import type { Kana } from "../../../shared/kana.ts";

export function KanaRows({ rows, cellsOf, label, cell }: {
  rows: string[]; cellsOf: (row: string) => (Kana | null)[]; label: (row: string) => ReactNode; cell: (k: Kana | null, i: number) => ReactNode;
}) {
  return <>{rows.map((r) => <Fragment key={r}>{label(r)}{cellsOf(r).map(cell)}</Fragment>)}</>;
}
