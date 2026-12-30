// The SSW1 car exam: content is complete, mocks have the official shape without repeats, generated
// readings match their pictures, and nothing here touches reviews unless asked.
import { readdirSync, statSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { fixtureDb } from "./fixture.ts";
import type { DB } from "../server/core/db.ts";
import { addDeckWords, addedWords, examProgress, examResults, logAnswers, saveResult } from "../server/exams.ts";
import { OP_TYPES } from "../server/sync/ops.ts";
import { api } from "../server/api.ts";
import { annotate, gaps } from "../shared/exams/annotate.ts";
import { AUTO_EXAM, AUTO_GLOSSARY as G, AUTO_MOCKS, LESSONS, PICTURE_KINDS, STATEMENTS, TASKS, TOPICS, WORDS, WORD_GROUPS, autoMock, keyWords, nutOrder, pictureQuestion, reading, type Lesson, type PictureKind } from "../shared/exams/auto.ts";
import PHOTOS from "../content/exams/auto-photos.json" with { type: "json" };
import { LessonFigure, type LessonFigureName } from "../src/pages/exams/lessonFigures.tsx";
import { markPart, questionsOf, seeded, type Figure } from "../shared/exams/types.ts";

const strings = (list: unknown[]) => list.filter((x): x is string => typeof x === "string");

describe("car exam content", () => {
  it("has a reading for every kanji and English for every katakana term", () => {
    const texts = [
      ...WORDS.flatMap((w) => [w.jp, w.ex]), ...STATEMENTS.map((s) => s.jp),
      ...TASKS.flatMap((t) => [`${t.title}について、答えなさい。`, ...t.questions.flatMap((q) => [q.jp, ...strings(q.choices ?? [])])]),
      ...(Object.keys(PICTURE_KINDS) as PictureKind[]).flatMap((k) => Array.from({ length: 40 }, (_, i) => pictureQuestion(k, seeded(i)).qs[0]).flatMap((q) => [q.jp!, ...strings(q.choices)])),
    ];
    for (const t of texts) expect(gaps(t, G), t).toEqual([]);
    expect(annotate("運転中にオイル・ポンプを点検する。", { terms: { オイル: "oil", "オイル・ポンプ": "oil pump" }, readings: { 運転中: "うんてんちゅう", 点検: "てんけん" } }))
      .toEqual([{ text: "運転中", rt: "うんてんちゅう" }, { text: "に" }, { text: "オイル・ポンプ", en: "oil pump" }, { text: "を" }, { text: "点検", rt: "てんけん" }, { text: "する。" }]);
  });

  it("is well formed: unique ids and texts, known groups, an explanation for everything", () => {
    const ids = [...WORDS, ...STATEMENTS, ...TASKS.flatMap((t) => t.questions)].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(STATEMENTS.map((s) => s.jp)).size).toBe(STATEMENTS.length);
    expect(new Set(WORDS.map((w) => w.jp)).size).toBe(WORDS.length);
    for (const w of WORDS) { expect(Object.keys(WORD_GROUPS)).toContain(w.cat); expect(w.reading, w.jp).toMatch(/^[ぁ-んァ-ヺー・]+$/); }
    for (const s of STATEMENTS) { expect(Object.keys(TOPICS)).toContain(s.topic); expect(s.why.length, s.id).toBeGreaterThan(20); }
    for (const q of TASKS.flatMap((t) => t.questions)) expect(q.gen ? !q.choices : q.choices!.length === 2 && q.choicesEn!.length === 2 && [0, 1].includes(q.answer!), q.id).toBe(true);
  });

  it("lists the key words of a sentence, whole and in order", () => {
    expect(keyWords("冷却水の温度が低いとき、ボルトを締め付けて点検する。").map((k) => k.jp)).toEqual(["冷却水", "温度", "締め付ける", "点検"]);
  });

  it("makes three mocks of 30 and 9 questions, with nothing in two of them", () => {
    const seen = new Set<string>();
    for (const m of AUTO_MOCKS) {
      const f = autoMock(m, 7), [w, p] = f.parts;
      expect([questionsOf(w).length, questionsOf(p).length, w.minutes, p.minutes]).toEqual([AUTO_EXAM.written.questions, AUTO_EXAM.practical.questions, 60, 20]);
      expect(new Set(p.screens.map((s) => s.task!.jp)).size).toBe(3);
      const yes = questionsOf(w).filter((q) => q.answer === 0).length;
      expect(yes, `mock ${m}`).toBeGreaterThanOrEqual(12); expect(yes).toBeLessThanOrEqual(20);
      for (const q of f.parts.flatMap(questionsOf)) { expect(seen.has(q.id), q.id).toBe(false); seen.add(q.id); }
      expect(autoMock(m, 7)).toEqual(f); // rebuilt the same after a reload
    }
    expect([AUTO_EXAM.written.need / 30 >= 0.65, (AUTO_EXAM.written.need - 1) / 30 >= 0.65, AUTO_EXAM.practical.need / 9 >= 0.6, (AUTO_EXAM.practical.need - 1) / 9 >= 0.6]).toEqual([true, false, true, false]);
    // Every topic keeps statements for the drills, so practising doesn't use up the mocks.
    for (const t of Object.keys(TOPICS)) expect(STATEMENTS.filter((s) => s.topic === t && s.mock === 0).length, t).toBeGreaterThanOrEqual(6);
  });
});

describe("photos in the car lessons", () => {
  const dir = new URL("../content/exams/photos/", import.meta.url), files = readdirSync(dir);
  it("each stands beside a part that exists, at most one per part, and no file is left over", () => {
    for (const p of PHOTOS) expect(LESSONS.find((l) => l.id === p.lesson)?.parts[p.part - 1], p.file).toBeTruthy();
    expect(new Set(PHOTOS.map((p) => `${p.lesson}-${p.part}`)).size).toBe(PHOTOS.length);
    expect([...files].sort()).toEqual(PHOTOS.map((p) => p.file).sort());
  });
  it("each has a free licence and the credit it asks for", () => {
    for (const p of PHOTOS) {
      expect(p.licence, p.file).toMatch(/^(CC BY(-SA)? [234]\.[05]|CC0|public domain)$/);
      if (p.licence !== "public domain") expect(p.licenceUrl, p.file).toMatch(/^https:\/\/creativecommons\.org\/(licenses\/by|publicdomain\/zero)/);
      expect(p.author.trim() && p.title.trim() && p.alt.trim(), p.file).toBeTruthy();
      expect(p.page, p.file).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    }
  });
  it("stay small, because the phone app carries them", () => {
    expect(files.reduce((n, f) => n + statSync(new URL(encodeURIComponent(f), dir)).size, 0)).toBeLessThan(1.5 * 1024 * 1024);
  });
});

describe("car lessons", () => {
  const all = (l: Lesson) => [...l.idea, ...(l.steps ? [l.steps.title, ...l.steps.list] : []), ...l.parts.flatMap((p) => [p.does, p.fails]), ...(l.more?.text ?? []), ...l.quiz.flatMap((q) => [q.ask, ...q.choices, q.why])];

  it("teach every deck word once, and are linked from every statement and task", () => {
    expect(LESSONS).toHaveLength(13);
    expect(LESSONS.flatMap((l) => l.words).sort()).toEqual(WORDS.map((w) => w.id).sort());
    for (const x of [...STATEMENTS, ...TASKS]) expect(LESSONS.some((l) => l.id === x.lesson), x.id).toBe(true);
    // Every lesson has statements outside the mocks, so its quiz can show the exam's own style.
    for (const l of LESSONS) expect(STATEMENTS.filter((s) => s.lesson === l.id && s.mock === 0).length, l.id).toBeGreaterThan(0);
  });

  it("are complete: a drawing that names the parts in order, what each does and what goes wrong, four questions", () => {
    for (const l of LESSONS) {
      const labels = [...renderToStaticMarkup(createElement(LessonFigure, { name: l.fig as LessonFigureName })).matchAll(/>(\d) ([a-z][a-z ,]*)</g)].map((m) => ({ n: Number(m[1]), name: m[2] })).sort((x, y) => x.n - y.n);
      expect(labels.map((x) => x.n), l.id).toEqual(l.parts.map((_, i) => i + 1));
      for (const p of l.parts) { expect(p.does.length, p.jp).toBeGreaterThan(30); expect(p.fails.length, p.jp).toBeGreaterThan(20); expect(p.en).toBeTruthy(); }
      expect(l.quiz).toHaveLength(4);
      for (const q of l.quiz) { expect(q.choices).toHaveLength(3); expect(new Set(q.choices).size).toBe(3); expect(q.why.length, q.ask).toBeGreaterThan(40); }
    }
  });

  it("show a reading for all Japanese in them", () => {
    for (const l of LESSONS) {
      for (const t of [...l.parts.map((p) => p.jp), ...all(l).flatMap((s) => [...s.matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]))]) expect(gaps(t, G).filter((x) => /[㐀-鿿]/.test(x)), t).toEqual([]);
      // Kanji outside [[ ]] has its reading right behind it, or is a quiz choice on its own.
      for (const t of all(l)) for (const m of t.replace(/\[\[.+?\]\]/g, "").matchAll(/[㐀-鿿]+/g)) expect(t === m[0] || t.includes(`${m[0]}（`), t).toBe(true);
    }
  });

  it("explain statements at length, for someone who doesn't know the rule behind them", () => {
    for (const s of STATEMENTS) expect(s.why.length, s.id).toBeGreaterThan(60);
  });
});

describe("generated questions", () => {
  it("offer the value in the picture and one other", () => {
    for (const k of ["caliper", "micrometer", "dial", "tester"] as const) for (let i = 0; i < 400; i++) {
      const r = reading(k, seeded(i)), v = (r.fig as Extract<Figure, { value: number }>).value, nums = r.choices.map(parseFloat);
      expect(nums[r.answer], k).toBeCloseTo(v, 6);
      expect(Math.abs(nums[0] - nums[1]), `${k} ${r.choices}`).toBeGreaterThan(k === "tester" ? 1.4 : k === "dial" ? 0.05 : 0.19);
      expect(Math.min(...nums)).toBeGreaterThan(0);
      if (k === "caliper") expect(Math.abs(v * 20 - Math.round(v * 20))).toBeLessThan(1e-6);
      if (k === "tester") expect(Math.max(...nums)).toBeLessThanOrEqual(15);
      if (k === "micrometer") { const h = Math.round((v % 0.5) * 100); expect(h).toBeGreaterThanOrEqual(5); expect(h).toBeLessThanOrEqual(45); }
    }
  });

  it("tighten wheel nuts across the wheel, or round it for the wrong picture", () => {
    for (const n of [4, 5] as const) for (let i = 0; i < 60; i++) for (const right of [true, false]) {
      const o = nutOrder(n, right, seeded(i));
      expect([...o].sort()).toEqual(Array.from({ length: n }, (_, k) => k + 1));
      const at = (k: number) => o.indexOf(k), gap = (a: number, b: number) => Math.min((a - b + n) % n, (b - a + n) % n);
      const steps = Array.from({ length: n - 1 }, (_, k) => gap(at(k + 1), at(k + 2)));
      if (right) expect(steps.filter((s) => s === 2).length).toBeGreaterThanOrEqual(2); else expect(steps.every((s) => s === 1)).toBe(true);
    }
  });
});

describe("answers and results", () => {
  let db: DB;
  beforeEach(() => { db = fixtureDb(); });

  it("are kept without touching items, cards or reviews", async () => {
    const f = autoMock(1, 3), answers = Object.fromEntries(f.parts.flatMap(questionsOf).map((q, i) => [q.id, i % 3 ? q.answer : 1 - q.answer]));
    const r = { id: crypto.randomUUID(), exam: "auto" as const, mock: 1, seed: 3, at: 1000, ms: 5, parts: f.parts.map((p) => markPart(p, answers)), answers };
    expect(r.parts).toEqual([{ key: "written", correct: 20, total: 30 }, { key: "practical", correct: 6, total: 9 }]);
    saveResult(db, r); saveResult(db, { ...r, at: 2000 });
    expect(examResults(db, "auto")).toEqual([{ ...r, at: 2000 }]);
    expect(examResults(db, "jft")).toEqual([]);
    logAnswers(db, [{ drill: "auto_tf", key: "e01", correct: true, ms: 10, at: 1 }, { drill: "auto_mock", key: "e01", correct: false, at: 2 }, { drill: "auto_word", key: "w001", correct: true, at: 3 }, { drill: "jft_vocab", key: "v1", correct: true, at: 4 }]);
    expect(examProgress(db, "auto")).toEqual({ e01: { n: 2, right: 1, last: false, at: 2 }, "auto_word:w001": { n: 1, right: 1, last: true, at: 3 } });
    for (const t of ["items", "cards", "review_logs"]) expect((db.prepare(`SELECT count(*) n FROM ${t}`).get() as { n: number }).n).toBe(0);
    const bad = await api(db).request("/exams/log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers: [{ drill: "kansai", key: "x", correct: true }] }) });
    expect(bad.status).toBe(400);
  });

  it("finished mocks sync as ordinary settings, so an older version just keeps them", () => {
    db.prepare(`UPDATE sync_control SET enabled = 1`).run();
    saveResult(db, { id: "r1", exam: "auto", mock: 1, seed: 1, at: 1, ms: 1, parts: [], answers: {} });
    logAnswers(db, [{ drill: "auto_tf", key: "e01", correct: true }]);
    const types = (db.prepare(`SELECT type FROM sync_outbox ORDER BY seq`).all() as { type: string }[]).map((r) => r.type);
    expect(types).toEqual(["setting", "practice"]);
    expect(types.every((t) => (OP_TYPES as readonly string[]).includes(t))).toBe(true);
  });

  it("deck words join the reviews only when added, once", () => {
    expect(addedWords(db)).toEqual([]);
    const ids = WORDS.slice(0, 3).map((w) => w.id);
    expect(addDeckWords(db, ids)).toEqual({ added: 3, words: ids });
    expect(addDeckWords(db, ids).added).toBe(0);
    expect((db.prepare(`SELECT count(*) n FROM cards`).get() as { n: number }).n).toBe(3); // not in the test dictionary: own cards
    expect(() => addDeckWords(db, ["nope"])).toThrow();
  });
});
