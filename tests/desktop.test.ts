// Desktop reference-data download (electron/reference.ts) against a local stand-in for GitHub.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { downloadReference, findReferenceRelease, isNewer, localReferenceInfo, type ReferenceManifest } from "../electron/reference.ts";
import { openDb, REFERENCE_SCHEMA_VERSION } from "../server/db.ts";

const dir = mkdtempSync(join(tmpdir(), "jhq-desktop-"));
let server: Server;
let base = "";
let raw: Buffer;
let manifest: ReferenceManifest;
const BUILT = "2026-11-30T12:00:00.000Z";

function makeReference(path: string, builtAt: string, schema = REFERENCE_SCHEMA_VERSION) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE ref_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
           CREATE TABLE kanji (literal TEXT PRIMARY KEY, strokes INTEGER, grade INTEGER, freq INTEGER, jlpt_old INTEGER, radical INTEGER,
                               common_words INTEGER NOT NULL DEFAULT 0, reuse INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
           INSERT INTO kanji (literal, data) VALUES ('日', '{}');`);
  db.prepare(`INSERT INTO ref_meta VALUES ('schema_version', ?), ('built_at', ?)`).run(String(schema), builtAt);
  db.close();
}

beforeAll(async () => {
  const src = join(dir, "src.db");
  makeReference(src, BUILT);
  raw = readFileSync(src);
  const gz = gzipSync(raw);
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  manifest = { schemaVersion: REFERENCE_SCHEMA_VERSION, builtAt: BUILT, full: { file: "reference.db.gz", size: raw.length, gzSize: gz.length, sha256: sha(raw) } };
  const future = { ...manifest, schemaVersion: REFERENCE_SCHEMA_VERSION + 1 };
  const damaged = { ...manifest, full: { ...manifest.full, sha256: "0".repeat(64) } };
  server = createServer((req, res) => {
    const asset = (tag: string, name: string) => ({ name, browser_download_url: `${base}/dl/${tag}/${name}` });
    const send = (body: string | Buffer, type = "application/json") => { res.writeHead(200, { "content-type": type, "content-length": Buffer.byteLength(body) }); res.end(body); };
    if (req.url?.startsWith("/releases")) {
      return send(JSON.stringify([
        { tag_name: "v0.4.0", draft: false, prerelease: false, assets: [asset("v0.4.0", "JPHQ-Setup-0.4.0.exe")] },      // data not uploaded yet
        { tag_name: "v0.3.0", draft: false, prerelease: false, assets: [asset("v0.3.0", "reference.json"), asset("v0.3.0", "reference.db.gz")] }, // newer schema
        { tag_name: "v0.2.1", draft: true, prerelease: false, assets: [asset("v0.2.1", "reference.json"), asset("v0.2.1", "reference.db.gz")] },
        { tag_name: "v0.2.0", draft: false, prerelease: false, assets: [asset("v0.2.0", "reference.json"), asset("v0.2.0", "reference.db.gz")] },
        { tag_name: "v0.1.0", draft: false, prerelease: false, assets: [asset("v0.1.0", "reference.json"), asset("v0.1.0", "reference.db.gz")] },
      ]));
    }
    if (req.url === "/dl/v0.3.0/reference.json") return send(JSON.stringify(future));
    if (req.url === "/dl/v0.2.0/reference.json") return send(JSON.stringify(manifest));
    if (req.url === "/dl/v0.1.0/reference.json") return send(JSON.stringify(damaged));
    if (req.url?.endsWith("/reference.db.gz")) return send(gz, "application/gzip");
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("desktop reference download", () => {
  it("picks the newest published release whose reference data matches this app's schema", async () => {
    const rel = await findReferenceRelease(REFERENCE_SCHEMA_VERSION, fetch, `${base}/releases`);
    expect(rel?.tag).toBe("v0.2.0");
    expect(rel?.url).toBe(`${base}/dl/v0.2.0/reference.db.gz`);
    expect(await findReferenceRelease(99, fetch, `${base}/releases`)).toBeNull();
  });

  it("downloads, gunzips and verifies to reference.db.new, which openDb swaps in", async () => {
    const appDir = join(dir, "app");
    const refPath = join(appDir, "reference.db");
    const rel = (await findReferenceRelease(REFERENCE_SCHEMA_VERSION, fetch, `${base}/releases`))!;
    const seen: number[] = [];
    await downloadReference(rel, refPath, { onProgress: (p) => seen.push(p.received) });
    expect(readFileSync(`${refPath}.new`).equals(raw)).toBe(true);
    expect(seen.at(-1)).toBe(manifest.full.gzSize);
    expect(localReferenceInfo(`${refPath}.new`)).toEqual({ schemaVersion: REFERENCE_SCHEMA_VERSION, builtAt: BUILT });

    const db = openDb(join(appDir, "jhq.db"));
    expect(existsSync(`${refPath}.new`)).toBe(false);
    expect((db.prepare(`SELECT count(*) n FROM kanji`).get() as { n: number }).n).toBe(1);
    db.close();
  });

  it("rejects a file whose checksum doesn't match and leaves nothing behind", async () => {
    const refPath = join(dir, "bad", "reference.db");
    const res = await fetch(`${base}/dl/v0.1.0/reference.json`);
    const rel = { tag: "v0.1.0", manifest: (await res.json()) as ReferenceManifest, url: `${base}/dl/v0.1.0/reference.db.gz` };
    await expect(downloadReference(rel, refPath)).rejects.toThrow(/checksum/);
    expect(existsSync(`${refPath}.new`) || existsSync(`${refPath}.new.part`)).toBe(false);
  });

  it("reads ref_meta and compares build times", () => {
    expect(localReferenceInfo(join(dir, "missing.db"))).toBeNull();
    const junk = join(dir, "junk.db");
    writeFileSync(junk, "not a database");
    expect(localReferenceInfo(junk)).toBeNull();
    expect(isNewer(BUILT, null)).toBe(true);
    expect(isNewer(BUILT, "2026-12-01T00:00:00.000Z")).toBe(false);
    expect(isNewer("2026-12-02T00:00:00.000Z", BUILT)).toBe(true);
  });
});
