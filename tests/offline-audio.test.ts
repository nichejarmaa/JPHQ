// Offline native recordings: which recordings the study items need (shared engine code) and the
// desktop store that downloads, serves and deletes them (server/audioStore.ts).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DB } from "../server/db.ts";
import { addItem } from "../server/srs.ts";
import { wantedAudio } from "../server/offlineAudio.ts";
import { audioStoreRoutes } from "../server/audioStore.ts";
import { fixtureDb, WORDS } from "./fixture.ts";

describe("wantedAudio", () => {
  let db: DB;
  beforeEach(() => {
    db = fixtureDb();
    const s = db.prepare(`INSERT INTO sentences (id, jp, en) VALUES (?,?,?)`);
    const sw = db.prepare(`INSERT INTO sentence_words (sentence_id, entry_id, form) VALUES (?,?,?)`);
    const a = db.prepare(`INSERT INTO sentence_audio (sentence_id, audio_id, author, license) VALUES (?,?,?,?)`);
    const yama = Number(WORDS.yama.id);
    // Five recorded sentences with 山 (only the 3 shortest are wanted), one without a recording.
    for (let i = 0; i < 5; i++) { s.run(100 + i, "山" + "。".repeat(i + 1), null); sw.run(100 + i, yama, "山"); a.run(100 + i, 5000 + i, "x", null); }
    s.run(110, "山が高い。", null); sw.run(110, yama, "山");
    // A sentence for 火 (not studied).
    s.run(120, "火だ。", null); sw.run(120, Number(WORDS.hi.id), "火"); a.run(120, 6000, "x", null);
    // Grammar example with a recording.
    db.prepare(`INSERT INTO grammar_points (id, level, data, source_kind) VALUES ('n5-wa', 5, '{"pattern":"〜は"}', 'ai')`).run();
    db.prepare(`INSERT INTO grammar_examples (grammar_id, sentence_id) VALUES ('n5-wa', 104)`).run();
  });

  it("is empty with nothing studied", () => {
    expect(wantedAudio(db)).toEqual([]);
  });

  it("takes the shortest recorded sentences of studied words and grammar examples", () => {
    addItem(db, "vocab", WORDS.yama.id);
    expect(wantedAudio(db)).toEqual([5000, 5001, 5002]);
    addItem(db, "grammar", "n5-wa");
    expect(wantedAudio(db)).toEqual([5000, 5001, 5002, 5004]);
  });

  it("skips words missing from this device's dictionary", () => {
    addItem(db, "vocab", "99999999");
    expect(wantedAudio(db)).toEqual([]);
  });
});

describe("desktop audio store", () => {
  let dir: string;
  let calls: string[];
  const mp3 = new Uint8Array([0xff, 0xfb, 1, 2, 3]);
  const fakeFetch = (async (url: string) => {
    calls.push(String(url));
    if (String(url).endsWith("/404")) return new Response("missing", { status: 404, headers: { "content-type": "text/html" } });
    return new Response(mp3, { headers: { "content-type": "audio/mpeg" } });
  }) as typeof fetch;
  beforeEach(() => { dir = join(mkdtempSync(join(tmpdir(), "jhq-audio-")), "audio"); calls = []; });
  afterEach(() => rmSync(join(dir, ".."), { recursive: true, force: true }));

  it("downloads once, lists, serves and deletes", async () => {
    const r = audioStoreRoutes(dir, fakeFetch);
    expect(await (await r.request("/")).json()).toEqual({ ids: [], bytes: 0 });
    expect(await (await r.request("/123", { method: "POST" })).json()).toEqual({ id: 123, bytes: 5 });
    await r.request("/123", { method: "POST" }); // already saved: no second download
    expect(calls).toEqual(["https://tatoeba.org/en/audio/download/123"]);
    expect(readdirSync(dir)).toEqual(["123.mp3"]);
    expect(await (await r.request("/")).json()).toEqual({ ids: [123], bytes: 5 });

    const got = await r.request("/123");
    expect(got.headers.get("content-type")).toBe("audio/mpeg");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(mp3);
    expect((await r.request("/124")).status).toBe(404);

    await r.request("/", { method: "DELETE" });
    expect(existsSync(dir)).toBe(false);
  });

  it("refuses bad ids and non-audio answers", async () => {
    const r = audioStoreRoutes(dir, fakeFetch);
    expect((await r.request("/abc", { method: "POST" })).status).toBe(400);
    expect((await r.request("/404", { method: "POST" })).status).toBe(502);
    expect(existsSync(dir)).toBe(false);
  });
});
