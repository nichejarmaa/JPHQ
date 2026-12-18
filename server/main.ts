// Starts the Japanese HQ server: JSON API under /api, the built web app everywhere else.
// `npm start` runs this file; the desktop app (electron/) imports startServer and runs it in-process.
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import type { AddressInfo } from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openDb, DB_PATH, DATA_DIR, type DB } from "./db.ts";
import { api } from "./api.ts";
import { ankiConnectRoutes } from "./routes/ankiconnect.ts";
import { setDictionaryPath } from "./reader.ts";
import { startAutoSync } from "./sync/engine.ts";
import { audioStoreRoutes } from "./audioStore.ts";
import { audioClipRoutes } from "./audioClip.ts";
import { wordAudioUrl } from "./audio.ts";
import { voicevoxRoutes } from "./voicevox.ts";
import { engineStarter } from "./voicevoxEngine.ts";

export interface ServerOptions {
  /** Folder holding jhq.db (and reference.db next to it). Default: JHQ_DATA_DIR / JHQ_DB, else data/.
   *  Backups, media and the vault follow JHQ_DATA_DIR, so a host should set that env var to the same folder. */
  dataDir?: string;
  /** 0 picks a free port. */
  port?: number;
  host?: string;
  token?: string;
  /** Built web app (vite build output). Missing folder = API only. */
  distDir?: string;
  /** kuromoji's dict folder, when it isn't next to the kuromoji package (packaged desktop app). */
  dictDir?: string;
  /** Start VOICEVOX's engine (hidden) when the voice needs it and it isn't running: the desktop app on Windows. */
  voicevoxAutostart?: boolean;
}

export interface RunningServer {
  db: DB;
  host: string;
  port: number;
  url: string;
  close(): Promise<void>;
}

const LOOPBACK = ["127.0.0.1", "localhost", "::1"];

export function startServer(o: ServerOptions = {}): Promise<RunningServer> {
  const host = o.host ?? "127.0.0.1";
  const token = o.token;
  if (!LOOPBACK.includes(host) && !token) {
    throw new Error(`Refusing to listen on ${host} without JHQ_TOKEN. Set a long random JHQ_TOKEN to expose the server beyond this machine.`);
  }
  if (o.dictDir) setDictionaryPath(o.dictDir);

  const db = openDb(o.dataDir ? join(o.dataDir, "jhq.db") : DB_PATH);
  if (!(db.prepare(`SELECT count(*) n FROM kanji`).get() as { n: number }).n) {
    console.warn("Reference data is empty. Run `npm run setup` to download and import JMdict/KANJIDIC2.");
  }

  const app = new Hono();
  // Native recordings saved for offline use live in <data folder>/audio (opt-in, Settings).
  const audioDir = join(o.dataDir ?? DATA_DIR, "audio");
  app.route("/api", api(db, token, (a) => {
    a.route("/audio/saved", audioStoreRoutes(audioDir, fetch, (key) => wordAudioUrl(db, key)));
    a.route("/audio/clip", audioClipRoutes(audioDir));
    // VOICEVOX voice when the learner runs it; its clips are kept in <data folder>/voicevox.
    a.route("/voicevox", voicevoxRoutes(join(o.dataDir ?? DATA_DIR, "voicevox"), undefined, undefined,
      engineStarter({ enabled: !!o.voicevoxAutostart })));
  }));
  // Yomitan/Kotobapop talk to this like AnkiConnect; it checks its own key (= JHQ_TOKEN) instead of the cookie.
  app.route("/ankiconnect", ankiConnectRoutes(db, token));

  const dist = o.distDir ?? join(import.meta.dirname, "..", "dist");
  const hasDist = existsSync(dist);
  if (hasDist) {
    app.use("/*", serveStatic({ root: dist }));
    // A missing built file is a 404, not the app page: an old page asking for files an update
    // removed gets a clear failure (and reloads, src/main.tsx) instead of HTML as JavaScript.
    app.get("/assets/*", (c) => c.text("Not found", 404));
    // Client-side routes. Read per request so a rebuild never serves stale asset names.
    app.get("*", (c) => c.html(readFileSync(join(dist, "index.html"), "utf8")));
  }

  // Sync with the other devices every 5 minutes while running (does nothing until a token is set).
  const stopSync = startAutoSync(db, 5 * 60_000);

  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, hostname: host, port: o.port ?? 8787 }, (info) => {
      const port = (server.address() as AddressInfo | null)?.port ?? info.port;
      const url = `http://${host === "0.0.0.0" ? "localhost" : host.includes(":") ? `[${host}]` : host}:${port}`;
      console.log(`Japanese HQ on ${url}${hasDist ? "" : " (API only; run npm run build for the app)"}`);
      resolve({
        db, host, port, url,
        close: () => new Promise<void>((done) => {
          stopSync();
          server.close(() => { db.close(); done(); });
          (server as { closeAllConnections?: () => void }).closeAllConnections?.(); // keep-alive sockets would hold close() open
        }),
      });
    });
    server.once("error", (e) => { stopSync(); db.close(); reject(e); });
  });
}

if (import.meta.main) {
  try {
    const { db } = await startServer({
      host: process.env.JHQ_HOST,
      port: Number(process.env.JHQ_PORT ?? 8787),
      token: process.env.JHQ_TOKEN,
    });
    for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { db.close(); process.exit(0); });
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
