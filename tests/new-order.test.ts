// Today's new cards: chosen in the order they were added, shown shuffled unless newInOrder is on.
import { describe, it, expect } from "vitest";
import { queue } from "../server/srs.ts";
import { studyKana } from "../server/kana.ts";
import { updateSettings } from "../server/settings.ts";
import { rng } from "../server/basics/log.ts";
import { fixtureDb } from "./fixture.ts";

const ROW = ["あ", "い", "う", "え", "お", "か", "き", "く", "け", "こ"];

describe("new card order", () => {
  it("shuffles today's new cards but picks them in the order added", () => {
    const db = fixtureDb();
    studyKana(db, [...ROW, "さ", "し", "す", "せ", "そ"]);
    updateSettings(db, { newPerDay: 10 });
    const shown = queue(db, { kind: "kana", rng: rng(4) }).cards.map((c) => c.ref);
    expect([...shown].sort()).toEqual([...ROW].sort());  // the first ten added, not さ row
    expect(shown).not.toEqual(ROW);
  });
  it("keeps the added order when newInOrder is on", () => {
    const db = fixtureDb();
    studyKana(db, ROW);
    updateSettings(db, { newPerDay: 10, newInOrder: true });
    expect(queue(db, { kind: "kana" }).cards.map((c) => c.ref)).toEqual(ROW);
  });
});
