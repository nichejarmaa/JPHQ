// Desktop/server host only: native recordings saved for offline use, one file per recording in
// <data folder>/audio. Mounted at /api/audio/saved by server/main.ts. Recordings are fetched only
// when you turn on "Keep recordings offline" (personal study):
//  - Tatoeba sentence recordings: key = audio id, <id>.mp3, from tatoeba.org
//  - word recordings: key = "w<Commons page id>" or "t<git blob id prefix>" (Tofugu / WaniKani),
//    <key>.<wav|oga|mp3|...>, from upload.wikimedia.org or raw.githubusercontent.com (the address
//    comes from the reference data, never from the request)
import { Hono } from "hono";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { audioUrl, WORD_KEY, wordAudioHostOk } from "./audio.ts";

const FILE = /^(\d+)\.mp3$/;
const WORD_FILE = /^([wt][0-9a-f]+)\.([a-z0-9]+)$/;
const TYPES: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", flac: "audio/flac", webm: "audio/webm" };
const extOf = (url: string) => /\.([a-z0-9]+)$/i.exec(new URL(url).pathname)?.[1].toLowerCase() ?? "";

export function audioStoreRoutes(dir: string, download: typeof fetch = fetch, wordUrl: (key: string) => string | null = () => null) {
  const r = new Hono();
  const path = (id: number) => join(dir, `${id}.mp3`);
  const savedWord = (key: string) => (existsSync(dir) ? readdirSync(dir).find((f) => WORD_FILE.exec(f)?.[1] === key) ?? null : null);
  // "123" → Tatoeba recording 123; "w456" / "t0123456789ab" → a word recording.
  const keyOf = (raw: string | undefined): { id: number } | { word: string } | null => {
    if (raw && WORD_KEY.test(raw)) return { word: raw };
    const id = /^\d+$/.test(raw ?? "") ? Number(raw) : 0;
    return Number.isSafeInteger(id) && id > 0 ? { id } : null;
  };

  // What's saved: keys (Tatoeba ids as numbers, word recordings as strings) and total size.
  r.get("/", (c) => {
    if (!existsSync(dir)) return c.json({ ids: [], bytes: 0 });
    let bytes = 0;
    const ids: (number | string)[] = [];
    for (const f of readdirSync(dir)) {
      const m = FILE.exec(f);
      const w = WORD_FILE.exec(f);
      if (m) ids.push(Number(m[1]));
      else if (w && WORD_KEY.test(w[1])) ids.push(w[1]);
      else continue;
      bytes += statSync(join(dir, f)).size;
    }
    return c.json({ ids, bytes });
  });

  // Download one recording and keep it.
  r.post("/:id", async (c) => {
    const key = keyOf(c.req.param("id"));
    if (!key) return c.json({ error: "Bad recording id" }, 400);
    let target: string, url: string;
    if ("word" in key) {
      const have = savedWord(key.word);
      if (have) return c.json({ id: key.word, bytes: statSync(join(dir, have)).size });
      const u = wordUrl(key.word);
      if (!u || !wordAudioHostOk(u)) return c.json({ error: "Unknown word recording" }, 404);
      url = u;
      target = join(dir, `${key.word}.${extOf(u) || "bin"}`);
    } else {
      if (existsSync(path(key.id))) return c.json({ id: key.id, bytes: statSync(path(key.id)).size });
      url = audioUrl(key.id);
      target = path(key.id);
    }
    const res = await download(url);
    const type = res.headers.get("content-type") ?? "";
    // Commons serves some audio as application/ogg.
    if (!res.ok || !(type.startsWith("audio/") || type === "application/ogg")) return c.json({ error: `${new URL(url).host} answered ${res.status}` }, 502);
    const body = new Uint8Array(await res.arrayBuffer());
    mkdirSync(dir, { recursive: true });
    const tmp = `${target}.part`;
    writeFileSync(tmp, body);
    renameSync(tmp, target);
    return c.json({ id: "word" in key ? key.word : key.id, bytes: body.byteLength });
  });

  r.get("/:id", (c) => {
    const key = keyOf(c.req.param("id"));
    if (!key) return c.json({ error: "Not saved" }, 404);
    const file = "word" in key ? savedWord(key.word) : existsSync(path(key.id)) ? `${key.id}.mp3` : null;
    if (!file) return c.json({ error: "Not saved" }, 404);
    const type = TYPES[file.slice(file.lastIndexOf(".") + 1)] ?? "application/octet-stream";
    return c.body(readFileSync(join(dir, file)), 200, { "content-type": type, "cache-control": "max-age=31536000, immutable" });
  });

  r.delete("/", (c) => {
    rmSync(dir, { recursive: true, force: true });
    return c.json({ ok: true });
  });
  return r;
}
