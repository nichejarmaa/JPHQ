// Word-first path, the AnkiConnect bridge (Yomitan), user dictionaries, inbox and reading alignment.
import { describe, it, expect, beforeEach } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { fixtureDb } from "./fixture.ts";
import type { DB } from "../server/db.ts";
import { ankiConnectRoutes, run, findNotes } from "../server/routes/ankiconnect.ts";
import { importYomitanZip, lookupUserDicts, definitionText } from "../server/routes/userdict.ts";
import { addToInbox, listInbox } from "../server/routes/inbox.ts";
import { studyWord, nextWords, coverage } from "../server/learn.ts";
import { itemCards } from "../server/srs.ts";
import { align, candidateReadings } from "../server/import/align.ts";

let db: DB;
beforeEach(() => { db = fixtureDb(); });

const note = (expression: string, reading = "", sentence = "") => ({
  deckName: "Japanese HQ", modelName: "Japanese HQ",
  fields: { Expression: expression, Reading: reading, Meaning: "", Sentence: sentence, SentenceTranslation: "", Audio: "", Source: "https://example.com/page", Notes: "" },
});

describe("word-first studying", () => {
  it("adding a word adds only the meaning card of each new kanji, created before the word", () => {
    const { addedKanji } = studyWord(db, 1193910);
    expect(addedKanji.sort()).toEqual(["山", "火"]);
    expect(itemCards(db, "kanji", "火").map((c) => c.dimension)).toEqual(["kanji_meaning"]);
    expect(itemCards(db, "vocab", "1193910").map((c) => c.dimension).sort()).toEqual(["vocab_meaning", "vocab_reading"]);
    const times = db.prepare(`SELECT kind, created_at FROM items ORDER BY created_at`).all() as { kind: string }[];
    expect(times.at(-1)!.kind).toBe("vocab");
  });

  it("does not re-add kanji already studied", () => {
    studyWord(db, 1000002); // 火
    expect(studyWord(db, 1193910).addedKanji).toEqual(["山"]);
  });

  it("path lists JLPT words easiest level first and skips studied ones", () => {
    db.prepare(`UPDATE dict_entries SET jlpt = 5, freq_rank = 10 WHERE id = 1000001`).run();
    db.prepare(`UPDATE dict_entries SET jlpt = 4, freq_rank = 1 WHERE id = 1193910`).run();
    expect(nextWords(db).map((w) => w.id)).toEqual([1000001, 1193910]);
    expect(nextWords(db)[1].newKanji.sort()).toEqual(["山", "火"]);
    studyWord(db, 1000001);
    expect(nextWords(db).map((w) => w.id)).toEqual([1193910]);
    expect(coverage(db).find((c) => c.level === 5)).toMatchObject({ total: 1, studying: 1, known: 0 });
  });
});

describe("AnkiConnect bridge", () => {
  it("answers the setup calls Yomitan makes", () => {
    expect(run(db, "version", {})).toBe(6);
    expect(run(db, "deckNames", {})).toEqual(["Japanese HQ"]);
    expect(run(db, "modelFieldNames", { modelName: "Japanese HQ" })).toContain("Expression");
  });

  it("adds a word with its sentence, detects duplicates, and finds it again", () => {
    expect(run(db, "canAddNotes", { notes: [note("火山", "かざん")] })).toEqual([true]);
    const id = run(db, "addNote", { note: note("<b>火山</b>", "かざん", "火山が噴火した。") }) as number;
    expect(itemCards(db, "vocab", "1193910").length).toBe(2);
    expect((db.prepare(`SELECT text FROM mined_sentences`).get() as { text: string }).text).toBe("火山が噴火した。");
    expect(run(db, "canAddNotes", { notes: [note("火山", "かざん")] })).toEqual([false]);
    expect(() => run(db, "addNote", { note: note("火山", "かざん") })).toThrow(/duplicate/);
    expect(findNotes(db, '"deck:Japanese HQ" "expression:火山"')).toEqual([id]);
    expect(findNotes(db, `nid:${id + 1} ("expression:火山")`)).toEqual([]);
    expect(run(db, "canAddNotesWithErrorDetail", { notes: [note("存在しない語")] })).toEqual([{ canAdd: false, error: '"存在しない語" was not found in JMdict' }]);
  });

  it("speaks protocol version 2 (bare results) and 6 (wrapped) over HTTP, with key and origin checks", async () => {
    const app = ankiConnectRoutes(db, "secret");
    const post = (body: object, origin?: string) => app.request("/", {
      method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
    });
    expect(await (await post({ action: "version", version: 2, key: "secret" })).json()).toBe(6);
    expect(await (await post({ action: "version", version: 6, key: "secret" })).json()).toEqual({ result: 6, error: null });
    expect(await (await post({ action: "deckNames", version: 2 })).json()).toEqual({ error: "valid api key must be provided" });
    expect((await post({ action: "version", version: 2, key: "secret" }, "https://evil.example")).status).toBe(403);
    expect((await post({ action: "version", version: 2, key: "secret" }, "chrome-extension://abc")).status).toBe(200);
    const multi = await (await post({ action: "multi", version: 2, key: "secret", params: { actions: [{ action: "version" }, { action: "nope" }] } })).json();
    expect(multi).toEqual([6, { error: "unsupported action: nope" }]);
  });
});

describe("user dictionaries", () => {
  const zip = () => zipSync({
    "index.json": strToU8(JSON.stringify({ title: "Test JJ", revision: "1", format: 3, targetLanguage: "ja" })),
    "term_bank_1.json": strToU8(JSON.stringify([
      ["火山", "かざん", "", "", 0, ["地下のマグマが噴出してできた山。"], 1, ""],
      ["火", "ひ", "", "", 0, [{ type: "structured-content", content: [{ tag: "div", content: "物が燃えて" }, { tag: "img", path: "x.png" }, "熱と光を出すもの。"] }], 2, ""],
    ])),
  });

  it("imports a Yomitan zip and looks terms up, flattening structured content", () => {
    expect(importYomitanZip(db, zip())).toMatchObject({ title: "Test JJ", terms: 2 });
    expect(lookupUserDicts(db, "火山", "かざん")[0].definitions).toEqual(["地下のマグマが噴出してできた山。"]);
    expect(lookupUserDicts(db, "火")[0].definitions[0]).toBe("物が燃えて\n熱と光を出すもの。");
    importYomitanZip(db, zip()); // re-import replaces, no duplicates
    expect(lookupUserDicts(db, "火山").length).toBe(1);
  });

  it("flattens nested definitions", () => {
    expect(definitionText({ type: "text", text: "abc" })).toBe("abc");
    expect(definitionText(["a", { content: ["b", { tag: "li", content: "c" }] }])).toBe("abc\n");
  });
});

describe("inbox", () => {
  it("stores captures once even if sent twice in a row", () => {
    const a = addToInbox(db, "日本語", "owocr");
    expect(addToInbox(db, "日本語", "owocr")).toBe(a);
    addToInbox(db, "別の文", null);
    expect(listInbox(db).map((x) => x.text)).toEqual(["別の文", "日本語"]);
  });
});

describe("reading alignment", () => {
  const R: Record<string, ReturnType<typeof candidateReadings>> = {
    火: candidateReadings(["カ"], ["ひ", "-び", "ほ-"]),
    山: candidateReadings(["サン", "セン"], ["やま"]),
    学: candidateReadings(["ガク"], ["まな.ぶ"]),
    校: candidateReadings(["コウ", "キョウ"], []),
    食: candidateReadings(["ショク", "ジキ"], ["く.う", "た.べる"]),
    人: candidateReadings(["ジン", "ニン"], ["ひと", "-り", "-と"]),
  };
  const get = (k: string) => R[k] ?? [];
  it("splits compounds, including voicing and gemination", () => {
    expect(align("火山", "かざん", get)?.map((p) => [p.kanji, p.reading, p.base])).toEqual([["火", "か", "カ"], ["山", "ざん", "サン"]]);
    expect(align("学校", "がっこう", get)?.map((p) => p.reading)).toEqual(["がっ", "こう"]);
    expect(align("食べる", "たべる", get)?.[0]).toMatchObject({ kanji: "食", reading: "た", base: "た.べる", type: "kun" });
    expect(align("人々", "ひとびと", get)?.map((p) => p.reading)).toEqual(["ひと", "びと"]);
  });
  it("returns null instead of guessing", () => {
    expect(align("大人", "おとな", get)).toBeNull();
  });
});
