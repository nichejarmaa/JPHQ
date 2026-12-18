// Desktop/server host only: VOICEVOX (https://voicevox.hiroshiba.jp/), a free Japanese neural
// text-to-speech engine the learner installs and runs themselves. While it runs it serves an HTTP
// API on 127.0.0.1:50021; this proxies it (same origin for the app, so no CORS) and keeps every clip
// it makes in <data folder>/voicevox, so a repeat plays at once, even with VOICEVOX closed.
// Mounted at /api/voicevox by server/main.ts. Never installs or starts anything. The phone build
// doesn't mount it: there the client never asks (src/lib/speech.ts).
//
// Engine API used: GET /version, GET /speakers ([{ name, speaker_uuid, styles: [{ name, id, type? }] }],
// a style id is the `speaker` of the other calls; type "talk", "streaming_talk" (0.26) or missing =
// speech; "sing", "singing_teacher" and "frame_decode" are for singing),
// GET /speaker_info?speaker_uuid= ({ policy: the character's terms, … }),
// audio_query's accent_phrases: [{ moras: [{ text, pitch, … }], accent, … }] (used by GET /accent),
// POST /audio_query?text=&speaker= (→ query JSON with speedScale …), POST /synthesis?speaker= (query → WAV),
// POST /accent_phrases?text=&speaker=&is_kana=true (kana with ' after the accented mora → accent_phrases).
import { Hono } from "hono";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineStarter } from "./voicevoxEngine.ts";

export const VOICEVOX_URL = "http://127.0.0.1:50021";
const MAX_TEXT = 300;
const UUID = /^[0-9a-f-]{36}$/i;
const SINGING = new Set(["sing", "singing_teacher", "frame_decode"]);

export interface VoicevoxSpeaker { name: string; uuid: string; styles: { id: number; name: string }[] }
export type VoicevoxStatus = { running: true; version: string; speakers: VoicevoxSpeaker[] } | { running: false };
export type EngineStarter = ReturnType<typeof engineStarter>;

// The file a clip is kept in: same text, voice, speed (and accent kana) → same file.
export const clipName = (text: string, speaker: number, speed: string, kana = "") =>
  `${createHash("sha256").update(`${speaker}|${speed}|${text}${kana ? `|${kana}` : ""}`).digest("hex").slice(0, 32)}.wav`;
// VOICEVOX's kana notation as the app sends it: katakana with ' marking the accent.
const KANA = /^[ァ-ヶ']{1,60}$/;

// starter: the desktop app starts the engine itself when it isn't running (server/voicevoxEngine.ts).
export function voicevoxRoutes(dir: string, engine = process.env.JHQ_VOICEVOX_URL ?? VOICEVOX_URL, get: typeof fetch = fetch,
  starter: EngineStarter = engineStarter({ enabled: false })) {
  const r = new Hono();
  const call = async (path: string, init: RequestInit = {}, timeoutMs = 2500) => {
    const res = await get(`${engine}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`VOICEVOX answered ${res.status}`);
    return res;
  };
  const saved = () => {
    if (!existsSync(dir)) return { clips: 0, bytes: 0 };
    const files = readdirSync(dir).filter((f) => f.endsWith(".wav"));
    return { clips: files.length, bytes: files.reduce((n, f) => n + statSync(join(dir, f)).size, 0) };
  };

  // Is VOICEVOX running, and which speaking voices does it have? Plus the clips kept on disk.
  r.get("/status", async (c) => {
    try {
      const version = (await (await call("/version")).json()) as string;
      const list = (await (await call("/speakers")).json()) as { name: string; speaker_uuid: string; styles: { name: string; id: number; type?: string }[] }[];
      const speakers: VoicevoxSpeaker[] = list.map((s) => ({
        name: s.name, uuid: s.speaker_uuid,
        styles: s.styles.filter((st) => !SINGING.has(st.type ?? "")).map((st) => ({ id: st.id, name: st.name })),
      })).filter((s) => s.styles.length);
      starter.running();
      return c.json({ running: true, version, speakers, saved: saved(), engine: starter.status() });
    } catch {
      return c.json({ running: false, saved: saved(), engine: starter.status() });
    }
  });

  // Start the engine (desktop app, once per run) when nothing answers. Never stops one. The custom
  // header can't come from another website's page (browsers would ask first, and this server says no),
  // so only the app itself can start a program on this PC.
  r.post("/start", async (c) => {
    if (c.req.header("x-jhq") !== "1") return c.json({ error: "Missing x-jhq header" }, 403);
    if (starter.status().state === "off") return c.json({ engine: starter.status() });
    const up = await call("/version", {}, 1500).then(() => true, () => false);
    if (up) { starter.running(); return c.json({ running: true, engine: starter.status() }); }
    return c.json({ running: false, engine: starter.start() });
  });

  // A character's terms of use, as the engine ships them (Markdown).
  r.get("/policy/:uuid", async (c) => {
    const uuid = c.req.param("uuid");
    if (!UUID.test(uuid)) return c.json({ error: "Bad speaker id" }, 400);
    try {
      const info = (await (await call(`/speaker_info?speaker_uuid=${uuid}`, {}, 10_000)).json()) as { policy?: string };
      return c.json({ policy: info.policy ?? "" });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 503);
    }
  });

  // One clip as WAV: the saved copy, else made by VOICEVOX now and saved. 503 when VOICEVOX isn't
  // reachable and the clip was never made (the app then falls back to the system voice).
  // kana (optional): the text's reading with its pitch accent marked, said that way instead of
  // VOICEVOX's own reading and accent (which can be wrong for a lone word: 山が as さんが).
  r.get("/speak", async (c) => {
    const text = (c.req.query("text") ?? "").trim();
    const kana = c.req.query("kana") ?? "";
    const speaker = Number(c.req.query("speaker"));
    const speed = Math.min(2, Math.max(0.5, Number(c.req.query("speed") ?? 1) || 1)).toFixed(2);
    if (!text || text.length > MAX_TEXT || !Number.isSafeInteger(speaker) || speaker < 0) return c.json({ error: "Bad text or speaker" }, 400);
    if (kana && !KANA.test(kana)) return c.json({ error: "Bad kana" }, 400);
    const file = join(dir, clipName(text, speaker, speed, kana));
    const send = (body: Uint8Array) => c.body(body as Uint8Array<ArrayBuffer>, 200, { "content-type": "audio/wav", "cache-control": "max-age=31536000, immutable" });
    if (existsSync(file)) return send(readFileSync(file));
    try {
      // The first clip after VOICEVOX starts also loads the voice model: allow it time.
      const query = (await (await call(`/audio_query?text=${encodeURIComponent(text)}&speaker=${speaker}`, { method: "POST" }, 30_000)).json()) as Record<string, unknown>;
      if (kana) {
        query.accent_phrases = await (await call(`/accent_phrases?text=${encodeURIComponent(kana)}&speaker=${speaker}&is_kana=true`, { method: "POST" }, 30_000)).json();
      }
      query.speedScale = Number(speed);
      const wav = new Uint8Array(await (await call(`/synthesis?speaker=${speaker}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(query),
      }, 30_000)).arrayBuffer());
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${file}.part`, wav);
      renameSync(`${file}.part`, file);
      return send(wav);
    } catch (e) {
      return c.json({ error: `VOICEVOX isn't reachable (${(e as Error).message})` }, 503);
    }
  });

  // Accent of a text as VOICEVOX would say it: accent phrases, each with its morae (katakana) and
  // their pitch (VOICEVOX's log-F0 scale; 0 = voiceless) and the accent position (1 = drop after the
  // first mora; the phrase's length = no drop). A computer's guess at standard Tokyo pitch. Kept on
  // disk like the clips, so it works with VOICEVOX closed once asked.
  r.get("/accent", async (c) => {
    const text = (c.req.query("text") ?? "").trim();
    const speaker = Number(c.req.query("speaker"));
    if (!text || text.length > MAX_TEXT || !Number.isSafeInteger(speaker) || speaker < 0) return c.json({ error: "Bad text or speaker" }, 400);
    const file = join(dir, clipName(text, speaker, "accent").replace(/\.wav$/, ".json"));
    if (existsSync(file)) return c.json(JSON.parse(readFileSync(file, "utf8")));
    try {
      const query = (await (await call(`/audio_query?text=${encodeURIComponent(text)}&speaker=${speaker}`, { method: "POST" }, 30_000)).json()) as
        { accent_phrases: { moras: { text: string; pitch: number }[]; accent: number; pause_mora?: unknown }[] };
      const out = { phrases: query.accent_phrases.map((p) => ({ accent: p.accent, moras: p.moras.map((m) => ({ text: m.text, pitch: m.pitch })) })) };
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, JSON.stringify(out));
      return c.json(out);
    } catch (e) {
      return c.json({ error: `VOICEVOX isn't reachable (${(e as Error).message})` }, 503);
    }
  });

  r.delete("/saved", (c) => {
    rmSync(dir, { recursive: true, force: true });
    return c.json({ ok: true });
  });
  return r;
}
