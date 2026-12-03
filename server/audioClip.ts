// Desktop/server host only: the bytes of one native recording, for speaking practice to analyse
// its pitch in the page (tatoeba.org sends no CORS headers, so the page can't fetch it directly).
// The copy saved for offline study when there is one, otherwise fetched from Tatoeba and passed
// through without being stored. Mounted at /api/audio/clip by server/main.ts.
import { Hono } from "hono";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { audioUrl } from "./audio.ts";

export function audioClipRoutes(savedDir: string, download: typeof fetch = fetch) {
  const r = new Hono();
  r.get("/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: "Bad recording id" }, 400);
    const saved = join(savedDir, `${id}.mp3`);
    if (existsSync(saved)) return c.body(readFileSync(saved), 200, { "content-type": "audio/mpeg" });
    const res = await download(audioUrl(id));
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("audio/")) return c.json({ error: `Tatoeba answered ${res.status}` }, 502);
    return c.body(new Uint8Array(await res.arrayBuffer()), 200, { "content-type": type, "cache-control": "max-age=86400" });
  });
  return r;
}
