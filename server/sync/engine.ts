// Sync between devices through a private GitHub repo (docs/SYNC.md). Portable: fetch, setInterval,
// crypto.randomUUID and navigator.onLine only, so the desktop and the phone's Web Worker share it.
//
// Every device appends its changes as new files under ops/<deviceId>/ and reads everyone else's.
// Files are never modified, so devices can't conflict on the repo; conflicts in the data are
// resolved when ops are applied (apply.ts).
import { tx, type DB } from "../core/db.ts";
import { refreshScheduler } from "../srs.ts";
import { applyOps, withCaptureOff } from "./apply.ts";
import { githubTransport, REPO_PATTERN } from "./github.ts";
import { opFileSchema, OPS_FORMAT, SyncError, type Op, type OpType, type Transport } from "./ops.ts";
import { prepareSchedulers, rebuildCards } from "./replay.ts";
import { enqueueSnapshot } from "./snapshot.ts";

export const DEFAULT_REPO = "nichejarmaa/jphq-sync";
const MAX_FILE_CHARS = 700_000; // keeps every file well under GitHub's 1 MB contents limit
const MAX_FILE_OPS = 5000;

// ---------- Device-local configuration (settings sync.*; never captured or sent) ----------

const KEY = {
  repo: "sync.repo", token: "sync.token", deviceId: "sync.deviceId", deviceName: "sync.deviceName",
  lastSync: "sync.lastSync", lastError: "sync.lastError",
} as const;

function getLocal<T>(db: DB, key: string): T | null {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : null;
}
function setLocal(db: DB, key: string, value: unknown) {
  if (value == null) db.prepare(`DELETE FROM settings WHERE key = ?`).run(key);
  else db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, JSON.stringify(value));
}

export function deviceId(db: DB) {
  let id = getLocal<string>(db, KEY.deviceId);
  if (!id) {
    id = crypto.randomUUID();
    setLocal(db, KEY.deviceId, id);
  }
  return id;
}

function defaultDeviceName() {
  const g = globalThis as { process?: { versions?: { node?: string } }; document?: unknown };
  return g.process?.versions?.node && !g.document ? "Desktop" : "Phone";
}

export interface SyncConfig { repo: string; deviceId: string; deviceName: string; tokenSaved: boolean }
export function syncConfig(db: DB): SyncConfig {
  return {
    repo: getLocal<string>(db, KEY.repo) ?? DEFAULT_REPO,
    deviceId: deviceId(db),
    deviceName: getLocal<string>(db, KEY.deviceName) ?? defaultDeviceName(),
    tokenSaved: !!getLocal<string>(db, KEY.token),
  };
}

// token: "" clears it. Changing the repo starts over (this device re-uploads everything to it).
export function setSyncConfig(db: DB, patch: { repo?: string; token?: string; deviceName?: string }) {
  if (patch.repo !== undefined) {
    const repo = patch.repo.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
    if (!REPO_PATTERN.test(repo)) throw new SyncError("config", `"${patch.repo}" isn't a repository name like owner/name.`);
    if (repo !== syncConfig(db).repo) {
      resetSync(db);
      setLocal(db, KEY.repo, repo);
    }
  }
  if (patch.token !== undefined) setLocal(db, KEY.token, patch.token.trim() || null);
  if (patch.deviceName !== undefined) setLocal(db, KEY.deviceName, patch.deviceName.trim().slice(0, 60) || null);
  return syncStatus(db);
}

// Forget what this device has exchanged: the next sync re-uploads its whole state as a new device
// and reads the whole repo again. Unsent changes are kept in that upload. Use after restoring a
// backup file, or to fill a new repository.
export function resetSync(db: DB) {
  tx(db, () => {
    db.exec(`DELETE FROM sync_seen; DELETE FROM sync_applied; DELETE FROM sync_lww; DELETE FROM sync_outbox; UPDATE sync_control SET enabled = 0`);
    setLocal(db, KEY.deviceId, crypto.randomUUID());
    setLocal(db, KEY.lastSync, null);
    setLocal(db, KEY.lastError, null);
  });
}

const running = new WeakMap<DB, Promise<SyncResult>>();

export function syncStatus(db: DB) {
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const enabled = n(`SELECT enabled n FROM sync_control`) === 1;
  return {
    ...syncConfig(db),
    lastSync: getLocal<number>(db, KEY.lastSync),
    lastError: getLocal<string>(db, KEY.lastError),
    pending: n(`SELECT count(*) n FROM sync_outbox`),
    started: enabled,          // false until the first sync uploads this device's data
    filesSeen: n(`SELECT count(*) n FROM sync_seen`),
    running: running.has(db),
  };
}

// ---------- Sync ----------

export interface SyncResult {
  ok: boolean;
  error: string | null;
  pushedOps: number;
  pushedFiles: number;
  pulledFiles: number;
  appliedOps: number;
  skippedOps: number;
  opErrors: string[];
  rescheduledCards: number;
  at: number;
}

/** Push this device's changes, then pull everyone else's. Never throws; failures are in `error`. */
export function syncNow(db: DB, o: { transport?: Transport; now?: () => number } = {}): Promise<SyncResult> {
  const current = running.get(db);
  if (current) return current;
  const p = run(db, o).finally(() => running.delete(db));
  running.set(db, p);
  return p;
}

async function run(db: DB, o: { transport?: Transport; now?: () => number }): Promise<SyncResult> {
  const now = o.now ?? Date.now;
  const r: SyncResult = { ok: false, error: null, pushedOps: 0, pushedFiles: 0, pulledFiles: 0, appliedOps: 0, skippedOps: 0, opErrors: [], rescheduledCards: 0, at: now() };
  try {
    const transport = o.transport ?? githubTransport(syncConfig(db).repo, getLocal<string>(db, KEY.token) ?? "");
    const first = !getLocal<number>(db, KEY.lastSync);
    if (first) {
      // Join: snapshot this device, take the repo's state (it wins over this device's unsent values),
      // then upload whatever is left.
      if (!(db.prepare(`SELECT enabled FROM sync_control`).get() as { enabled: number }).enabled) enqueueSnapshot(db, now());
      await pull(db, transport, r, true, now);
      await push(db, transport, r, now);
    } else {
      await push(db, transport, r, now);
      await pull(db, transport, r, false, now);
    }
    r.ok = true;
    setLocal(db, KEY.lastSync, now());
    setLocal(db, KEY.lastError, null);
  } catch (e) {
    r.error = e instanceof SyncError ? e.message : `Sync failed: ${(e as Error).message}`;
    setLocal(db, KEY.lastError, r.error);
  }
  return r;
}

const opFilePath = (device: string, at: number, seq: number) => `ops/${device}/${new Date(at).toISOString().replace(/[:.]/g, "-")}-${seq}.json`;

async function push(db: DB, transport: Transport, r: SyncResult, now: () => number) {
  const me = deviceId(db);
  const { deviceName } = syncConfig(db);
  const touched = new Set<string>(); // card keys whose schedule this device changed
  let after = 0;
  for (;;) {
    const rows = db.prepare(`SELECT seq, at, type, reg, data FROM sync_outbox WHERE seq > ? ORDER BY seq LIMIT ?`).all(after, MAX_FILE_OPS) as
      { seq: number; at: number; type: OpType; reg: string | null; data: string }[];
    if (!rows.length) break;
    const batch: typeof rows = [];
    let size = 0;
    for (const row of rows) {
      if (batch.length && size + row.data.length > MAX_FILE_CHARS) break;
      batch.push(row);
      size += row.data.length + 80;
    }
    const ops: Op[] = batch.map((b) => ({ id: `${me}:${b.seq}`, device: me, seq: b.seq, at: b.at, type: b.type, data: JSON.parse(b.data) }));
    const path = opFilePath(me, now(), batch[0].seq);
    await transport.create(path, JSON.stringify({ format: OPS_FORMAT, version: 1, device: me, deviceName, ops: ops.map(({ device: _d, ...op }) => op) }));
    const last = batch[batch.length - 1].seq;
    tx(db, () => {
      const lww = db.prepare(`INSERT INTO sync_lww (reg, at, device, seq) VALUES (?,?,?,?)
        ON CONFLICT(reg) DO UPDATE SET at = excluded.at, device = excluded.device, seq = excluded.seq
        WHERE excluded.at > sync_lww.at OR (excluded.at = sync_lww.at AND (excluded.device > sync_lww.device OR (excluded.device = sync_lww.device AND excluded.seq > sync_lww.seq)))`);
      for (const b of batch) if (b.reg) lww.run(b.reg, b.at, me, b.seq);
      db.prepare(`DELETE FROM sync_outbox WHERE seq <= ?`).run(last);
      db.prepare(`INSERT OR IGNORE INTO sync_seen (path, at) VALUES (?, ?)`).run(path, now());
    });
    for (const op of ops) {
      if (op.type === "review" || op.type === "card.reset" || op.type === "card.reschedule") {
        touched.add(`${op.data.kind}\u0000${op.data.ref}\u0000${op.data.dim}`);
      }
    }
    r.pushedOps += batch.length;
    r.pushedFiles++;
    after = last;
  }
  // Recompute what this device scheduled exactly as the other devices will replay it.
  if (touched.size) {
    await prepareSchedulers(db);
    const q = db.prepare(`SELECT c.id FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = ? AND i.ref = ? AND c.dimension = ?`);
    const ids = [...touched].map((k) => (q.get(...k.split("\u0000")) as { id: number } | undefined)?.id).filter((x): x is number => x != null);
    r.rescheduledCards += withCaptureOff(db, () => rebuildCards(db, ids, now()));
  }
}

async function pull(db: DB, transport: Transport, r: SyncResult, join: boolean, now: () => number) {
  const me = deviceId(db);
  const seen = db.prepare(`SELECT 1 FROM sync_seen WHERE path = ?`);
  const files = (await transport.list())
    .filter((f) => !f.path.startsWith(`ops/${me}/`) && !seen.get(f.path))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  const ops: Op[] = [];
  const done: string[] = [];
  for (let i = 0; i < files.length; i += 6) {
    const chunk = files.slice(i, i + 6);
    const texts = await Promise.all(chunk.map((f) => transport.read(f)));
    chunk.forEach((f, j) => {
      done.push(f.path);
      let file;
      try { file = opFileSchema.parse(JSON.parse(texts[j])); } catch (e) {
        r.opErrors.push(`${f.path}: not a sync file (${(e as Error).message.slice(0, 200)})`);
        return;
      }
      for (const op of file.ops) ops.push({ ...op, device: file.device });
    });
  }
  if (!done.length) return;
  await prepareSchedulers(db, ops.filter((op) => op.type === "fsrs.params" && typeof op.data.weights === "string").map((op) => op.data.weights as string));
  const res = tx(db, () => {
    const out = applyOps(db, ops, { me, join, now: now() });
    const mark = db.prepare(`INSERT OR IGNORE INTO sync_seen (path, at) VALUES (?, ?)`);
    for (const p of done) mark.run(p, now());
    return out;
  });
  r.pulledFiles += done.length;
  r.appliedOps += res.applied;
  r.skippedOps += res.skipped;
  r.opErrors.push(...res.errors);
  r.rescheduledCards += res.touchedCards;
  if (res.fsrsChanged) await refreshScheduler(db);
}

// ---------- Background sync ----------

/**
 * Syncs every `intervalMs` (and shortly after start, and when the device comes back online) while a
 * token is configured. Skips while navigator.onLine is false. Returns a function that stops it.
 */
export function startAutoSync(db: DB, intervalMs = 10 * 60_000, o: { firstDelayMs?: number; transport?: () => Transport; onResult?: (r: SyncResult) => void } = {}) {
  const g = globalThis as { navigator?: { onLine?: boolean }; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
  const tick = () => {
    if (g.navigator?.onLine === false) return;
    if (!o.transport && !getLocal<string>(db, KEY.token)) return;
    void syncNow(db, { transport: o.transport?.() }).then((r) => o.onResult?.(r)).catch(() => { /* recorded in sync.lastError */ });
  };
  const unref = (t: unknown) => (t as { unref?: () => void })?.unref?.();
  const interval = setInterval(tick, Math.max(intervalMs, 30_000));
  const first = setTimeout(tick, o.firstDelayMs ?? 5_000);
  unref(interval);
  unref(first);
  g.addEventListener?.("online", tick);
  return () => {
    clearInterval(interval);
    clearTimeout(first);
    g.removeEventListener?.("online", tick);
  };
}
