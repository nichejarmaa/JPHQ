// Conversation cards: the question bank, saving an answer (item + card + notes), your own questions
// (settings rows with a tombstone), review content, and sync skipping item kinds it doesn't know.
import { describe, expect, it } from "vitest";
import { fixtureDb } from "./fixture.ts";
import { api } from "../server/api.ts";
import { acceptCheck, addQuestion, deleteQuestion, dismissCheck, forgetAnswer, getConvo, listConvo, logSpoken, saveAnswer, spokenAttempts } from "../server/convo.ts";
import { tools } from "../server/mcp-tools.ts";
import { writeTools } from "../server/mcp-write.ts";
import { itemCards } from "../server/srs.ts";
import { applyOps } from "../server/sync/apply.ts";
import { BLANK, CONVO_QUESTIONS, CONVO_TOPICS } from "../shared/convo.ts";

describe("conversation bank", () => {
  it("has unique ids, Japanese questions and answer patterns with a blank or a full answer", () => {
    const ids = CONVO_QUESTIONS.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    const tatoeba = CONVO_QUESTIONS.flatMap((q) => (q.tatoeba ? [q.tatoeba] : []));
    expect(new Set(tatoeba).size).toBe(tatoeba.length);
    for (const q of CONVO_QUESTIONS) {
      expect(q.jp).toMatch(/[？。]$/);
      expect(q.frames.length).toBeGreaterThan(0);
      expect(CONVO_TOPICS).toContain(q.topic);
      for (const f of q.frames) expect(f).toMatch(/[。]$/);
    }
    expect(CONVO_QUESTIONS.some((q) => q.frames.some((f) => f.includes(BLANK)))).toBe(true);
  });
});

describe("conversation cards", () => {
  it("saving an answer adds the question to reviews; editing keeps one card", async () => {
    const db = fixtureDb();
    expect(getConvo(db, "fav-food")?.answer).toBeNull();
    const v = saveAnswer(db, "fav-food", "  ラーメンが一番好きです。 ");
    expect(v.answer).toBe("ラーメンが一番好きです。");
    expect(v.mastery).toBe("new");
    expect(itemCards(db, "convo", "fav-food").map((c) => c.dimension)).toEqual(["convo_answer"]);
    saveAnswer(db, "fav-food", "寿司が好きです。");
    expect(itemCards(db, "convo", "fav-food")).toHaveLength(1);
    expect(listConvo(db).find((q) => q.ref === "fav-food")?.answer).toBe("寿司が好きです。");
    expect(() => saveAnswer(db, "fav-food", "   ")).toThrow(/answer/);
    expect(() => saveAnswer(db, "no-such-question", "x")).toThrow(/No such question/);

    // The review queue carries the question and your answer.
    const res = await api(db).request("/review/queue?kind=convo");
    const q = (await res.json()) as { cards: { kind: string; convo: { jp: string; answer: string } }[] };
    expect(q.cards).toHaveLength(1);
    expect(q.cards[0].convo.jp).toBe("好きな食べ物は何ですか？");
    expect(q.cards[0].convo.answer).toBe("寿司が好きです。");

    forgetAnswer(db, "fav-food");
    expect(itemCards(db, "convo", "fav-food")).toHaveLength(0);
    expect(getConvo(db, "fav-food")?.answer).toBeNull();
  });

  it("your own questions: Japanese only, answerable, deleted with a tombstone", () => {
    const db = fixtureDb();
    expect(() => addQuestion(db, { jp: "What whisky do you like?" })).toThrow(/Japanese/);
    const q = addQuestion(db, { jp: " どんなウイスキーが好きですか？ ", en: "What whisky do you like?" });
    expect(q).toMatchObject({ jp: "どんなウイスキーが好きですか？", source: "mine", topic: "My questions", answer: null });
    saveAnswer(db, q.ref, "スモーキーなのが好きです。");
    expect(listConvo(db).filter((x) => x.source === "mine")).toHaveLength(1);
    expect(() => deleteQuestion(db, "fav-food")).toThrow(/your own/);
    deleteQuestion(db, q.ref);
    expect(listConvo(db).filter((x) => x.source === "mine")).toHaveLength(0);
    expect(itemCards(db, "convo", q.ref)).toHaveLength(0);
    const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(`convo.q:${q.ref.slice(2)}`) as { value: string };
    expect(JSON.parse(row.value).deleted).toBe(true);
  });

  it("sync applies conversation items and skips kinds it doesn't know", () => {
    const db = fixtureDb();
    const at = Date.now();
    const res = applyOps(db, [
      { id: "b:1", device: "b", seq: 1, at, type: "item.add", data: { kind: "convo", ref: "from", notes: "", origin: "app", created_at: at } },
      { id: "b:2", device: "b", seq: 2, at: at + 1, type: "item.notes", data: { kind: "convo", ref: "from", notes: "東京出身です。" } },
      { id: "b:3", device: "b", seq: 3, at, type: "item.add", data: { kind: "future-kind", ref: "x", notes: "", origin: "app", created_at: at } },
    ], { me: "a" });
    expect(res.errors).toEqual([]);
    expect(getConvo(db, "from")?.answer).toBe("東京出身です。");
    expect(db.prepare(`SELECT count(*) n FROM items WHERE kind = 'future-kind'`).get()).toEqual({ n: 0 });
  });
});

describe("checking answers through Claude (MCP)", () => {
  it("lists recent answers with what was said aloud, saves a check, and lets you use or dismiss it", () => {
    const db = fixtureDb();
    saveAnswer(db, "fav-food", "ラーメンが好きです。", 1000);
    saveAnswer(db, "alcohol", "はい、ウイスキーをよく飲みます。", 2000);
    logSpoken(db, "convo:alcohol", "はい、ウイスキーを飲みます", "はい、ウイスキーをよく飲みます。", 70, 3000);

    const read = tools(db).get_conversation_answers.handler as (a: unknown) => { answers: { ref: string; spokenRecently: { heard: string; understood: boolean }[] }[] };
    const { answers } = read({ limit: 10, uncheckedOnly: false });
    expect(answers.map((a) => a.ref)).toEqual(["alcohol", "fav-food"]);
    expect(answers[0].spokenRecently).toEqual([expect.objectContaining({ heard: "はい、ウイスキーを飲みます", understood: false })]);
    expect(spokenAttempts(db)).toHaveLength(1);

    const check = writeTools(db).check_conversation_answer.handler as (a: unknown) => unknown;
    // A check on an answer that has since changed is refused.
    expect(() => check({ ref: "fav-food", answer: "寿司が好きです。", verdict: "natural", notes: "ok" })).toThrow(/changed/);
    expect(() => check({ ref: "fav-food", answer: "ラーメンが好きです。", verdict: "fix", notes: "x" })).toThrow(/corrected/);
    check({ ref: "fav-food", answer: "ラーメンが好きです。", verdict: "fix", corrected: "ラーメンが大好きです。", notes: "Fine; 大好き sounds warmer." });
    expect(getConvo(db, "fav-food")?.check).toMatchObject({ verdict: "fix", corrected: "ラーメンが大好きです。", by: "Claude (AI)", stale: false });
    expect(read({ limit: 10, uncheckedOnly: true }).answers.map((a) => a.ref)).toEqual(["alcohol"]);
    expect(db.prepare(`SELECT count(*) n FROM audit_log WHERE action = 'check_conversation_answer'`).get()).toEqual({ n: 1 });

    // Using the correction replaces the answer and puts the check away.
    expect(acceptCheck(db, "fav-food").answer).toBe("ラーメンが大好きです。");
    expect(getConvo(db, "fav-food")?.check).toBeNull();

    // Changing the answer marks an old check stale; dismissing hides it.
    check({ ref: "alcohol", answer: "はい、ウイスキーをよく飲みます。", verdict: "natural", notes: "Natural." });
    saveAnswer(db, "alcohol", "はい、よく飲みます。");
    expect(getConvo(db, "alcohol")?.check?.stale).toBe(true);
    expect(() => acceptCheck(db, "alcohol")).toThrow();
    dismissCheck(db, "alcohol");
    expect(getConvo(db, "alcohol")?.check).toBeNull();
  });

  it("logs a spoken attempt from the compare endpoint when given a key", async () => {
    const db = fixtureDb();
    const res = await api(db).request("/speech/compare", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ heard: ["お酒は飲まれますか?"], expected: "お酒は飲まれますか？", key: "convo:alcohol" }),
    });
    expect(((await res.json()) as { score: number }).score).toBe(100);
    expect(spokenAttempts(db)).toEqual([expect.objectContaining({ key: "convo:alcohol", understood: true })]);
  });
});
