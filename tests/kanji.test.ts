import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { addItem, itemCards, setCardStatus } from "../server/srs.ts";
import { graphFor, kanjiDetail, recommend } from "../server/kanji.ts";
import { search, getWord } from "../server/dict.ts";
import { componentDisplay, radicalChar, isKanji } from "../server/import/components.ts";
import { fixtureDb } from "./fixture.ts";

let db: DB;
beforeEach(() => { db = fixtureDb(); });

describe("components", () => {
  it("maps KRADFILE stand-ins to the real radical forms", () => {
    expect(componentDisplay("化")).toBe("⺅");
    expect(componentDisplay("込")).toBe("⻌");
    expect(componentDisplay("｜")).toBe("丨");
    expect(componentDisplay("木")).toBe("木");
  });
  it("turns Kangxi radical numbers into ordinary characters", () => {
    expect(radicalChar(86)).toBe("火");
    expect(radicalChar(1)).toBe("一");
    expect(radicalChar(75)).toBe("木");
  });
  it("recognises kanji", () => {
    expect(isKanji("火")).toBe(true);
    expect(isKanji("か")).toBe(false);
    expect(isKanji("々")).toBe(false);
  });
});

describe("graph", () => {
  it("links a kanji to its elements, siblings, kanji containing it and compound partners", () => {
    const g = graphFor(db, "火");
    const has = (kind: string, a: string, b: string) => g.edges.some((e) => e.kind === kind && e.source === a && e.target === b);
    expect(has("element", "k:炎", "k:火")).toBe(true); // 炎 contains 火
    expect(g.edges.find((e) => e.kind === "compound" && [e.source, e.target].includes("k:山"))?.label).toBe("火山 volcano");
    expect(g.edges.some((e) => e.kind === "compound" && [e.source, e.target].includes("k:事"))).toBe(true);
    expect(g.nodes.find((n) => n.id === "k:火")).toMatchObject({ meaning: "fire", mastery: "none" });
  });

  it("uses component nodes for non-kanji elements and kanji nodes otherwise", () => {
    const g = graphFor(db, "休");
    expect(g.nodes.find((n) => n.id === "c:⺅")?.kind).toBe("component");
    expect(g.edges.some((e) => e.kind === "element" && e.source === "k:休" && e.target === "k:木")).toBe(true);
    expect(g.edges.some((e) => e.kind === "element" && e.source === "k:本" && e.target === "k:木")).toBe(true); // shares 木
  });

  it("can show words as their own nodes", () => {
    const g = graphFor(db, "火", { words: true });
    expect(g.nodes.some((n) => n.kind === "word" && n.label === "火山")).toBe(true);
    expect(g.edges.every((e) => e.kind !== "compound")).toBe(true);
  });

  it("reports mastery on nodes", () => {
    addItem(db, "kanji", "山", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    setCardStatus(db, itemCards(db, "kanji", "山").find((c) => c.dimension === "kanji_meaning")!.id, "known");
    const g = graphFor(db, "火");
    expect(g.nodes.find((n) => n.id === "k:山")).toMatchObject({ mastery: "known", readingMastery: "new" });
  });

  it("returns an empty graph for unknown characters", () => {
    expect(graphFor(db, "x")).toEqual({ nodes: [], edges: [] });
  });
});

describe("kanji detail", () => {
  it("includes elements (component or kanji) and words", () => {
    const d = kanjiDetail(db, "休")!;
    expect(d.elements).toContainEqual({ literal: "⺅", component: true });
    expect(d.elements.some((e) => e.literal === "木" && !("component" in e))).toBe(true);
    expect(d.siblings.map((s) => s.literal)).toContain("本");
    expect(d.words.map((w) => w.text)).toContain("休み");
  });
});

describe("recommend", () => {
  it("skips studied kanji and kanji with no frequency or common words", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    const lits = recommend(db, 50).map((k) => k.literal);
    expect(lits).not.toContain("火");
    expect(lits).not.toContain("込");
  });

  it("boosts kanji that complete almost-readable words", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    setCardStatus(db, itemCards(db, "kanji", "火").find((c) => c.dimension === "kanji_meaning")!.id, "known");
    const yama = recommend(db, 50).find((k) => k.literal === "山")!;
    // 火山 (only 山 missing) and 山 itself.
    expect(yama.reasons).toContain("completes 2 common words you can almost read");
    // 今日 still needs two unknown kanji, so neither gets an unlock from it.
    expect(recommend(db, 50).find((k) => k.literal === "今")!.reasons.join()).not.toMatch(/completes/);
  });

  it("mentions known parts", () => {
    addItem(db, "kanji", "木", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    setCardStatus(db, itemCards(db, "kanji", "木").find((c) => c.dimension === "kanji_meaning")!.id, "known");
    expect(recommend(db, 50).find((k) => k.literal === "本")!.reasons).toContain("you know its part 木");
  });
});

describe("dictionary", () => {
  it("searches by romaji, kana, kanji and English", () => {
    expect(search(db, "kazan")[0].text).toBe("火山");
    expect(search(db, "かざん")[0].text).toBe("火山");
    expect(search(db, "火")[0].text).toBe("火");
    expect(search(db, "volcano")[0].id).toBe(1193910);
    expect(search(db, "  ")).toEqual([]);
  });
  it("loads full entries", () => {
    expect(getWord(db, 1579110)?.word.kana[0].tags).toContain("gikun");
    expect(getWord(db, 1)).toBeNull();
  });
});
