// GitHub REST transport: the repo is a folder of immutable op files. Uses only fetch + Web APIs, so
// it runs on the desktop (Node) and in the phone's Web Worker (api.github.com allows CORS).
//   list:   GET /repos/{o}/{r}  (default branch)  →  GET /git/trees/{branch}?recursive=1
//   read:   GET /git/blobs/{sha}   (immutable, base64)
//   create: PUT /contents/{path}   without a sha, so it can only create; the first one also creates
//           the branch in an empty repo.
import { SyncError, type RemoteFile, type Transport } from "./ops.ts";

const API = "https://api.github.com";
export const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
interface TreeEntry { path: string; type: string; sha: string }

export function githubTransport(repo: string, token: string, fetchImpl: Fetch = (i, init) => fetch(i, init)): Transport {
  if (!REPO_PATTERN.test(repo)) throw new SyncError("config", `"${repo}" isn't a repository name like owner/name.`);
  if (!token) throw new SyncError("config", "No GitHub token saved yet.");
  const base = `${API}/repos/${repo}`;

  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
    } catch {
      throw new SyncError("offline", "Couldn't reach GitHub (offline?). Your changes stay queued on this device and go out on the next sync.");
    }
    if (res.status === 401) {
      throw new SyncError("auth", "GitHub rejected the token (401): it is mistyped, expired or revoked. Create a new fine-grained token and save it here.");
    }
    if (res.status === 429 || (res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")))) {
      const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
      const retry = Number(res.headers.get("retry-after")) * 1000;
      const when = reset > 0 ? new Date(reset) : retry > 0 ? new Date(Date.now() + retry) : null;
      throw new SyncError("ratelimit", `GitHub's rate limit was reached${when ? `; try again after ${when.toLocaleTimeString()}` : "; try again later"}. Nothing was lost.`);
    }
    if (res.status === 403) {
      throw new SyncError("permission", `The token can't write to ${repo} (403). Give it access to this repository with "Contents: Read and write".`);
    }
    return res;
  }

  async function ok(res: Response, what: string) {
    if (res.ok) return res.json();
    const msg = await res.json().then((j: { message?: string }) => j.message).catch(() => null);
    throw new SyncError("http", `GitHub error while ${what}: ${res.status}${msg ? ` ${msg}` : ""}`);
  }

  async function tree(ref: string, recursive: boolean): Promise<{ tree: TreeEntry[]; truncated?: boolean } | null> {
    const res = await call("GET", `/git/trees/${encodeURIComponent(ref)}${recursive ? "?recursive=1" : ""}`);
    if (res.status === 404 || res.status === 409) return null; // no branch yet / empty repository
    return ok(res, "listing files");
  }

  const isOpFile = (e: TreeEntry) => e.type === "blob" && e.path.startsWith("ops/") && e.path.endsWith(".json");

  return {
    async list() {
      const info = await call("GET", "");
      if (info.status === 404) {
        throw new SyncError("notfound", `Repository ${repo} wasn't found, or the token can't see it. Check the name and that the token has access to it.`);
      }
      const branch = ((await ok(info, "opening the repository")) as { default_branch?: string }).default_branch ?? "main";
      const all = await tree(branch, true);
      if (!all) return [];
      if (!all.truncated) return all.tree.filter(isOpFile).map((e) => ({ path: e.path, sha: e.sha }));
      // Very large trees come back truncated: walk ops/<device>/ one level at a time instead.
      const out: RemoteFile[] = [];
      const root = await tree(branch, false);
      const ops = root?.tree.find((e) => e.path === "ops" && e.type === "tree");
      if (!ops) return out;
      for (const dev of (await tree(ops.sha, false))?.tree ?? []) {
        if (dev.type !== "tree") continue;
        for (const f of (await tree(dev.sha, false))?.tree ?? []) {
          const e = { ...f, path: `ops/${dev.path}/${f.path}` };
          if (isOpFile(e)) out.push({ path: e.path, sha: e.sha });
        }
      }
      return out;
    },

    async read(file) {
      const res = await call("GET", `/git/blobs/${file.sha}`);
      const blob = (await ok(res, `downloading ${file.path}`)) as { content: string; encoding: string };
      return blob.encoding === "base64" ? fromBase64(blob.content) : blob.content;
    },

    async create(path, content) {
      const url = `/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
      const body = { message: `sync: ${path}`, content: toBase64(content) };
      for (let attempt = 0; ; attempt++) {
        const res = await call("PUT", url, body);
        if (res.ok) return;
        // 409: the branch moved under us (another device pushed at the same moment): retry.
        if (res.status === 409 && attempt < 4) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); continue; }
        // 422 "sha wasn't supplied": the file exists, i.e. an earlier attempt already went through.
        if (res.status === 422 && (await call("GET", url)).ok) return;
        await ok(res, `uploading ${path}`);
      }
    },
  };
}

// UTF-8 safe base64 (btoa/atob only handle Latin-1).
export function toBase64(text: string) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function fromBase64(b64: string) {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
