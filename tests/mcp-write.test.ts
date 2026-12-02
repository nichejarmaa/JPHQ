// MCP write tools: validation, audit trail, confirmation for destructive changes, AI labelling.
import { describe, it, expect, beforeEach } from "vitest";
import { z } from "zod";
import { fixtureDb } from "./fixture.ts";
import type { DB } from "../server/db.ts";
import { writeTools } from "../server/mcp-write.ts";
import { tools } from "../server/mcp-tools.ts";
import { itemCards } from "../server/srs.ts";

let db: DB;
let w: ReturnType<typeof writeTools>;
beforeEach(() => { db = fixtureDb(); w = writeTools(db); });

// Calls a tool the way the MCP server does: validate input with its schema, then run the handler.
function call<K extends keyof ReturnType<typeof writeTools>>(name: K, args: unknown) {
  const def = w[name];
  return (def.handler as (a: unknown) => unknown)(z.object(def.input).parse(args));
}
const auditCount = () => (db.prepare(`SELECT count(*) n FROM audit_log`).get() as { n: number }).n;

describe("MCP write tools", () => {
  it("adds words by id or by expression, reports unmatched words, and audits", () => {
    const r = call("add_words", { ids: [1000001], words: [{ expression: "火山", reading: "かざん" }, { expression: "存在しない" }] }) as
      { added: { id: number }[]; unmatched: string[] };
    expect(r.added.map((a) => a.id).sort()).toEqual([1000001, 1193910]);
    expect(r.unmatched).toEqual(["存在しない"]);
    expect(auditCount()).toBe(1);
    expect((db.prepare(`SELECT actor, action FROM audit_log`).get())).toMatchObject({ actor: "mcp", action: "add_words" });
  });

  it("rolls back the change and the audit row together on error", () => {
    expect(() => call("track_dimension", { kind: "vocab", ref: "1193910", dimension: "vocab_listening" })).toThrow(/Not studying/);
    expect(auditCount()).toBe(0);
  });

  it("requires confirm: true to remove an item", () => {
    call("add_kanji", { literals: ["火"] });
    expect(() => call("remove_item", { kind: "kanji", ref: "火" })).toThrow();
    expect(itemCards(db, "kanji", "火").length).toBe(1);
    call("remove_item", { kind: "kanji", ref: "火", confirm: true });
    expect(itemCards(db, "kanji", "火").length).toBe(0);
  });

  it("adds only the meaning card for kanji unless dimensions are given", () => {
    call("add_kanji", { literals: ["山"] });
    expect(itemCards(db, "kanji", "山").map((c) => c.dimension)).toEqual(["kanji_meaning"]);
    call("track_dimension", { kind: "kanji", ref: "山", dimension: "kanji_onyomi" });
    expect(itemCards(db, "kanji", "山").map((c) => c.dimension).sort()).toEqual(["kanji_meaning", "kanji_onyomi"]);
    expect(() => call("track_dimension", { kind: "kanji", ref: "山", dimension: "vocab_reading" })).toThrow(/not a kanji dimension/);
  });

  it("labels AI-written notes and sentences", () => {
    call("add_kanji", { literals: ["火"] });
    call("update_notes", { kind: "kanji", ref: "火", notes: "Looks like a campfire.", aiGenerated: true });
    expect((db.prepare(`SELECT notes FROM items WHERE ref = '火'`).get() as { notes: string }).notes).toMatch(/^\[AI-generated/);
    call("save_sentence", { text: "火山が噴火した。", aiGenerated: true });
    expect(db.prepare(`SELECT origin FROM mined_sentences`).get()).toMatchObject({ origin: "mcp-ai" });
    expect(call("save_sentence", { text: "火山が噴火した。" })).toMatchObject({ duplicate: true });
  });

  it("validates settings and exposes the audit log as a read tool", () => {
    expect(() => call("update_settings", { newPerDay: -1 })).toThrow();
    call("update_settings", { newPerDay: 30 });
    const log = (tools(db).get_audit_log.handler as (a: unknown) => { action: string }[])({ limit: 10 });
    expect(log[0].action).toBe("update_settings");
  });
});

describe("MCP study schedule tools", () => {
  it("fits tomorrow to 90 minutes keeping vocabulary, kanji and listening", () => {
    call("set_study_plan", { day: "tomorrow", blocks: [
      { subject: "kanji", minutes: 25 }, { subject: "vocabulary", minutes: 20 }, { subject: "grammar", minutes: 30 },
      { subject: "listening", minutes: 20 }, { subject: "immersion", minutes: 60 },
    ] });
    const r = call("scale_study_plan", { day: "tomorrow", totalMinutes: 90, prioritize: ["vocabulary", "kanji", "listening"] }) as
      { plan?: { blocks: { subject: string; minutes: number }[] }; blocks?: { subject: string; minutes: number }[] };
    const blocks = r.plan?.blocks ?? r.blocks!;
    expect(blocks.reduce((s, b) => s + b.minutes, 0)).toBe(90);
    for (const [subj, min] of [["kanji", 25], ["vocabulary", 20], ["listening", 20]] as const) {
      expect(blocks.find((b) => b.subject === subj)?.minutes).toBe(min);
    }
    expect(auditCount()).toBe(2);
    expect(() => call("set_study_plan", { day: "next week", blocks: [] })).toThrow();
  });
});
