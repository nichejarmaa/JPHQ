// VOICEVOX proxy (server/voicevox.ts) against a stub engine: status, synthesis, clips kept on disk
// (repeats and a closed engine), and refusing bad input.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { voicevoxRoutes } from "../server/voicevox.ts";

const ENGINE = "http://vv.test";
const SPEAKERS = [
  { name: "もち子さん", speaker_uuid: "11111111-2222-3333-4444-555555555555", styles: [{ name: "ノーマル", id: 20, type: "talk" }, { name: "歌", id: 3001, type: "sing" }] },
  { name: "四国めたん", speaker_uuid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", styles: [{ name: "ノーマル", id: 2 }, { name: "ツンツン", id: 6, type: "streaming_talk" }, { name: "歌", id: 3002, type: "singing_teacher" }] },
  { name: "Singer", speaker_uuid: "99999999-9999-9999-9999-999999999999", styles: [{ name: "x", id: 9000, type: "frame_decode" }] },
];
const WAV = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);

describe("VOICEVOX proxy", () => {
  let dir: string;
  let up: boolean;
  let calls: { url: string; body?: string }[];
  const stub: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, body: init?.body as string | undefined });
    if (!up) throw new TypeError("fetch failed");
    const u = new URL(url);
    if (u.pathname === "/version") return Response.json("0.25.0");
    if (u.pathname === "/speakers") return Response.json(SPEAKERS);
    if (u.pathname === "/speaker_info") return Response.json({ policy: "クレジット: VOICEVOX:もち子さん", portrait: "…" });
    if (u.pathname === "/audio_query") return Response.json({ accent_phrases: [], speedScale: 1, kana: u.searchParams.get("text") });
    if (u.pathname === "/accent_phrases") return Response.json([{ moras: [{ text: "ヤ", pitch: 5.4 }], accent: 2, kana: u.searchParams.get("text") }]);
    if (u.pathname === "/synthesis") return new Response(WAV, { headers: { "content-type": "audio/wav" } });
    return new Response("no", { status: 404 });
  };
  const app = () => voicevoxRoutes(dir, ENGINE, stub);
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "jhq-vv-")); up = true; calls = []; });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("lists the speaking voices only, or says it isn't running", async () => {
    const s = await (await app().request("/status")).json();
    expect(s.running).toBe(true);
    expect(s.version).toBe("0.25.0");
    expect(s.speakers).toEqual([
      { name: "もち子さん", uuid: SPEAKERS[0].speaker_uuid, styles: [{ id: 20, name: "ノーマル" }] },
      { name: "四国めたん", uuid: SPEAKERS[1].speaker_uuid, styles: [{ id: 2, name: "ノーマル" }, { id: 6, name: "ツンツン" }] },
    ]);
    up = false;
    expect(await (await app().request("/status")).json()).toEqual({ running: false, saved: { clips: 0, bytes: 0 }, engine: { state: "off" } });
  });

  it("makes a clip once at the asked speed, then plays the kept copy, even with VOICEVOX closed", async () => {
    const r = await app().request(`/speak?text=${encodeURIComponent("やま")}&speaker=20&speed=1.1`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("audio/wav");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(WAV);
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/audio_query", "/synthesis"]);
    expect(new URL(calls[0].url).searchParams.get("text")).toBe("やま");
    expect(JSON.parse(calls[1].body!).speedScale).toBe(1.1);
    expect(readdirSync(dir).filter((f) => f.endsWith(".wav"))).toHaveLength(1);

    up = false;
    calls = [];
    const again = await app().request(`/speak?text=${encodeURIComponent("やま")}&speaker=20&speed=1.10`);
    expect(again.status).toBe(200);
    expect(calls).toEqual([]);
    const status = await (await app().request("/status")).json();
    expect(status.saved).toEqual({ clips: 1, bytes: WAV.byteLength });
  });

  it("says a word with the accent it's given, kept apart from the same text without one", async () => {
    const kana = "ヤマ'ガ";
    const r = await app().request(`/speak?${new URLSearchParams({ text: "山が", speaker: "20", kana })}`);
    expect(r.status).toBe(200);
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/audio_query", "/accent_phrases", "/synthesis"]);
    const ask = new URL(calls[1].url).searchParams;
    expect([ask.get("text"), ask.get("is_kana")]).toEqual([kana, "true"]);
    expect(JSON.parse(calls[2].body!).accent_phrases[0].kana).toBe(kana);
    await app().request(`/speak?${new URLSearchParams({ text: "山が", speaker: "20" })}`);
    expect(readdirSync(dir).filter((f) => f.endsWith(".wav"))).toHaveLength(2);
    expect((await app().request(`/speak?${new URLSearchParams({ text: "山が", speaker: "20", kana: "やま" })}`)).status).toBe(400);
  });

  it("answers 503 for a new clip while VOICEVOX is closed, so the app falls back", async () => {
    up = false;
    const r = await app().request(`/speak?text=${encodeURIComponent("かわ")}&speaker=20`);
    expect(r.status).toBe(503);
  });

  it("refuses bad input and deletes kept clips", async () => {
    expect((await app().request("/speak?text=&speaker=20")).status).toBe(400);
    expect((await app().request(`/speak?text=a&speaker=x`)).status).toBe(400);
    expect((await app().request(`/speak?text=${"あ".repeat(301)}&speaker=20`)).status).toBe(400);
    expect((await app().request("/policy/not-a-uuid")).status).toBe(400);
    expect(await (await app().request(`/policy/${SPEAKERS[0].speaker_uuid}`)).json()).toEqual({ policy: "クレジット: VOICEVOX:もち子さん" });
    await app().request(`/speak?text=a&speaker=2`);
    expect(readdirSync(dir)).toHaveLength(1);
    await app().request("/saved", { method: "DELETE" });
    expect((await (await app().request("/status")).json()).saved.clips).toBe(0);
  });
});
