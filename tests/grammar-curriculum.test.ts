// The grammar curriculum files (content/grammar): ids are what learners' cards are keyed on, and a
// point's place in the file is when it is taught, so both are checked here. The N5 verb-form
// lessons are also checked word by word against the conjugation rules.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import type { DB } from "../server/db.ts";
import { conjugate, FORMS, GROUP_LABEL, groupOf, type ConjClass, type Form } from "../server/basics/conjugate.ts";
import { conjugationQuestion } from "../server/basics/conjugation.ts";
import { listGrammar, type GrammarData } from "../server/grammar.ts";
import { lesson } from "../server/lesson.ts";
import { addItem, itemCards, submitReview } from "../server/srs.ts";
import { fixtureDb, uid } from "./fixture.ts";

const LEVELS = [5, 4, 3, 2, 1];
const load = (l: number) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "content", "grammar", `n${l}.json`), "utf8")) as GrammarData[];
const all = new Map(LEVELS.map((l) => [l, load(l)]));
const n5 = all.get(5)!, at = (id: string) => n5.findIndex((g) => g.id === `n5-${id}`), point = (id: string) => n5[at(id)];

// Every N5 id released so far. Never remove or rename one: people have cards on them.
const RELEASED = `wa ga wo ni de he mo mo-mo no to ya ka-or kara-made ka yo-ne da-desu kore-sore kono-sono koko-soko dochira question-words
  dou-ikaga tachi o-go i-adjectives na-adjectives adj-before-noun no-pronoun masu nai-form nakatta ta-form noun-modifier nanika nanimo counters
  ikura-ikutsu goro gurai-about juu-chuu ni-kai masen-ka mashou tai hoshii wo-kudasai ni-suru te-kudasai te-iru mou mada amari zenzen te-mo-ii
  te-wa-ikenai te-kara mae-ni ta-ato-de tari naide-kudasai nakereba-naranai ku-naru adverb-form aru-iru kara-reason doushite kedo conjunctions
  deshou yori-hou-ga to-dochira ichiban ni-iku ga-object te-sequence dake shika-nai n-desu`.split(/\s+/);

// What each lesson needs to have been taught already.
const NEEDS: Record<string, string[]> = {
  "da-desu": ["ka", "kore-sore", "question-words", "i-adjectives", "na-adjectives"],
  "i-adjectives": ["adj-before-noun", "nakatta", "ku-naru", "adverb-form", "te-sequence", "te-mo-ii", "tari", "yori-hou-ga", "ichiban", "amari", "no-pronoun"],
  "na-adjectives": ["adj-before-noun", "nakatta", "te-sequence", "ku-naru"],
  "plain-form": ["verb-types", "mae-ni", "noun-modifier", "no-pronoun", "deshou", "n-desu", "kara-reason", "kedo", "dake"],
  "verb-types": ["nai-form", "te-form", "ta-form", "masu"],
  "nai-form": ["nakatta", "nanimo", "mada", "amari", "zenzen", "naide-kudasai", "nakereba-naranai", "shika-nai", "noun-modifier"],
  "nakatta": ["masu"],
  "te-form": ["ta-form", "te-sequence", "te-kudasai", "te-iru", "te-mo-ii", "te-wa-ikenai", "te-kara"],
  "ta-form": ["masu", "mou", "ta-ato-de", "tari", "noun-modifier", "no-pronoun", "n-desu"],
  "masu": ["masen-ka", "mashou", "tai", "ni-iku", "ni-suru", "question-words", "dou-ikaga", "mou", "aru-iru"],
  "aru-iru": ["ikura-ikutsu"],
  "te-iru": ["mada", "noun-modifier"],
  "te-sequence": ["te-mo-ii"], // 高くてもいい, 学生でもいい
  "noun-modifier": ["no-pronoun"], // 昨日買ったの
  "te-kudasai": ["naide-kudasai"],
  "question-words": ["nanika", "nanimo", "dochira", "doushite"],
  "counters": ["wo-kudasai", "ni-kai", "gurai-about"],
  "n-desu": ["doushite"], "kara-reason": ["doushite"],
  "dochira": ["to-dochira", "yori-hou-ga"], "yori-hou-ga": ["to-dochira"],
};

describe("grammar curriculum files", () => {
  it("keep every released N5 id, with unique ids everywhere", () => {
    expect(RELEASED).toHaveLength(78);
    for (const id of RELEASED) expect(at(id), id).toBeGreaterThanOrEqual(0);
    const ids = [...all.values()].flat().map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of LEVELS) for (const g of all.get(l)!) {
      expect(g.level, g.id).toBe(l);
      for (const x of [...(g.similar ?? []), ...(g.contrasts ?? []).map((c) => c.with)]) expect(ids, `${g.id} → ${x}`).toContain(x);
      if (g.match) expect(() => new RegExp(g.match!), g.id).not.toThrow();
    }
  });

  it("teach the forms in order, each before anything built on it", () => {
    const forms = ["plain-form", "verb-types", "nai-form", "nakatta", "te-form", "ta-form", "masu"].map(at);
    expect(forms).toEqual(forms.map((_, i) => forms[0] + i)); // one after another
    for (const [first, later] of Object.entries(NEEDS)) for (const l of later) {
      expect(at(first), first).toBeGreaterThanOrEqual(0);
      expect(at(l), `${first} must come before ${l}`).toBeGreaterThan(at(first));
    }
    // Anything whose formation names a form comes after the lesson that builds it.
    for (const [i, g] of n5.entries()) for (const [re, id] of [[/て-form/, "te-form"], [/た-form/, "ta-form"], [/ない-form|negative (verb|adjective)/, "nai-form"], [/without ます/, "masu"], [/plain (verb|form|or)/, "plain-form"]] as const) {
      if (g.formation.some((f) => re.test(f))) expect(i, `${g.id} uses ${id}`).toBeGreaterThanOrEqual(at(id));
    }
  });

  const VERB: Record<string, ConjClass> = {
    食べる: "v1", 見る: "v1", 起きる: "v1", 寝る: "v1", 買う: "v5u", 待つ: "v5t", 帰る: "v5r", 作る: "v5r", 知る: "v5r", 読む: "v5m", 飲む: "v5m", 遊ぶ: "v5b", 死ぬ: "v5n",
    書く: "v5k", 聞く: "v5k", 行く: "v5k-s", 泳ぐ: "v5g", 急ぐ: "v5g", 話す: "v5s", 貸す: "v5s", する: "vs-i", 来る: "vk", 分かる: "v5r", 乗る: "v5r", 入る: "v5r", 切る: "v5r", 走る: "v5r", 要る: "v5r",
  };
  it.each<[string, Form]>([["masu", "polite"], ["te-form", "te"], ["nai-form", "nai"]])("every worked example in %s is right", (id, form) => {
    const g = point(id);
    const pairs = [...`${g.formation.join("\n")}\n${g.explanation}`.matchAll(/([一-龯ぁ-ゖ]+?[うくぐすつぬぶむる])\s*→\s*([一-龯ぁ-ゖ]+)/g)].filter(([, v]) => VERB[v]);
    expect(pairs.length, `${id}: worked examples`).toBeGreaterThan(5);
    for (const [, v, made] of pairs) expect([...conjugate(v, VERB[v], form), ...(v === "来る" ? conjugate("くる", "vk", form) : [])], `${v} → ${made}`).toContain(made);
  });
  it("puts each example verb under its real type", () => {
    for (const f of point("verb-types").formation.slice(1)) {
      const type = f.includes("五段") ? "godan" : "ichidan";
      const verbs = Object.keys(VERB).filter((v) => f.split(":")[1].includes(v));
      expect(verbs.length, f).toBeGreaterThanOrEqual(3);
      for (const v of verbs) expect(groupOf(VERB[v]), v).toBe(type);
    }
  });

  it("links form lessons to filters the conjugation drill has", () => {
    const linked = n5.filter((g) => g.drill);
    expect(linked.map((g) => g.id)).toEqual(expect.arrayContaining(["n5-te-form", "n5-masu", "n5-nai-form", "n5-ta-form", "n5-nakatta", "n5-verb-types"]));
    for (const g of linked) {
      const p = new URLSearchParams(g.drill);
      expect([...p.keys()].every((k) => k === "forms" || k === "groups"), g.id).toBe(true);
      for (const f of p.get("forms")!.split(",")) expect(FORMS as readonly string[], g.id).toContain(f);
      for (const x of p.get("groups")?.split(",") ?? []) expect(Object.keys(GROUP_LABEL), g.id).toContain(x);
    }
  });
});

describe("a new teaching order", () => {
  const put = (db: DB, list: { id: string }[]) => {
    db.exec(`DELETE FROM grammar_points`);
    const ins = db.prepare(`INSERT INTO grammar_points (id, level, data, source_kind) VALUES (?, 5, ?, 'ai')`);
    list.forEach((g, order) => ins.run(g.id, JSON.stringify({ ...g, order })));
  };
  it("leaves cards and progress alone, and quick study goes on with what's missing", () => {
    const db = fixtureDb();
    put(db, RELEASED.map((id) => point(id))); // as it was before
    for (const id of ["n5-wa", "n5-masu", "n5-te-kudasai"]) addItem(db, "grammar", id);
    const card = itemCards(db, "grammar", "n5-masu")[0];
    submitReview(db, { id: uid(), cardId: card.id, rating: 3, reviewedAt: Date.now() });
    const before = JSON.stringify([db.prepare(`SELECT * FROM items`).all(), db.prepare(`SELECT * FROM cards`).all(), db.prepare(`SELECT * FROM review_logs`).all()]);

    put(db, n5);
    expect(JSON.stringify([db.prepare(`SELECT * FROM items`).all(), db.prepare(`SELECT * FROM cards`).all(), db.prepare(`SELECT * FROM review_logs`).all()])).toBe(before);
    const list = listGrammar(db, 5);
    expect(list.map((g) => g.id)).toEqual(n5.map((g) => g.id));
    expect(list.find((g) => g.id === "n5-masu")!.mastery).toBe("learning");

    // Someone who had studied everything gets exactly the new lessons next, in order.
    for (const id of RELEASED) addItem(db, "grammar", `n5-${id}`);
    db.exec(`UPDATE cards SET status = 'known'`);
    expect(lesson(db, "grammar").added).toBe(["plain-form", "verb-types"].map((id) => point(id).pattern).join("、"));
  });

  it("finds words for a linked filter", () => {
    const db = fixtureDb();
    db.prepare(`INSERT INTO dict_entries (id, common, jlpt, data) VALUES (1358280, 1, 5, ?)`).run(JSON.stringify({
      id: "1358280", kanji: [{ common: true, text: "食べる", tags: [] }], kana: [{ common: true, text: "たべる", tags: [], appliesToKanji: ["*"] }],
      sense: [{ partOfSpeech: ["v1", "vt"], gloss: [{ lang: "eng", text: "to eat" }], field: [], misc: [], dialect: [] }],
    }));
    const p = new URLSearchParams(point("te-form").drill);
    expect(conjugationQuestion(db, { forms: p.get("forms")!.split(",") as Form[], groups: p.get("groups")!.split(",") as never })).toMatchObject({ form: "te" });
  });
});
