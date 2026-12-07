// Export, API and MCP tool handlers.
import { describe, it, expect, beforeEach } from "vitest";
import { z } from "zod";
import type { DB } from "../server/db.ts";
import { addItem, itemCards, submitReview } from "../server/srs.ts";
import { exportLearnerData, reviewLogCsv } from "../server/export.ts";
import { api } from "../server/api.ts";
import { tools, resources, ToolError } from "../server/mcp-tools.ts";
import { fixtureDb, uid } from "./fixture.ts";

let db: DB;
beforeEach(() => { db = fixtureDb(); });

const reviewMeaning = (ref: string, rating: 1 | 2 | 3 | 4 = 3) =>
  submitReview(db, { id: uid(), cardId: itemCards(db, "kanji", ref).find((c) => c.dimension === "kanji_meaning")!.id, rating, reviewedAt: Date.now(), durationMs: 2500 });

describe("export", () => {
  it("contains items, cards and review logs", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    reviewMeaning("火");
    const e = exportLearnerData(db);
    expect(e.format).toBe("japanese-hq-export");
    expect(e.items).toHaveLength(1);
    expect(e.cards.length).toBeGreaterThanOrEqual(3);
    expect(e.reviewLogs).toHaveLength(1);
    expect(e.sources.length).toBeGreaterThan(0);
  });
  it("writes review logs as CSV", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    reviewMeaning("火");
    const lines = reviewLogCsv(db).split("\n");
    expect(lines[0]).toMatch(/^reviewed_at,kind,ref,dimension,rating/);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/,kanji,火,kanji_meaning,3,scheduled,2500,/);
  });
});

describe("HTTP API", () => {
  const call = async (app: ReturnType<typeof api>, method: string, path: string, body?: unknown) => {
    const r = await app.request(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };

  it("adds an item, serves the queue and accepts an outbox batch idempotently", async () => {
    const app = api(db);
    expect((await call(app, "POST", "/items", { kind: "kanji", ref: "火" })).status).toBe(200);
    const q = await call(app, "GET", "/review/queue");
    expect(q.body.cards[0]).toMatchObject({ ref: "火", dimension: "kanji_meaning", kanji: { literal: "火" } });
    const r = { id: uid(), cardId: q.body.cards[0].id, rating: 3, reviewedAt: Date.now() };
    const first = await call(app, "POST", "/review", { reviews: [r] });
    const again = await call(app, "POST", "/review", { reviews: [r] });
    expect(first.body.results[0]).toMatchObject({ ok: true, duplicate: false });
    expect(again.body.results[0]).toMatchObject({ ok: true, duplicate: true });
  });

  it("skips kun'yomi cards for kanji without kun readings", async () => {
    db.prepare(`UPDATE kanji SET data = json_set(data, '$.kun', json('[]')) WHERE literal = '炎'`).run();
    const res = await call(api(db), "POST", "/items", { kind: "kanji", ref: "炎", dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    expect(res.body.cards.map((c: { dimension: string }) => c.dimension).sort()).toEqual(["kanji_meaning", "kanji_onyomi"]);
  });

  it("validates input", async () => {
    const app = api(db);
    expect((await call(app, "POST", "/items", { kind: "kanji", ref: "x" })).status).toBe(404);
    expect((await call(app, "POST", "/items", { kind: "grammar", ref: "x" })).status).toBe(404);
    expect((await call(app, "POST", "/items", { kind: "sentence", ref: "x" })).status).toBe(400);
    expect((await call(app, "POST", "/review", { id: "short", cardId: 1, rating: 9, reviewedAt: 1 })).status).toBe(400);
  });

  it("requires the token when one is configured", async () => {
    const app = api(db, "secret-token");
    expect((await call(app, "GET", "/settings")).status).toBe(401);
    const ok = await app.request("/settings", { headers: { authorization: "Bearer secret-token" } });
    expect(ok.status).toBe(200);
  });
});

describe("MCP tools", () => {
  it("are read-only and return domain data", () => {
    const t = tools(db);
    expect(Object.keys(t).sort()).toEqual([
      "get_audit_log", "get_conversation_answers", "get_due_summary", "get_grammar", "get_jlpt_coverage", "get_jlpt_readiness", "get_kanji", "get_learning_path", "get_mined_sentences", "get_notepad", "get_practice_history",
      "get_reading_history", "get_related_kanji", "get_review_history", "get_spoken_attempts", "get_study_schedule", "get_study_stats", "get_study_time", "get_weak_areas",
      "get_word", "list_grammar", "list_studied_items", "lookup_user_dictionaries", "recommend_kanji", "search_dictionary",
    ]);
    const before = JSON.stringify(exportLearnerData(db).items);
    const ARGS: Record<string, unknown> = {
      get_kanji: { literal: "火" }, get_related_kanji: { literal: "火" }, get_word: { id: 1193910 }, list_studied_items: { kind: "kanji" },
      search_dictionary: { query: "fire" }, list_grammar: { level: 5 }, get_jlpt_readiness: { level: 5 }, lookup_user_dictionaries: { term: "火" },
    };
    for (const [name, def] of Object.entries(t)) {
      if (name === "get_grammar") continue; // the fixture has no grammar points; covered by its own error path
      const args = z.object(def.input).parse(ARGS[name] ?? {});
      expect(() => (def.handler as (a: unknown) => unknown)(args)).not.toThrow();
    }
    expect(JSON.stringify(exportLearnerData(db).items)).toBe(before);
  });

  it("validates kanji input", () => {
    expect(z.object(tools(db).get_kanji.input).safeParse({ literal: "abc" }).success).toBe(false);
    expect(z.object(tools(db).get_kanji.input).safeParse({ literal: "火" }).success).toBe(true);
  });

  it("explains unknown ids and flags non-compositional words", () => {
    const t = tools(db);
    expect(() => t.get_word.handler({ id: 1 })).toThrow(ToolError);
    const kyou = t.get_word.handler({ id: 1579110 }) as { compositionNotes: string[] };
    expect(kyou.compositionNotes[0]).toMatch(/Jukujikun/);
  });

  it("summarises the graph neighbourhood", () => {
    const rel = tools(db).get_related_kanji.handler({ literal: "休" }) as {
      elements: { char: string; sharedBy: string[] }[]; compounds: unknown[];
    };
    expect(rel.elements.map((e) => e.char).sort()).toEqual(["⺅", "木"].sort());
    expect(rel.elements.find((e) => e.char === "木")!.sharedBy).toContain("本");
    const hi = tools(db).get_related_kanji.handler({ literal: "火" }) as { usedIn: { char: string }[]; compounds: { word: string }[] };
    expect(hi.usedIn.map((u) => u.char)).toContain("炎");
    expect(hi.compounds.map((c) => c.word)).toContain("火山 volcano");
  });

  it("reports review history and studied items", () => {
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi", "kanji_kunyomi"] });
    reviewMeaning("火", 1);
    const t = tools(db);
    const h = t.get_review_history.handler({ days: 1, limit: 10, kind: "kanji", ref: "火" }) as { rating: number; dimension: string }[];
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ rating: 1, dimension: "kanji_meaning" });
    expect(t.list_studied_items.handler({ kind: "kanji", limit: 10 })).toHaveLength(1);
    expect((t.get_weak_areas.handler({ limit: 5 }) as unknown[]).length).toBe(1);
  });

  it("exposes resources", () => {
    const r = resources(db);
    expect(Object.values(r).map((x) => x.uri).sort()).toEqual(["jhq://dashboard", "jhq://path", "jhq://settings", "jhq://sources", "jhq://study-schedule"]);
    expect(r.settings.read()).toMatchObject({ newPerDay: 20, kanjiReadingCards: false });
  });
});
