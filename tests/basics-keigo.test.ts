// Keigo drill: every table answer is accepted in kana, kanji, plain and ます form; the wrong kind
// of keigo is recognised; questions always have what they need.
import { describe, it, expect } from "vitest";
import { KEIGO, keigoAnswers, keigoQuestion, answerKeigo } from "../server/basics/keigo.ts";
import { fixtureDb } from "./fixture.ts";

const entry = (verb: string) => KEIGO.find((e) => e.verb === verb)!;
const ok = (verb: string, kind: "sonkei" | "kenjou", answer: string) => keigoAnswers(entry(verb), kind).all.includes(
  answer.normalize("NFKC").replace(/\s/g, "").replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)));

describe("keigo answers", () => {
  it("accepts the special verbs in kana and kanji, plain and ます", () => {
    expect(ok("行く", "sonkei", "いらっしゃる")).toBe(true);
    expect(ok("行く", "sonkei", "いらっしゃいます")).toBe(true);
    expect(ok("行く", "kenjou", "参ります")).toBe(true);
    expect(ok("行く", "kenjou", "まいる")).toBe(true);
    expect(ok("食べる", "sonkei", "召し上がります")).toBe(true);
    expect(ok("言う", "kenjou", "申し上げます")).toBe(true);
    expect(ok("見る", "kenjou", "拝見します")).toBe(true);
    expect(ok("する", "kenjou", "いたします")).toBe(true);
    expect(ok("知る", "sonkei", "ご存じです")).toBe(true);
    expect(ok("説明する", "kenjou", "ご説明します")).toBe(true);
  });
  it("accepts the lighter 〜れる/られる honorific only where it's listed", () => {
    expect(ok("書く", "sonkei", "書かれる")).toBe(true);
    expect(ok("書く", "sonkei", "書かれます")).toBe(true);
    expect(ok("来る", "sonkei", "来られる")).toBe(true);
    expect(ok("食べる", "sonkei", "食べられる")).toBe(false);
  });
  it("never accepts the plain verb or the other kind", () => {
    for (const e of KEIGO) {
      for (const kind of ["sonkei", "kenjou"] as const) {
        if (!(kind === "sonkei" ? e.sonkei : e.kenjou)) continue;
        const acc = keigoAnswers(e, kind).all;
        expect(acc.length, `${e.verb} ${kind}`).toBeGreaterThan(1);
        expect(acc, `${e.verb} ${kind}`).not.toContain(e.reading);
      }
    }
    expect(ok("行く", "sonkei", "参る")).toBe(false);
    expect(ok("食べる", "kenjou", "召し上がる")).toBe(false);
  });
  it("every listed answer conjugates to its ます form", () => {
    for (const e of KEIGO) for (const x of [...(e.sonkei ?? []), ...(e.kenjou ?? [])]) {
      if (!x.cls) continue;
      expect(keigoAnswers(e, (e.sonkei ?? []).includes(x) ? "sonkei" : "kenjou").all.some((s) => s.endsWith("ます")), x.text).toBe(true);
    }
  });
});

describe("keigo questions", () => {
  it("context questions use a superior for honorific and 私 for humble", () => {
    for (let seed = 1; seed < 60; seed++) {
      const q = keigoQuestion({ seed, mode: "context" });
      expect(q.label).toBeNull();
      expect(q.sentence!.before.startsWith(q.kind === "kenjou" ? "私は" : "")).toBe(true);
      if (q.kind === "sonkei") expect(q.sentence!.before).toMatch(/^(先生|社長|部長|お客様)は/);
    }
  });
  it("filters by kind, and logs with the wrong-kind hint", () => {
    expect(keigoQuestion({ seed: 3, mode: "form", kinds: ["kenjou"] }).kind).toBe("kenjou");
    const db = fixtureDb();
    const i = KEIGO.findIndex((e) => e.verb === "行く");
    const r = answerKeigo(db, { index: i, kind: "sonkei", answer: "参ります", mode: "context" });
    expect(r.correct).toBe(false);
    expect(r.wrongKind).toBe(true);
    expect(r.expected).toBe("いらっしゃる");
    expect(answerKeigo(db, { index: i, kind: "sonkei", answer: "irasshaimasu", mode: "form" }).correct).toBe(true);
    const logged = db.prepare(`SELECT key, correct FROM practice_log WHERE drill = 'keigo' ORDER BY id`).all() as { key: string; correct: number }[];
    expect(logged).toEqual([{ key: "行く:sonkei", correct: 0 }, { key: "行く:sonkei", correct: 1 }]);
  });
});
