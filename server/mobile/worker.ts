// The phone app's engine: the desktop's Hono API (server/api.ts) running in a Web Worker on SQLite
// compiled to WebAssembly, with both databases in the Origin Private File System (OPFS) through
// the "SAH pool" VFS, which needs no cross-origin isolation headers. Bundled by
// scripts/build-mobile.mjs, which swaps Node-only modules for the stand-ins in this folder.
//
//   /jhq.db            learner data (main): migrated like the desktop's, snapshot before migrations
//   /ref-<built>.db    reference data, attached as "ref"; a newer one is imported next to it and
//                      swapped in when no request is running
//   /backup-<time>.db  "Back up now" and pre-migration snapshots (newest 3 kept)
import sqlite3InitModule, { type Database, type SAHPoolUtil, type Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { Hono } from "hono";
import { migrateLearner, REFERENCE_SCHEMA_VERSION, type DB } from "../core/db.ts";
import { api } from "../api.ts";
import { setDictionaryPath } from "../reader.ts";
import { startAutoSync } from "../sync/engine.ts";
import { setBackupHandler } from "./export.ts";
import { wrapDb } from "./sqlite-adapter.ts";
import type { FromEngine, ReferenceInfo, ToEngine } from "./protocol.ts";

type EngineDb = DB & { clearStatements(): void };

const LEARNER = "/jhq.db";
const REF_PREFIX = "/ref-";
const KEEP_BACKUPS = 3;
// SQLite's page cache (default 2 MB) is the only cache between queries and OPFS reads here, and
// some queries scan thousands of dictionary rows: give the reference data a bigger one.
const REF_CACHE_KB = 48 * 1024;

let sqlite3: Sqlite3Static;
let pool: SAHPoolUtil;
let raw: Database;
let db: EngineDb;
let app: Hono | null = null;
let reference: { file: string; info: ReferenceInfo } | null = null;
let pendingSwap: { file: string; info: ReferenceInfo } | null = null;
let inflight = 0;

const send = (msg: FromEngine, transfer: Transferable[] = []) => postMessage(msg, { transfer });

async function init() {
  const t0 = performance.now();
  sqlite3 = await sqlite3InitModule();
  const t1 = performance.now();
  pool = await sqlite3.installOpfsSAHPoolVfs({ name: "jhq", initialCapacity: 16 });
  const t2 = performance.now();
  await pool.reserveMinimumCapacity(16); // learner + journal, two reference files during a swap, backups, temp
  raw = new pool.OpfsSAHPoolDb(LEARNER);
  raw.exec("PRAGMA foreign_keys = ON; PRAGMA temp_store = MEMORY;");
  db = wrapDb(sqlite3, raw) as EngineDb;
  setBackupHandler(snapshot);
  // Learning data is precious: snapshot before changing its schema (as the desktop does).
  migrateLearner(db, (from) => { if (from > 0) snapshot(db); });

  // Newest reference file that opens and has the right schema; anything else is removed.
  const files = pool.getFileNames().filter((f) => f.startsWith(REF_PREFIX)).sort().reverse();
  for (const file of files) {
    const info = !reference ? check(file) : null;
    if (info && attach(file)) reference = { file, info };
    else pool.unlink(file);
  }
  setDictionaryPath(new URL("kuromoji/", self.location.href).href);
  if (reference) build();
  const ms = (a: number, b: number) => Math.round(b - a);
  console.info(`Engine ready in ${ms(t0, performance.now())} ms (wasm ${ms(t0, t1)}, storage ${ms(t1, t2)}, databases ${ms(t2, performance.now())})`);
  send({ type: "ready", reference: reference?.info ?? null });
}

let stopSync: (() => void) | null = null;

// Background sync with the learner's GitHub repo (a no-op until set up in Settings) and the API, on
// the current DB object. Sync starts first: building the API already writes (example study template).
function build() {
  stopSync?.();
  stopSync = startAutoSync(db, 5 * 60_000);
  const root = new Hono();
  root.route("/api", api(db));
  app = root;
}

// Opens a reference file on its own (as "chk") and returns its metadata if it is usable.
function check(file: string): ReferenceInfo | null {
  try {
    raw.exec({ sql: "ATTACH DATABASE ? AS chk", bind: [file] });
    try {
      const meta = Object.fromEntries((db.prepare("SELECT key, value FROM chk.ref_meta").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
      const schemaVersion = Number(meta.schema_version);
      if (schemaVersion !== REFERENCE_SCHEMA_VERSION || !meta.built_at) return null;
      if (!db.prepare("SELECT 1 FROM chk.kanji LIMIT 1").get()) return null;
      return { builtAt: meta.built_at, schemaVersion };
    } finally {
      db.clearStatements();
      raw.exec("DETACH DATABASE chk");
    }
  } catch (e) {
    console.warn(`Reference file ${file} is not usable`, e);
    return null;
  }
}

function attach(file: string) {
  try {
    raw.exec({ sql: "ATTACH DATABASE ? AS ref", bind: [file] });
    raw.exec(`PRAGMA ref.cache_size = -${REF_CACHE_KB}`);
    return true;
  } catch (e) {
    console.warn(`Could not attach ${file}`, e);
    return false;
  }
}

// Swaps in a newer reference file between requests. A fresh DB object also empties the engine's
// per-database caches (WeakMaps keyed by the DB).
function swapReference() {
  if (!pendingSwap || inflight > 0) return;
  const next = pendingSwap;
  pendingSwap = null;
  db.clearStatements();
  raw.exec("DETACH DATABASE ref");
  if (!attach(next.file)) {
    if (reference) attach(reference.file);
    pool.unlink(next.file);
    return;
  }
  if (reference) pool.unlink(reference.file);
  reference = next;
  db = wrapDb(sqlite3, raw) as EngineDb;
  build();
}

function snapshot(target: DB) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = `/backup-${stamp}.db`;
  target.prepare("VACUUM INTO ?").run(file);
  const old = pool.getFileNames().filter((f) => f.startsWith("/backup-")).sort().reverse().slice(KEEP_BACKUPS);
  for (const f of old) pool.unlink(f);
  return `${file.slice(1)} in the app's own storage (the newest ${KEEP_BACKUPS} are kept). Export everything (JSON) to keep a copy outside the app.`;
}

// ---------- Reference import (chunks streamed from the page) ----------

let importing: { file: string; builtAt: string; push(c: Uint8Array | undefined): void; abort(): void; done: Promise<number> } | null = null;

function beginImport(builtAt: string) {
  const file = `${REF_PREFIX}${builtAt.replace(/[^0-9A-Za-z]/g, "")}.db`;
  if (reference?.file === file) throw new Error("That reference data is already in use.");
  const queue: (Uint8Array | undefined)[] = [];
  let wake: (() => void) | null = null;
  let aborted = false;
  const next = async () => {
    while (!queue.length) await new Promise<void>((r) => { wake = r; });
    if (aborted) throw new Error("Import cancelled");
    return queue.shift();
  };
  const push = (c: Uint8Array | undefined) => { queue.push(c); wake?.(); wake = null; };
  importing = { file, builtAt, push, abort: () => { aborted = true; push(undefined); }, done: pool.importDb(file, next) };
}

async function endImport() {
  const job = importing!;
  importing = null;
  job.push(undefined);
  await job.done;
  const info = check(job.file);
  if (!info) {
    pool.unlink(job.file);
    throw new Error("The downloaded reference data is damaged or from an incompatible version.");
  }
  if (!reference) {
    if (!attach(job.file)) throw new Error("Could not open the reference data.");
    reference = { file: job.file, info };
    build();
    send({ type: "imported", reference: info, applied: true });
    return;
  }
  if (pendingSwap) pool.unlink(pendingSwap.file);
  pendingSwap = { file: job.file, info };
  swapReference();
  send({ type: "imported", reference: info, applied: !pendingSwap });
}

// ---------- Requests ----------

async function handle(m: Extract<ToEngine, { type: "request" }>) {
  swapReference();
  inflight++;
  try {
    if (!app) {
      const body = new TextEncoder().encode(JSON.stringify({ error: "The dictionary data is still being prepared." })).buffer;
      return send({ type: "response", id: m.id, status: 503, headers: [["content-type", "application/json"]], body }, [body]);
    }
    const res = await app.fetch(new Request(m.url, { method: m.method, headers: m.headers, body: m.body }));
    const body = res.body ? await res.arrayBuffer() : null;
    send({ type: "response", id: m.id, status: res.status, headers: [...res.headers], body }, body ? [body] : []);
  } catch (e) {
    const body = new TextEncoder().encode(JSON.stringify({ error: (e as Error).message })).buffer;
    send({ type: "response", id: m.id, status: 500, headers: [["content-type", "application/json"]], body }, [body]);
  } finally {
    inflight--;
    swapReference();
  }
}

self.onmessage = (e: MessageEvent<ToEngine>) => {
  const m = e.data;
  switch (m.type) {
    case "init":
      init().catch((err) => send({ type: "error", during: "init", message: String((err as Error)?.message ?? err) }));
      break;
    case "request":
      void handle(m);
      break;
    case "import-begin":
      try { beginImport(m.builtAt); } catch (err) { send({ type: "error", during: "import", message: (err as Error).message }); }
      break;
    case "import-chunk":
      importing?.push(m.chunk);
      break;
    case "import-end":
      endImport().catch((err) => {
        send({ type: "error", during: "import", message: (err as Error).message });
      });
      break;
    case "import-abort":
      importing?.abort();
      importing?.done.catch(() => {});
      importing = null;
      break;
  }
};
