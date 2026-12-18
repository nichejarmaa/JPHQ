// The desktop app starting VOICEVOX's engine (server/voicevoxEngine.ts and POST /api/voicevox/start).
// No real engine: a fake spawn, and for one real spawn node.exe standing in for run.exe (it rejects
// the engine's arguments and exits at once; no window either way).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { engineCandidates, engineStarter, findEngine } from "../server/voicevoxEngine.ts";
import { voicevoxRoutes } from "../server/voicevox.ts";

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "jhq-vve-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

function fakeSpawn() {
  const calls: { cmd: string; args: string[]; o: Record<string, unknown> }[] = [];
  const handlers: Record<string, (x: unknown) => void> = {};
  const spawn = (cmd: string, args: string[], o: Record<string, unknown>) => {
    calls.push({ cmd, args, o });
    return { pid: 4242, unref() {}, once(ev: string, f: (x: unknown) => void) { handlers[ev] = f; } };
  };
  return { calls, handlers, spawn };
}

describe("finding the engine", () => {
  it("prefers the newest engine installed from a .vvpp, then the bundled one", () => {
    const vvpp = join(root, "AppData", "voicevox", "vvpp-engines");
    for (const [d, t] of [["VOICEVOX_Engine+old", 1_000], ["VOICEVOX_Engine+new", 2_000]] as const) {
      mkdirSync(join(vvpp, d), { recursive: true });
      writeFileSync(join(vvpp, d, "run.exe"), "");
      utimesSync(join(vvpp, d, "run.exe"), t, t);
    }
    mkdirSync(join(vvpp, "SomethingElse"));
    const env = { APPDATA: join(root, "AppData"), LOCALAPPDATA: join(root, "Local") };
    expect(engineCandidates(env)[0]).toBe(join(vvpp, "VOICEVOX_Engine+new", "run.exe"));
    expect(engineCandidates(env)).toContain(join(root, "Local", "Programs", "VOICEVOX", "vv-engine", "run.exe"));
    expect(findEngine(env)).toBe(join(vvpp, "VOICEVOX_Engine+new", "run.exe"));
    expect(findEngine({ APPDATA: join(root, "none") })).toBeNull();
    expect(engineCandidates({ JHQ_VOICEVOX_ENGINE: "X:\\run.exe", APPDATA: join(root, "AppData") })).toEqual(["X:\\run.exe"]);
  });
});

describe("starting it", () => {
  it("does nothing unless the desktop app turned it on", () => {
    const f = fakeSpawn();
    const s = engineStarter({ enabled: false, find: () => "C:\\e\\run.exe", spawn: f.spawn });
    expect(s.start()).toEqual({ state: "off" });
    expect(f.calls).toHaveLength(0);
  });

  it("starts it hidden and detached on 127.0.0.1:50021, once per run", () => {
    const f = fakeSpawn();
    const s = engineStarter({ enabled: true, find: () => join("C:", "e", "run.exe"), spawn: f.spawn });
    expect(s.status()).toEqual({ state: "idle" });
    expect(s.start()).toMatchObject({ state: "starting", pid: 4242 });
    expect(f.calls).toEqual([{ cmd: join("C:", "e", "run.exe"), args: ["--host", "127.0.0.1", "--port", "50021"],
      o: { cwd: join("C:", "e"), windowsHide: true, detached: true, stdio: "ignore" } }]);
    s.start(); s.start();
    expect(f.calls).toHaveLength(1);
    s.running();
    expect(s.status().state).toBe("started");
    f.handlers.exit?.(0); // after it answered, a later exit isn't counted as a failed start
    expect(s.status().state).toBe("started");
  });

  it("says when there's no engine, or it stops before answering", () => {
    const none = engineStarter({ enabled: true, find: () => null, candidates: () => ["a\\run.exe"] });
    expect(none.start()).toEqual({ state: "not-found", looked: ["a\\run.exe"] });
    const f = fakeSpawn();
    const s = engineStarter({ enabled: true, find: () => "run.exe", spawn: f.spawn });
    s.start();
    f.handlers.exit?.(1);
    expect(s.status()).toMatchObject({ state: "failed", error: "stopped (exit code 1)" });
  });

  it("really spawns without a window (node.exe stands in and exits on the engine's arguments)", async () => {
    const s = engineStarter({ enabled: true, find: () => process.execPath });
    expect(s.start().state).toBe("starting");
    for (let i = 0; i < 50 && s.status().state === "starting"; i++) await new Promise((r) => setTimeout(r, 100));
    expect(s.status()).toMatchObject({ state: "failed", error: expect.stringMatching(/^stopped \(exit code \d+\)$/) });
  });
});

describe("POST /api/voicevox/start", () => {
  const down: typeof fetch = async () => { throw new Error("connection refused"); };
  const up: typeof fetch = async () => new Response(JSON.stringify("0.26.2"));
  const POST = { method: "POST", headers: { "x-jhq": "1" } };

  it("only answers the app itself (another website can't send the header without asking)", async () => {
    const f = fakeSpawn();
    const app = voicevoxRoutes(root, "http://127.0.0.1:1", down, engineStarter({ enabled: true, find: () => "run.exe", spawn: f.spawn }));
    expect((await app.request("/start", { method: "POST" })).status).toBe(403);
    expect(f.calls).toHaveLength(0);
  });

  it("starts the engine when nothing answers, and reports it in /status", async () => {
    const f = fakeSpawn();
    const starter = engineStarter({ enabled: true, find: () => "run.exe", spawn: f.spawn });
    const app = voicevoxRoutes(root, "http://127.0.0.1:1", down, starter);
    expect(await (await app.request("/start", POST)).json()).toMatchObject({ running: false, engine: { state: "starting" } });
    expect(await (await app.request("/status")).json()).toMatchObject({ running: false, engine: { state: "starting" } });
    await app.request("/start", POST);
    expect(f.calls).toHaveLength(1);
  });

  it("leaves a running engine alone", async () => {
    const f = fakeSpawn();
    const app = voicevoxRoutes(root, "http://127.0.0.1:1", up, engineStarter({ enabled: true, find: () => "run.exe", spawn: f.spawn }));
    expect(await (await app.request("/start", POST)).json()).toMatchObject({ running: true, engine: { state: "idle" } });
    expect(f.calls).toHaveLength(0);
  });

  it("is off outside the desktop app", async () => {
    const app = voicevoxRoutes(root, "http://127.0.0.1:1", down);
    expect(await (await app.request("/start", POST)).json()).toEqual({ engine: { state: "off" } });
  });
});
