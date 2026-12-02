// The GitHub transport against a fake api.github.com (mocked fetch): never calls the real API.
import { describe, expect, it } from "vitest";
import { fixtureDb, WORDS } from "./fixture.ts";
import type { DB } from "../server/core/db.ts";
import { studyWord } from "../server/learn.ts";
import { addText } from "../server/reader.ts";
import { fromBase64, githubTransport, toBase64 } from "../server/sync/github.ts";
import { setSyncConfig, syncNow } from "../server/sync/engine.ts";
import { SyncError } from "../server/sync/ops.ts";

const REPO = "nichejarmaa/jphq-sync";
const TOKEN = "github_pat_TEST_ONLY_not_real";

interface Call { method: string; url: string; auth: string | null }

// Just enough of the REST API: repo info, recursive tree (409 while empty), blobs, contents PUT/GET.
function fakeGitHub(o: { token?: string; files?: Record<string, string> } = {}) {
  const files = new Map<string, string>(Object.entries(o.files ?? {}));   // path -> utf-8 content
  const sha = (path: string) => `sha-${[...files.keys()].indexOf(path)}`;
  const calls: Call[] = [];
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const fetch = async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const auth = new Headers(init.headers).get("authorization");
    calls.push({ method, url: input, auth });
    if (auth !== `Bearer ${o.token ?? TOKEN}`) return json(401, { message: "Bad credentials" });
    const url = new URL(input);
    const prefix = `/repos/${REPO}`;
    if (!url.pathname.startsWith(prefix)) return json(404, { message: "Not Found" });
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    if (method === "GET" && path === "") return json(200, { full_name: REPO, private: true, default_branch: "main" });
    if (method === "GET" && path === "/git/trees/main") {
      if (!files.size) return json(409, { message: "Git Repository is empty." });
      const dirs = new Set([...files.keys()].flatMap((p) => p.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"))));
      return json(200, { sha: "root", truncated: false, tree: [
        ...[...dirs].map((d) => ({ path: d, type: "tree", sha: `tree-${d}` })),
        ...[...files.keys()].map((p) => ({ path: p, type: "blob", sha: sha(p) })),
      ] });
    }
    const blob = path.match(/^\/git\/blobs\/(.+)$/);
    if (method === "GET" && blob) {
      const p = [...files.keys()].find((k) => sha(k) === blob[1]);
      return p ? json(200, { sha: blob[1], encoding: "base64", content: toBase64(files.get(p)!).replace(/(.{60})/g, "$1\n") }) : json(404, { message: "Not Found" });
    }
    const contents = path.match(/^\/contents\/(.+)$/);
    if (contents && method === "PUT") {
      if (files.has(contents[1])) return json(422, { message: "Invalid request.\n\n\"sha\" wasn't supplied." });
      const body = JSON.parse(String(init.body)) as { content: string; message: string };
      files.set(contents[1], fromBase64(body.content));
      return json(201, { content: { path: contents[1] } });
    }
    if (contents && method === "GET") return files.has(contents[1]) ? json(200, { path: contents[1] }) : json(404, { message: "Not Found" });
    return json(404, { message: "Not Found" });
  };
  return { files, calls, fetch };
}

describe("GitHub transport", () => {
  it("creates the first file in an empty repo and lists it afterwards", async () => {
    const gh = fakeGitHub();
    const t = githubTransport(REPO, TOKEN, gh.fetch);
    expect(await t.list()).toEqual([]);                         // empty repo (409) = no files
    const content = JSON.stringify({ hello: "火山 🌋" });
    await t.create("ops/dev-1/2026-12-02T10-00-00-000Z-1.json", content);
    const put = gh.calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe(`https://api.github.com/repos/${REPO}/contents/ops/dev-1/2026-12-02T10-00-00-000Z-1.json`);
    expect(gh.calls.every((c) => c.auth === `Bearer ${TOKEN}` && !c.url.includes(TOKEN))).toBe(true);
    const listed = await t.list();
    expect(listed.map((f) => f.path)).toEqual(["ops/dev-1/2026-12-02T10-00-00-000Z-1.json"]);
    expect(await t.read(listed[0])).toBe(content);              // UTF-8 survives base64 both ways
    // Creating the same path again (a retried upload that had gone through) is fine.
    await t.create("ops/dev-1/2026-12-02T10-00-00-000Z-1.json", content);
  });

  it("lists only op files from the recursive tree", async () => {
    const gh = fakeGitHub({ files: { "README.md": "hi", "ops/a/1.json": "{}", "ops/b/2.json": "{}", "ops/b/notes.txt": "x", "snapshots/s.json": "{}" } });
    const t = githubTransport(REPO, TOKEN, gh.fetch);
    expect((await t.list()).map((f) => f.path).sort()).toEqual(["ops/a/1.json", "ops/b/2.json"]);
    expect(gh.calls.map((c) => c.url)).toContain(`https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`);
  });

  it("explains a bad token, a missing repo, rate limits and being offline", async () => {
    const bad = githubTransport(REPO, "github_pat_wrong", fakeGitHub().fetch);
    await expect(bad.list()).rejects.toMatchObject({ kind: "auth", message: expect.stringMatching(/token/) });
    await expect(bad.create("ops/x/1.json", "{}")).rejects.toBeInstanceOf(SyncError);

    const missing = githubTransport("nichejarmaa/nope", TOKEN, fakeGitHub().fetch);
    await expect(missing.list()).rejects.toMatchObject({ kind: "notfound", message: expect.stringMatching(/nichejarmaa\/nope/) });

    const limited = githubTransport(REPO, TOKEN, async () => new Response("{}", {
      status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 600) },
    }));
    await expect(limited.list()).rejects.toMatchObject({ kind: "ratelimit" });

    const forbidden = githubTransport(REPO, TOKEN, async () => new Response(JSON.stringify({ message: "Resource not accessible by personal access token" }), { status: 403 }));
    await expect(forbidden.list()).rejects.toMatchObject({ kind: "permission", message: expect.stringMatching(/Contents: Read and write/) });

    const offline = githubTransport(REPO, TOKEN, async () => { throw new TypeError("fetch failed"); });
    await expect(offline.list()).rejects.toMatchObject({ kind: "offline" });

    expect(() => githubTransport("not a repo", TOKEN)).toThrow(SyncError);
    expect(() => githubTransport(REPO, "")).toThrow(/token/);
  });

  it("syncs two devices end to end through the API, starting from an empty repo", async () => {
    const gh = fakeGitHub();
    const device = (id: string) => {
      const db = fixtureDb();
      db.prepare(`INSERT INTO settings (key, value) VALUES ('sync.deviceId', ?)`).run(JSON.stringify(id));
      setSyncConfig(db, { token: TOKEN });
      return db;
    };
    const run = (db: DB) => syncNow(db, { transport: githubTransport(REPO, TOKEN, gh.fetch) });
    const A = device("desk");
    studyWord(A, Number(WORDS.kazan.id));
    addText(A, { title: "日記", body: "今日は火山を見ました。" });
    const first = await run(A);
    expect(first).toMatchObject({ ok: true, error: null, pulledFiles: 0 });
    expect(first.pushedFiles).toBe(1);
    expect([...gh.files.keys()]).toEqual([expect.stringMatching(/^ops\/desk\/\d{4}-\d\d-\d\dT[\d-]+Z-1\.json$/)]);
    expect([...gh.files.values()].join("")).not.toContain(TOKEN);

    const B = device("phone");
    const second = await run(B);
    expect(second).toMatchObject({ ok: true, pulledFiles: 1 });
    expect(B.prepare(`SELECT title, body FROM texts`).all()).toEqual([{ title: "日記", body: "今日は火山を見ました。" }]);
    expect(B.prepare(`SELECT count(*) n FROM cards`).get()).toEqual(A.prepare(`SELECT count(*) n FROM cards`).get());

    // A wrong token: a clear error, and the change stays queued.
    B.prepare(`UPDATE items SET notes = 'x' WHERE kind = 'vocab'`).run();
    const failed = await syncNow(B, { transport: githubTransport(REPO, "github_pat_expired", gh.fetch) });
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/401/);
    expect(B.prepare(`SELECT count(*) n FROM sync_outbox`).get()).toEqual({ n: 1 });
  });
});
