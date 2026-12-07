// The notepad: one synced note, saved through the API and readable over MCP.
import { describe, expect, it } from "vitest";
import { fixtureDb } from "./fixture.ts";
import { api } from "../server/api.ts";
import { tools } from "../server/mcp-tools.ts";
import { getNotepad, saveNotepad } from "../server/notepad.ts";
import { getSettings } from "../server/settings.ts";

describe("notepad", () => {
  it("starts empty, saves through the API and is readable over MCP", async () => {
    const db = fixtureDb();
    expect(getNotepad(db)).toEqual({ text: "", at: 0 });
    const res = await api(db).request("/notepad", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "聞いた言葉：ぎりぎり\nask about 〜わけ" }),
    });
    expect(res.status).toBe(200);
    expect((await (await api(db).request("/notepad")).json()).text).toBe("聞いた言葉：ぎりぎり\nask about 〜わけ");
    const read = (tools(db).get_notepad.handler as (a: object) => { text: string; updatedAt: string | null })({});
    expect(read.text).toContain("ぎりぎり");
    expect(read.updatedAt).toMatch(/^\d{4}-/);
    expect(getSettings(db)).not.toHaveProperty("notepad");
  });

  it("syncs each change once and skips saves that change nothing", () => {
    const db = fixtureDb();
    db.prepare(`UPDATE sync_control SET enabled = 1`).run();
    const count = () => (db.prepare(`SELECT count(*) n FROM sync_outbox WHERE reg = 'setting:notepad'`).get() as { n: number }).n;
    saveNotepad(db, "a", 1);
    saveNotepad(db, "a", 2);
    expect(count()).toBe(1);
    expect(getNotepad(db).at).toBe(1);
    saveNotepad(db, "ab", 3);
    expect(count()).toBe(2);
  });
});
