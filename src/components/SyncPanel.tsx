import { useState } from "react";
import { api, useApi } from "../lib/api.ts";
import { Button, ErrorNote, Loading, Section } from "./ui.tsx";

interface SyncStatus {
  repo: string; deviceId: string; deviceName: string; tokenSaved: boolean;
  lastSync: number | null; lastError: string | null; pending: number; started: boolean; filesSeen: number; running: boolean;
}
interface SyncResult {
  ok: boolean; error: string | null; pushedOps: number; pulledFiles: number; appliedOps: number; opErrors: string[]; status: SyncStatus;
}

const input = "w-full h-8 rounded-md border border-line bg-panel px-2 text-sm";

// Settings → sync between this device and your others through a private GitHub repository.
export function SyncPanel() {
  const { data, error, setData } = useApi<SyncStatus>("/sync/status");
  const [repo, setRepo] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const save = async (patch: { repo?: string; token?: string; deviceName?: string }) => {
    try {
      setData(await api<SyncStatus>("/sync/config", { method: "PUT", body: patch }));
      setMsg(patch.token !== undefined ? (patch.token ? "Token saved." : "Token removed.") : "Saved.");
      if (patch.token !== undefined) setToken("");
    } catch (e) { setMsg((e as Error).message); }
  };

  const syncNow = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<SyncResult>("/sync/now", { method: "POST" });
      setData(r.status);
      setMsg(r.ok
        ? `Synced: sent ${r.pushedOps} change${r.pushedOps === 1 ? "" : "s"}, received ${r.appliedOps} from ${r.pulledFiles} file${r.pulledFiles === 1 ? "" : "s"}.${r.opErrors.length ? ` ${r.opErrors.length} change(s) couldn't be applied.` : ""}`
        : null);
    } catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Section title="Sync between devices" className="lg:col-span-2"
      right={data && <span className="text-xs text-ink-faint">{data.tokenSaved ? (data.lastSync ? `Last sync ${new Date(data.lastSync).toLocaleString()}` : "Not synced yet") : "Off"}</span>}>
      <ErrorNote error={error} />
      {!data ? <Loading /> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3 text-sm">
            <p className="text-ink-soft">
              Your desktop and phone each keep their own copy of your progress. When you sync, this device uploads its new
              reviews, words and settings to a <b>private GitHub repository</b> and downloads what your other devices uploaded,
              so they never need to be on at the same time. Nothing else is shared; the token stays on this device.
            </p>
            <label className="block">
              <span className="text-xs text-ink-faint">Repository (owner/name)</span>
              <input className={input} value={repo ?? data.repo} onChange={(e) => setRepo(e.target.value)}
                onBlur={() => { if (repo !== null && repo !== data.repo) { if (confirm("Use another repository? This device will upload everything to it on the next sync.")) void save({ repo }); else setRepo(null); } }} />
            </label>
            <label className="block">
              <span className="text-xs text-ink-faint">GitHub token {data.tokenSaved && <span className="text-ink-soft">(saved; type a new one to replace it)</span>}</span>
              <div className="flex gap-2">
                <input className={input} type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)}
                  placeholder={data.tokenSaved ? "•••••••• saved" : "github_pat_…"} />
                <Button disabled={!token.trim()} onClick={() => void save({ token })}>Save</Button>
                {data.tokenSaved && <Button variant="ghost" onClick={() => { if (confirm("Remove the token? Sync stops until you add one again.")) void save({ token: "" }); }}>Remove</Button>}
              </div>
            </label>
            <label className="block">
              <span className="text-xs text-ink-faint">This device's name</span>
              <input className={input} value={name ?? data.deviceName} maxLength={60} onChange={(e) => setName(e.target.value)}
                onBlur={() => { if (name !== null && name !== data.deviceName) void save({ deviceName: name }); }} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" disabled={!data.tokenSaved || busy || data.running} onClick={() => void syncNow()}>{busy || data.running ? "Syncing…" : "Sync now"}</Button>
              <span className="text-xs text-ink-faint">
                {data.started ? `${data.pending} change${data.pending === 1 ? "" : "s"} waiting to upload` : "The first sync uploads everything on this device"}
              </span>
            </div>
            {data.lastError && <p className="text-xs text-accent">Last sync failed: {data.lastError}</p>}
            {msg && <p className="text-xs text-ink-soft">{msg}</p>}
            {data.started && (
              <Button variant="ghost" className="h-7 text-xs" onClick={async () => {
                if (!confirm("Start over on this device? It gets a new device id, uploads everything it has on the next sync and reads the repository again. Use this after restoring a backup or recreating the repository.")) return;
                try { setData(await api<SyncStatus>("/sync/reset", { method: "POST" })); setMsg("Reset. The next sync uploads everything."); }
                catch (e) { setMsg((e as Error).message); }
              }}>Start over on this device…</Button>
            )}
          </div>

          <div className="text-sm space-y-2">
            <p className="font-medium">Create the token (once per device)</p>
            <ol className="list-decimal pl-5 space-y-1 text-ink-soft">
              <li>On github.com, open your picture → <b>Settings</b> → <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b>.</li>
              <li>Name it (e.g. "Japanese HQ desktop") and set an <b>expiration</b> you're happy with. When it expires, sync shows an error until you paste a new one here.</li>
              <li>Repository access: <b>Only select repositories</b> → <b>{data.repo.split("/")[1] ?? "jphq-sync"}</b>.</li>
              <li>Permissions: <b>Add permissions</b> → <b>Contents</b>, then change its access from <b>Read-only</b> to <b>Read and write</b> (Metadata: read-only comes with it). Nothing else. The Contents permission only shows once the repository is picked in the step above.</li>
              <li><b>Generate token</b>, copy it (it starts with <code className="text-xs">github_pat_</code>) and paste it above. GitHub shows it only once.</li>
            </ol>
            <p className="text-xs text-ink-faint">
              The repository must stay <b>private</b>: it holds your study history. This device syncs by itself every few minutes while
              the app is open and online; use Sync now before switching devices. Device id {data.deviceId.slice(0, 8)}.
            </p>
          </div>
        </div>
      )}
    </Section>
  );
}
