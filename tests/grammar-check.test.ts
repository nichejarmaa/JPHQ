// Your own check of AI-drafted grammar explanations: stored per point, shown in lists, synced.
import { describe, it, expect } from "vitest";
import { grammarDetail, listGrammar, setGrammarCheck } from "../server/grammar.ts";
import { getSettings } from "../server/settings.ts";
import { fixtureDb } from "./fixture.ts";

describe("grammar checks", () => {
  const setup = () => {
    const db = fixtureDb();
    db.prepare(`INSERT INTO grammar_points (id, level, data, source_kind) VALUES ('n5-wa', 5, '{"pattern":"〜は","meaning":"topic","formation":[],"explanation":"x"}', 'ai')`).run();
    return db;
  };

  it("marks reviewed, flags with a note, and undoes", () => {
    const db = setup();
    expect(grammarDetail(db, "n5-wa")!.check).toBeNull();
    setGrammarCheck(db, "n5-wa", "reviewed", "ignored", 1000);
    expect(grammarDetail(db, "n5-wa")!.check).toEqual({ status: "reviewed", note: "", at: 1000 });
    setGrammarCheck(db, "n5-wa", "flagged", "  wrong register ", 2000);
    expect(listGrammar(db, 5)[0].check).toEqual({ status: "flagged", note: "wrong register", at: 2000 });
    setGrammarCheck(db, "n5-wa", "unreviewed");
    expect(listGrammar(db, 5)[0].check).toBeNull();
  });

  it("refuses unknown points and leaves real settings alone", () => {
    const db = setup();
    expect(setGrammarCheck(db, "n5-nope", "reviewed")).toBeNull();
    setGrammarCheck(db, "n5-wa", "reviewed");
    expect(getSettings(db)).not.toHaveProperty("grammar.check:n5-wa");
  });

  it("goes into the sync outbox like any setting", () => {
    const db = setup();
    db.prepare(`UPDATE sync_control SET enabled = 1`).run();
    setGrammarCheck(db, "n5-wa", "reviewed", "", 5);
    const op = db.prepare(`SELECT type, reg FROM sync_outbox ORDER BY rowid DESC LIMIT 1`).get() as { type: string; reg: string };
    expect(op).toEqual({ type: "setting", reg: "setting:grammar.check:n5-wa" });
  });
});
