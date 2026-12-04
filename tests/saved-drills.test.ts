// Saved drills: only drill links, exact flash items, rename / used / delete (a synced tombstone).
import { describe, it, expect } from "vitest";
import { savedDrillRoutes } from "../server/routes/savedDrills.ts";
import { getSavedDrill, listSavedDrills, saveDrill, updateSavedDrill, deleteSavedDrill } from "../server/savedDrills.ts";
import { getSettings } from "../server/settings.ts";
import { fixtureDb } from "./fixture.ts";

describe("saved drills", () => {
  it("keeps drill links, newest used first, and refuses other pages", () => {
    const db = fixtureDb();
    const a = saveDrill(db, { name: "Hiragana k s n", path: "/kana/drill?script=hiragana&groups=basic&rows=k,s,n&n=20", desc: "x" }, 1);
    const b = saveDrill(db, { name: " Keigo ", path: "/basics/keigo?mode=context" }, 2);
    expect(b.name).toBe("Keigo");
    expect(listSavedDrills(db).map((d) => d.id)).toEqual([b.id, a.id]);
    updateSavedDrill(db, a.id, { used: true }, 3);
    expect(listSavedDrills(db).map((d) => d.id)).toEqual([a.id, b.id]);
    expect(() => saveDrill(db, { name: "x", path: "/settings" })).toThrow(/Only drill pages/);
    expect(() => saveDrill(db, { name: "x", path: "https://example.com/flash" })).toThrow(/Only drill pages/);
    expect(() => saveDrill(db, { name: "  ", path: "/flash" })).toThrow(/name/);
    // Stored as settings rows without disturbing the real settings.
    expect(getSettings(db).newPerDay).toBe(20);
  });
  it("a flash round with items reopens on itself", () => {
    const db = fixtureDb();
    const items = [{ type: "kanji" as const, key: "kanji:食", text: "食", readings: ["ショク", "たべる"] }];
    const d = saveDrill(db, { name: "Round", path: "/flash", items });
    expect(d.path).toBe(`/flash?saved=${d.id}`);
    expect(listSavedDrills(db)[0].items).toEqual(items);
  });
  it("rename and delete through the routes; delete leaves a tombstone row", async () => {
    const db = fixtureDb();
    const app = savedDrillRoutes(db);
    const json = { "content-type": "application/json" };
    const d = await (await app.request("/", { method: "POST", headers: json, body: JSON.stringify({ name: "Flash N5", path: "/flash?types=kanji&pool=level&level=5" }) })).json() as { id: string };
    await app.request(`/${d.id}`, { method: "PATCH", headers: json, body: JSON.stringify({ name: "N5 kanji" }) });
    expect((await (await app.request(`/${d.id}`)).json() as { name: string }).name).toBe("N5 kanji");
    expect((await app.request(`/${d.id}`, { method: "DELETE" })).status).toBe(200);
    expect(listSavedDrills(db)).toEqual([]);
    expect(() => getSavedDrill(db, d.id)).toThrow(expect.objectContaining({ status: 404 }));
    expect(db.prepare(`SELECT count(*) n FROM settings WHERE key LIKE 'drill.saved:%'`).get()).toEqual({ n: 1 });
    expect(() => deleteSavedDrill(db, d.id)).toThrow();
  });
});
