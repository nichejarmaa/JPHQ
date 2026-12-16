// Radicals: which part of a kanji counts as its meaning part, which radicals you know, and how
// known radicals reorder the next few words on the path (never past frequency order further on).
import { beforeEach, describe, expect, it } from "vitest";
import { fixtureDb, WORDS } from "./fixture.ts";
import type { DB } from "../server/core/db.ts";
import { addItem } from "../server/srs.ts";
import { knownRadicals, listRadicals, radicalIndex, studyNextRadicals } from "../server/radicals.ts";
import { nextWords } from "../server/learn.ts";
import { lesson } from "../server/lesson.ts";

let db: DB;
beforeEach(() => {
  db = fixtureDb();
  const k = db.prepare(`INSERT INTO kanji (literal, strokes, grade, freq, jlpt_old, radical, common_words, reuse, data) VALUES (?,4,1,?,4,1,0,0,?)`);
  k.run("来", 120, JSON.stringify({ meanings: ["come"], on: ["ライ"], kun: ["く.る"], nanori: [] }));
  k.run("海", 200, JSON.stringify({ meanings: ["sea"], on: ["カイ"], kun: ["うみ"], nanori: [] }));
  k.run("池", 800, JSON.stringify({ meanings: ["pond"], on: ["チ"], kun: ["いけ"], nanori: [] }));
  const c = db.prepare(`INSERT INTO kanji_components (kanji, component, role, source) VALUES (?,?,?,?)`);
  for (const [kanji, radical] of [["休", "人"], ["本", "木"], ["木", "木"], ["来", "木"], ["海", "水"], ["池", "水"], ["火", "火"], ["炎", "火"]]) c.run(kanji, radical, "classical_radical", "kanjidic2");
  for (const p of "丨二亠木米") c.run("来", p, "element", "kradfile");
  for (const [kanji, parts, sound] of [["海", "⺡毋", "毎"], ["池", "⺡也", "也"]]) {
    for (const p of parts) c.run(kanji, p, "element", "kradfile");
    c.run(kanji, sound, "phonetic", "kanjium");
  }
  c.run("木", "木", "element", "kradfile");
});

const seen = (kind: "kanji" | "radical", ref: string) => {
  addItem(db, kind, ref, {});
  db.prepare(`UPDATE cards SET state = 2 WHERE item_id = (SELECT id FROM items WHERE kind = ? AND ref = ?)`).run(kind, ref);
};

describe("radical index", () => {
  it("counts the radical as the meaning part of sound compounds, small compounds and the radical itself", () => {
    const { ofKanji } = radicalIndex(db);
    expect(ofKanji.get("海")).toEqual({ radical: "水", form: "氵" }); // shown as the everyday 氵, not ⺡
    expect(ofKanji.get("休")).toEqual({ radical: "人", form: "亻" });
    expect(ofKanji.get("木")).toEqual({ radical: "木", form: "木" });
  });
  it("doesn't claim a meaning for a radical assigned by convention to a jumble of strokes", () => {
    expect(radicalIndex(db).ofKanji.has("来")).toBe(false);
  });
  it("lists radicals by how many common kanji use them, with their usual form", () => {
    const list = listRadicals(db);
    const water = list.find((r) => r.radical === "水")!;
    expect(water).toMatchObject({ form: "氵", count: 2, mastery: "none", known: false });
    expect(list.find((r) => r.radical === "人")).toBeUndefined(); // one kanji isn't enough to list
  });
});

describe("known radicals", () => {
  it("are radicals studied, and radicals that are a kanji you study", () => {
    expect(knownRadicals(db).size).toBe(0);
    seen("radical", "水");
    seen("kanji", "木");
    expect([...knownRadicals(db)].sort()).toEqual(["木", "水"]);
  });
  it("are only added when asked, most useful first", () => {
    db.prepare(`INSERT INTO kanji (literal, strokes, grade, freq, jlpt_old, radical, common_words, reuse, data) VALUES ('泳',8,3,900,4,1,0,0,'{"meanings":["swim"],"on":[],"kun":[],"nanori":[]}')`).run();
    const c = db.prepare(`INSERT INTO kanji_components (kanji, component, role, source) VALUES ('泳',?,?,'x')`);
    c.run("水", "classical_radical"); c.run("⺡", "element"); c.run("永", "element"); c.run("永", "phonetic");
    expect(studyNextRadicals(db, 1)).toEqual(["氵"]); // three kanji beat two
    expect(lesson(db, "all").cards.some((c) => c.kind === "radical")).toBe(false); // Everything never adds radicals
  });
});

describe("word path with radicals", () => {
  beforeEach(() => {
    const set = db.prepare(`UPDATE dict_entries SET jlpt = ?, freq_rank = ? WHERE id = ?`);
    set.run(5, 1, Number(WORDS.hi.id));
    set.run(5, 2, Number(WORDS.yama.id));
    set.run(5, 3, Number(WORDS.yasumi.id));
  });
  const order = () => nextWords(db).map((w) => w.text);

  it("is frequency order when no radical fits", () => {
    expect(order()).toEqual(["火", "山", "休み"]);
  });
  it("moves a word forward when its new kanji are built on radicals you know", () => {
    addItem(db, "radical", "人", {});
    db.prepare(`UPDATE cards SET status = 'known' WHERE dimension = 'radical_meaning'`).run();
    expect(order()).toEqual(["休み", "火", "山"]);
    expect(nextWords(db)[0].radicals).toEqual([{ kanji: "休", form: "亻", name: "person" }]);
  });
  it("never pulls a word from a later JLPT level ahead", () => {
    db.prepare(`UPDATE dict_entries SET jlpt = 4 WHERE id = ?`).run(Number(WORDS.yasumi.id));
    seen("radical", "人");
    expect(order()).toEqual(["火", "山", "休み"]);
  });
});
