// Reference database (dictionary, kanji, sentences...) for the desktop app: finds the newest
// published reference.db.gz on the public releases repo, downloads it, checks it and leaves it as
// reference.db.new, which openDb (server/db.ts) swaps in the next time it opens the database.
// Plain Node (no Electron imports) so tests can drive it against a local HTTP server.
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { DatabaseSync } from "node:sqlite";

export const RELEASES_API = "https://api.github.com/repos/nichejarmaa/JPHQ/releases?per_page=15";

/** reference.json, as uploaded by the data workflow next to reference.db.gz. */
export interface ReferenceManifest {
  schemaVersion: number;
  builtAt: string;
  full: { file: string; size: number; gzSize: number; sha256: string };
}

export interface ReferenceRelease {
  tag: string;
  manifest: ReferenceManifest;
  /** Download URL of the full (desktop) reference.db.gz. */
  url: string;
}

type Fetch = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

interface ReleaseAsset { name: string; browser_download_url: string }
interface Release { tag_name: string; draft: boolean; prerelease: boolean; assets: ReleaseAsset[] }

/** What the local reference.db says about itself (ref_meta); null if there's no usable file. */
export function localReferenceInfo(path: string): { schemaVersion: number | null; builtAt: string | null } | null {
  if (!existsSync(path)) return null;
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const rows = db.prepare(`SELECT key, value FROM ref_meta`).all() as { key: string; value: string }[];
      const meta = Object.fromEntries(rows.map((r) => [r.key, r.value]));
      return { schemaVersion: meta.schema_version ? Number(meta.schema_version) : null, builtAt: meta.built_at ?? null };
    } finally {
      db.close();
    }
  } catch {
    return null; // unreadable or not a reference database
  }
}

/** Newest release (by the API's order: newest first) carrying a full reference file for this schema version. */
export async function findReferenceRelease(schemaVersion: number, fetchFn: Fetch = fetch, api = RELEASES_API): Promise<ReferenceRelease | null> {
  const res = await fetchFn(api, { headers: { accept: "application/vnd.github+json", "user-agent": "japanese-hq-desktop" } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for the release list`);
  const releases = (await res.json()) as Release[];
  for (const r of releases) {
    if (r.draft || r.prerelease) continue;
    const manifestAsset = r.assets.find((a) => a.name === "reference.json");
    if (!manifestAsset) continue;
    const m = await fetchFn(manifestAsset.browser_download_url, { headers: { "user-agent": "japanese-hq-desktop" } });
    if (!m.ok) continue;
    const manifest = (await m.json()) as ReferenceManifest;
    if (manifest.schemaVersion !== schemaVersion || !manifest.full?.file || !manifest.full.sha256) continue;
    const gz = r.assets.find((a) => a.name === manifest.full.file);
    if (gz) return { tag: r.tag_name, manifest, url: gz.browser_download_url };
  }
  return null;
}

/** True when the published file is newer than the local one (a local file without built_at counts as old). */
export function isNewer(remoteBuiltAt: string, localBuiltAt: string | null) {
  if (!localBuiltAt) return true;
  return Date.parse(remoteBuiltAt) > Date.parse(localBuiltAt);
}

export interface Progress { received: number; total: number }

/**
 * Downloads and gunzips the release's reference.db.gz to `${refPath}.new`, checking size and
 * sha256 of the uncompressed file first. Nothing is left behind on failure.
 */
export async function downloadReference(rel: ReferenceRelease, refPath: string, o: {
  fetchFn?: Fetch; onProgress?: (p: Progress) => void; signal?: AbortSignal;
} = {}) {
  const part = `${refPath}.new.part`;
  mkdirSync(dirname(refPath), { recursive: true });
  const res = await (o.fetchFn ?? fetch)(rel.url, { headers: { "user-agent": "japanese-hq-desktop" }, signal: o.signal });
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`);
  const total = Number(res.headers.get("content-length")) || rel.manifest.full.gzSize || 0;
  let received = 0;
  let lastTick = 0;
  const count = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      received += chunk.length;
      const now = Date.now();
      if (now - lastTick > 100) { lastTick = now; o.onProgress?.({ received, total }); }
      cb(null, chunk);
    },
  });
  const hash = createHash("sha256");
  let size = 0;
  const digest = new Transform({
    transform(chunk: Buffer, _enc, cb) { hash.update(chunk); size += chunk.length; cb(null, chunk); },
  });
  try {
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), count, createGunzip(), digest, createWriteStream(part), { signal: o.signal });
    o.onProgress?.({ received, total: total || received });
    const sha = hash.digest("hex");
    if (sha !== rel.manifest.full.sha256.toLowerCase()) throw new Error("The downloaded reference data is damaged (checksum mismatch)");
    if (rel.manifest.full.size && size !== rel.manifest.full.size) throw new Error("The downloaded reference data is incomplete");
    rmSync(`${refPath}.new`, { force: true });
    renameSync(part, `${refPath}.new`);
  } catch (e) {
    rmSync(part, { force: true });
    throw e;
  }
}
