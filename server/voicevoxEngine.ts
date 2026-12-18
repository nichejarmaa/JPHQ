// Starting VOICEVOX's engine for the desktop app (Windows), so the voice works without the learner
// opening VOICEVOX. Only when the VOICEVOX voice is chosen and nothing answers on 127.0.0.1:50021;
// at most once per app run; hidden (no window, no console) and detached, so it keeps running for
// VOICEVOX's own editor too. Nothing here ever stops an engine, ours or anyone else's.
import { spawn as nodeSpawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

/** Where VOICEVOX's engine can be, best first: one installed from a .vvpp file by the editor
 *  (%APPDATA%\voicevox\vvpp-engines\VOICEVOX_Engine+<id>\run.exe, the newest), then the engine
 *  bundled with the editor. JHQ_VOICEVOX_ENGINE overrides. */
export function engineCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.JHQ_VOICEVOX_ENGINE) return [env.JHQ_VOICEVOX_ENGINE];
  const out: string[] = [];
  if (env.APPDATA) {
    const root = join(env.APPDATA, "voicevox", "vvpp-engines");
    let dirs: string[] = [];
    try { dirs = readdirSync(root).filter((d) => /^VOICEVOX_Engine/i.test(d)); } catch { /* none */ }
    const exes = dirs.map((d) => join(root, d, "run.exe")).filter((f) => existsSync(f));
    exes.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    out.push(...exes);
  }
  if (env.LOCALAPPDATA) out.push(join(env.LOCALAPPDATA, "Programs", "VOICEVOX", "vv-engine", "run.exe"));
  for (const pf of [env.ProgramFiles, env["ProgramFiles(x86)"]]) if (pf) out.push(join(pf, "VOICEVOX", "vv-engine", "run.exe"));
  return out;
}
export const findEngine = (env: NodeJS.ProcessEnv = process.env) => engineCandidates(env).find((f) => existsSync(f)) ?? null;

export type EngineStart =
  | { state: "off" }                                  // this server doesn't start engines (not the desktop app)
  | { state: "idle" }                                 // not needed yet
  | { state: "not-found"; looked: string[] }          // no run.exe anywhere we know
  | { state: "starting" | "started"; path: string; pid: number | undefined; at: number }
  | { state: "failed"; path: string; error: string };

type Spawn = (cmd: string, args: string[], o: { cwd: string; windowsHide: boolean; detached: boolean; stdio: "ignore" }) =>
  { pid?: number; unref(): void; once(ev: "error" | "exit", f: (x: unknown) => void): unknown };

export function engineStarter(o: { enabled: boolean; find?: () => string | null; candidates?: () => string[]; spawn?: Spawn; port?: number }) {
  let s: EngineStart = o.enabled ? { state: "idle" } : { state: "off" };
  return {
    status: (): EngineStart => s,
    /** Engine answering now: a "starting" one has come up. */
    running() { if (s.state === "starting") s = { ...s, state: "started" }; },
    /** Starts the engine, once per run. Later calls just report what happened. */
    start(): EngineStart {
      if (s.state !== "idle") return s;
      const path = (o.find ?? findEngine)();
      if (!path) return (s = { state: "not-found", looked: (o.candidates ?? engineCandidates)() });
      try {
        const child = (o.spawn ?? (nodeSpawn as unknown as Spawn))(path, ["--host", "127.0.0.1", "--port", String(o.port ?? 50021)],
          { cwd: dirname(path), windowsHide: true, detached: true, stdio: "ignore" });
        child.once("error", (e) => { s = { state: "failed", path, error: `couldn't run (${(e as Error).message})` }; });
        // Gone before it ever answered: say so (a later engine on the port is someone else's).
        child.once("exit", (code) => { if (s.state === "starting") s = { state: "failed", path, error: `stopped (exit code ${code})` }; });
        child.unref();
        s = { state: "starting", path, pid: child.pid, at: Date.now() };
      } catch (e) {
        s = { state: "failed", path, error: `couldn't run (${(e as Error).message})` };
      }
      return s;
    },
  };
}
