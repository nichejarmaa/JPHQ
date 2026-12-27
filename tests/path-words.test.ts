// Common words on no JLPT list (content/path/common-words.json, server/pathWords.ts): mixed into the
// word path by frequency, never counted or shown as JLPT words, and ordinary words to everything else.
import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { COMMON_WORDS, ON_NO_LIST, commonWord, fromLevel, pathLevel } from "../server/pathWords.ts";
import { addNextWords, coverage, nextWords, studyWord } from "../server/learn.ts";
import { wordDetail, getWord } from "../server/dict.ts";
import { loanQuestion, loanwords } from "../server/basics/loanwords.ts";
import { kanaWords } from "../server/kana.ts";
import { usageOrder, USAGE } from "../server/basics/usage.ts";
import { rng } from "../server/basics/log.ts";
import { readiness } from "../server/jlpt.ts";
import { wantedAudio, wantedWordAudio } from "../server/offlineAudio.ts";
import { addItem } from "../server/srs.ts";
import { fixtureDb } from "./fixture.ts";

const by = (w: string) => COMMON_WORDS.find((x) => x.word === w)!;
const CHICHI = by("父"), RINGO = by("りんご"), SUPER = by("スーパー");

describe("the list", () => {
  it("has each word once, with a kana reading, a level and a place", () => {
    expect(new Set(COMMON_WORDS.map((w) => w.id)).size).toBe(COMMON_WORDS.length);
    expect(new Set(COMMON_WORDS.map((w) => w.word)).size).toBe(COMMON_WORDS.length);
    for (const w of COMMON_WORDS) {
      expect(w.reading, w.word).toMatch(/^[ぁ-ゖァ-ヺー]+$/);
      expect([5, 4, 3, 2], w.word).toContain(w.level);
      if (w.level > 2) expect(w.rank, w.word).toBeGreaterThan(0);
    }
    const n = (l: number) => COMMON_WORDS.filter((w) => w.level === l).length;
    expect([n(5), n(4), n(3), n(2)]).toEqual([8, 15, 104, 76]);
    expect([CHICHI.reading, by("母").reading, RINGO.level]).toEqual(["ちち", "はは", 5]);
  });
});

describe("on the word path", () => {
  let db: DB;
  const entry = (id: number, text: string, reading: string, jlpt: number | null, rank: number | null, pos = "n") => {
    const kana = text === reading;
    db.prepare(`INSERT INTO dict_entries (id, common, data, jlpt, freq_rank) VALUES (?,1,?,?,?)`).run(id, JSON.stringify({
      id: String(id), kanji: kana ? [] : [{ common: true, text, tags: [] }], kana: [{ common: true, text: reading, tags: [], appliesToKanji: ["*"] }],
      sense: [{ partOfSpeech: [pos], appliesToKanji: ["*"], appliesToKana: ["*"], related: [], antonym: [], field: [], dialect: [], misc: [], info: [], languageSource: [], gloss: [{ lang: "eng", gender: null, type: null, text: `gloss of ${text}` }] }],
    }), jlpt, rank);
    db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,'kana',1,0)`).run(id, reading);
    if (!kana) db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,'kanji',1,0)`).run(id, text);
  };
  const path = (o = {}) => nextWords(db, o).map((w) => w.text);
  beforeEach(() => {
    db = fixtureDb();
    db.prepare(`UPDATE dict_entries SET jlpt = NULL`).run();
    entry(9000001, "ひと", "ひと", 5, 1);
    entry(9000002, "いぬ", "いぬ", 5, CHICHI.rank! + 1);
    entry(9000003, "ノート", "ノート", 5, null);
    entry(9000004, "テニス", "テニス", 3, SUPER.rank! + 1);
    entry(CHICHI.id, "父", "ちち", null, 2305);
    entry(RINGO.id, "りんご", "りんご", null, 10540);
    entry(SUPER.id, "スーパー", "スーパー", null, 472);
  });

  it("come among the words of their level by frequency, marked as on no list", () => {
    expect(path()).toEqual(["ひと", "父", "いぬ", "りんご", "ノート", "スーパー", "テニス"]);
    const [listed, father] = nextWords(db);
    expect(listed).toMatchObject({ jlpt: 5, level: 5, onNoList: false });
    expect(father).toMatchObject({ jlpt: null, level: 5, onNoList: true, reading: "ちち" });
    expect(path({ level: 5 })).toEqual(["ひと", "父", "いぬ", "りんご", "ノート"]);
    expect(path({ level: 3 })).toEqual(["スーパー", "テニス"]);
    expect([path({ limit: 2 }), path({ limit: 2, offset: 2 })]).toEqual([["ひと", "父"], ["いぬ", "りんご"]]);
  });

  it("aren't offered once studied or marked known, and leave existing cards alone", () => {
    studyWord(db, CHICHI.id, { now: 1000 });
    addItem(db, "vocab", String(RINGO.id), { now: 1000 });
    db.prepare(`UPDATE cards SET status = 'known' WHERE item_id = (SELECT id FROM items WHERE ref = ?)`).run(String(RINGO.id));
    const before = db.prepare(`SELECT * FROM cards ORDER BY id`).all();
    expect(path()).toEqual(["ひと", "いぬ", "ノート", "スーパー", "テニス"]);
    expect(addNextWords(db, 4).words).toEqual(["ひと", "いぬ", "ノート", "スーパー"]);
    expect(db.prepare(`SELECT * FROM cards WHERE id <= ? ORDER BY id`).all((before.at(-1) as { id: number }).id)).toEqual(before);
    expect(path()).toEqual(["テニス"]);
  });

  it("never count as JLPT words", () => {
    const was = JSON.stringify([coverage(db), readiness(db, 5).signals.find((s) => /cover/i.test(s.key + s.label))]);
    studyWord(db, CHICHI.id);
    db.prepare(`UPDATE cards SET status = 'known'`).run();
    expect(JSON.stringify([coverage(db), readiness(db, 5).signals.find((s) => /cover/i.test(s.key + s.label))])).toBe(was);
    expect(coverage(db).map((c) => [c.level, c.total])).toEqual([[5, 3], [3, 1]]);
    const w = getWord(db, CHICHI.id)!;
    expect(wordDetail(db, CHICHI.id, w.word, w.common)).toMatchObject({ jlpt: null, commonOnNoList: { pathLevel: 5 } });
    const dog = getWord(db, 9000002)!;
    expect(wordDetail(db, 9000002, dog.word, dog.common)).toMatchObject({ jlpt: 5, commonOnNoList: null });
  });

  it("give way to a real list if one ever has them", () => {
    db.prepare(`UPDATE dict_entries SET jlpt = 4 WHERE id = ?`).run(CHICHI.id);
    expect(nextWords(db, { level: 4 })[0]).toMatchObject({ text: "父", jlpt: 4, onNoList: false });
    expect(path({ level: 5 })).not.toContain("父");
  });

  it("belong to their level in the drills, with the same mark", () => {
    expect(loanwords(db).slice(0, 3).map((w) => w.text)).toEqual(["ノート", "スーパー", "テニス"]);
    for (let seed = 1; seed < 9; seed++) expect(["スーパー", "テニス"]).toContain(loanQuestion(db, { seed, level: 3 }).text);
    const words = kanaWords(db, { script: "katakana", level: 3 });
    expect(words.map((w) => [w.text, w.jlpt, w.note])).toEqual([["スーパー", null, ON_NO_LIST], ["テニス", 3, null]]);
    expect(kanaWords(db, { script: "hiragana" }).map((w) => w.text)).toContain("りんご");
    expect((db.prepare(`SELECT id FROM dict_entries e WHERE ${fromLevel(4)} ORDER BY id`).all() as { id: number }[]).map((r) => r.id)).toEqual([CHICHI.id, RINGO.id, 9000001, 9000002, 9000003].sort((a, b) => a - b));
    expect([pathLevel(CHICHI.id, null), pathLevel(CHICHI.id, 4), pathLevel(9000002, null), commonWord(1)]).toEqual([5, 4, null, null]);
    // Only unlisted N5 words left on the path still means the learner is at N5.
    db.prepare(`DELETE FROM dict_entries WHERE jlpt = 5`).run();
    expect(usageOrder(db, "wordchoice", USAGE.wordchoice, rng(1))[0].it.level).toBe(5);
  });

  it("are ordinary words to sync and offline audio", () => {
    db.prepare(`UPDATE sync_control SET enabled = 1`).run();
    const ops = () => { const r = (db.prepare(`SELECT type FROM sync_outbox ORDER BY rowid`).all() as { type: string }[]).map((x) => x.type); db.prepare(`DELETE FROM sync_outbox`).run(); return r; };
    studyWord(db, 9000002); const listed = ops();
    studyWord(db, RINGO.id); expect(ops()).toEqual(listed);
    db.prepare(`INSERT INTO sentences (id, jp, en) VALUES (77, 'りんごを食べる。', 'I eat an apple.')`).run();
    db.prepare(`INSERT INTO sentence_words (sentence_id, entry_id, form) VALUES (77, ?, 'りんご')`).run(RINGO.id);
    db.prepare(`INSERT INTO sentence_audio (audio_id, sentence_id, author, license) VALUES (5, 77, 'someone', 'CC BY 4.0')`).run();
    expect(wantedAudio(db)).toContain(5);
    expect(wantedWordAudio(db)).toEqual([]);
  });
});
