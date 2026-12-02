import { describe, it, expect, beforeEach } from "vitest";
import { fixtureDb } from "./fixture.ts";
import type { DB } from "../server/db.ts";
import { tokenize, analyze, splitSentences, addText, saveProgress, getText, mineSentence, listMined, studyMinedWord, kataToHira } from "../server/reader.ts";
import { studyWord } from "../server/learn.ts";
import { readerRoutes } from "../server/routes/reader.ts";

const TABERU = 1358280;
const KAERU = 1000010; // 帰る (to return), competing with 変える for the kana かえる

function addEntry(db: DB, id: number, kanji: string[], kana: string[], gloss: string, common = 1) {
  const w = {
    id: String(id),
    kanji: kanji.map((text) => ({ common: !!common, text, tags: [] })),
    kana: kana.map((text) => ({ common: !!common, text, tags: [], appliesToKanji: ["*"] })),
    sense: [{ partOfSpeech: ["v1"], appliesToKanji: ["*"], appliesToKana: ["*"], misc: [], info: [], field: [], dialect: [], gloss: [{ text: gloss }] }],
  };
  db.prepare(`INSERT INTO dict_entries (id, common, data) VALUES (?,?,?)`).run(id, common, JSON.stringify(w));
  const f = db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,?,?,?)`);
  kanji.forEach((t, i) => f.run(id, t, "kanji", common, i));
  kana.forEach((t, i) => f.run(id, t, "kana", common, i));
}

let db: DB;
beforeEach(() => {
  db = fixtureDb();
  addEntry(db, TABERU, ["食べる"], ["たべる"], "to eat");
  addEntry(db, 1000011, ["変える"], ["かえる"], "to change", 0);
  addEntry(db, KAERU, ["帰る"], ["かえる"], "to return");
  addEntry(db, 1000012, ["寿司"], ["すし"], "sushi");
});

describe("tokenize", () => {
  it("maps an inflected verb to its dictionary entry", async () => {
    const [s] = await tokenize(db, "私は寿司を食べました。");
    const tabe = s.tokens.find((t) => t.surface === "食べ")!;
    expect(tabe.base).toBe("食べる");
    expect(tabe.reading).toBe("たべ");
    expect(tabe.entryId).toBe(TABERU);
    expect(tabe.isContent).toBe(true);
    expect(tabe.mastery).toBe("none");
    expect(s.tokens.map((t) => t.surface).join("")).toBe("私は寿司を食べました。");
  });

  it("does not mark particles, auxiliaries or punctuation as content words", async () => {
    const [s] = await tokenize(db, "私は寿司を食べました。");
    for (const surface of ["は", "を", "まし", "た", "。"]) {
      expect(s.tokens.find((t) => t.surface === surface)!.isContent).toBe(false);
    }
    expect(s.tokens.find((t) => t.surface === "寿司")!.isContent).toBe(true);
  });

  it("reports what you know about each word", async () => {
    studyWord(db, TABERU, { withKanji: false });
    const { sentences, stats } = await analyze(db, "寿司を食べた。寿司が好き。");
    expect(sentences.flatMap((s) => s.tokens).find((t) => t.entryId === TABERU)!.mastery).toBe("new");
    expect(stats.contentWords).toBeGreaterThanOrEqual(2);
    expect(stats.known).toBe(0);
    expect(stats.studying).toBe(1);
    // unknown words: most frequent in the text first
    expect(stats.unknown[0].id).toBe(1000012);
    expect(stats.unknown[0].count).toBe(2);
  });

  it("prefers the common entry when a form is ambiguous", async () => {
    const [s] = await tokenize(db, "家にかえる。");
    expect(s.tokens.find((t) => t.base === "かえる")?.entryId).toBe(KAERU);
  });

  it("splits sentences and keeps paragraph breaks", () => {
    const s = splitSentences("今日は晴れ。明日は雨！\n\n「本当？」と聞いた");
    expect(s.map((x) => x.text)).toEqual(["今日は晴れ。", "明日は雨！", "「本当？」", "と聞いた"]);
    expect(s[1].breaks).toBe(2);
    expect(s[3].start).toBe("今日は晴れ。明日は雨！\n\n「本当？」".length);
  });

  it("keeps lines without sentence-ending punctuation (titles, headings)", () => {
    const text = "第1章\r\n毎朝起きます。」\nおわり";
    const s = splitSentences(text);
    expect(s.map((x) => x.text)).toEqual(["第1章", "毎朝起きます。」", "おわり"]);
    expect(s.map((x) => text.slice(x.start, x.start + x.text.length))).toEqual(s.map((x) => x.text));
    expect(s[0].breaks).toBe(1);
  });

  it("converts katakana readings to hiragana", () => {
    expect(kataToHira("タベル")).toBe("たべる");
    expect(kataToHira("コーヒー")).toBe("こーひー");
  });
});

describe("mining", () => {
  it("dedupes identical sentences and merges their words", () => {
    const a = mineSentence(db, { text: "寿司を食べた。", entryIds: [TABERU] });
    const b = mineSentence(db, { text: " 寿司を食べた。 ", entryIds: [1000012] });
    expect(b.duplicate).toBe(true);
    expect(b.id).toBe(a.id);
    const list = listMined(db);
    expect(list).toHaveLength(1);
    expect(list[0].words.map((w) => w.id).sort()).toEqual([1000012, TABERU].sort());
  });

  it("studies a word from a mined sentence with origin 'mining'", () => {
    const { id } = mineSentence(db, { text: "寿司を食べた。", entryIds: [] });
    studyMinedWord(db, id, TABERU);
    const item = db.prepare(`SELECT origin FROM items WHERE kind = 'vocab' AND ref = ?`).get(String(TABERU)) as { origin: string };
    expect(item.origin).toBe("mining");
    expect(listMined(db)[0].words.map((w) => w.id)).toEqual([TABERU]);
  });

  it("shows Yomitan rows' tags instead of their JSON context", () => {
    db.prepare(`INSERT INTO mined_sentences (text, context, entry_ids, origin, created_at) VALUES (?,?,?, 'yomitan', ?)`)
      .run("食べる。", JSON.stringify({ audio: [], tags: ["yomitan"] }), JSON.stringify([TABERU]), Date.now());
    const [m] = listMined(db);
    expect(m.origin).toBe("yomitan");
    expect(m.context).toBeNull();
    expect(m.tags).toEqual(["yomitan"]);
  });
});

describe("texts", () => {
  it("records progress, finishing and the last read time", () => {
    const id = addText(db, { title: "Test", body: "寿司を食べた。".repeat(10) }, 1000);
    saveProgress(db, id, { position: 21 }, 2000);
    let t = getText(db, id);
    expect(t.position).toBe(21);
    expect(t.last_read_at).toBe(2000);
    expect(t.finished_at).toBeNull();
    saveProgress(db, id, { position: 9999, finished: true }, 3000);
    t = getText(db, id);
    expect(t.position).toBe(t.body.length);
    expect(t.finished_at).toBe(3000);
    saveProgress(db, id, { position: 0 }, 4000); // re-reading keeps the finished date
    expect(getText(db, id).finished_at).toBe(3000);
  });

  it("serves a tokenized text with stats over HTTP", async () => {
    const app = readerRoutes(db);
    const res = await app.request("/texts", { method: "POST", body: JSON.stringify({ title: "T", body: "寿司を食べました。", source_url: "" }), headers: { "content-type": "application/json" } });
    expect(res.status).toBe(200);
    const { id } = await res.json() as { id: number };
    const t = await (await app.request(`/texts/${id}`)).json() as { sentences: unknown[]; stats: { contentWords: number } };
    expect(t.sentences).toHaveLength(1);
    expect(t.stats.contentWords).toBe(2);
    const bad = await app.request("/tokenize", { method: "POST", body: JSON.stringify({ text: "あ".repeat(20_001) }), headers: { "content-type": "application/json" } });
    expect(bad.status).not.toBe(200);
  });
});
