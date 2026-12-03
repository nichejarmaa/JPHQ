// Phone app only (VITE_TARGET=mobile): starts the on-device engine, installs the reference data on
// first launch, then shows the normal app with a small bar for updates (app and reference data).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { App as CapApp } from "@capacitor/app";
import { Button } from "../components/ui.tsx";
import { startEngine, type Engine } from "./bridge.ts";
import { installReference, type InstallProgress } from "./reference.ts";
import { latestReference, native } from "./releases.ts";
import { setupNative } from "./native.ts";
import { checkForUpdates, installApp, type Offers } from "./updates.ts";
import { nativeAudioStore } from "./audioStore.ts";
import { setAudioStore } from "../lib/offlineAudio.ts";
import { nativeReminderHost } from "./reminders.ts";
import { nativeClip } from "./clip.ts";
import { setClipSource } from "../lib/clip.ts";
import { setReminderHost } from "../lib/reminders.ts";
import "./mobile.css";

export function bootMobile(root: Root, app: ReactNode) {
  const engine = startEngine();
  setupNative();
  // Saved native recordings (opt-in, Settings) need the phone's storage; a plain browser has none.
  if (native) void nativeAudioStore().then(setAudioStore).catch(() => {});
  // Study reminders are delivered by Android, so they arrive while the app is closed.
  if (native) setReminderHost(nativeReminderHost());
  // Speaking practice reads native recordings through the native layer (no CORS on tatoeba.org).
  if (native) setClipSource(nativeClip);
  void navigator.storage?.persist?.().catch(() => false);
  root.render(<Shell engine={engine}>{app}</Shell>);
}

type State =
  | { s: "starting" }
  | { s: "setup"; progress: InstallProgress | null; error: string | null }
  | { s: "ready" }
  | { s: "failed"; error: string };

function Shell({ engine, children }: { engine: Engine; children: ReactNode }) {
  const [state, setState] = useState<State>({ s: "starting" });

  const setup = useCallback(async () => {
    setState({ s: "setup", progress: null, error: null });
    try {
      const offer = await latestReference();
      if (!offer) throw new Error("No dictionary data is published for this version of the app yet.");
      await installReference(engine, offer, (progress) => setState({ s: "setup", progress, error: null }));
      setState({ s: "ready" });
    } catch (e) {
      setState({ s: "setup", progress: null, error: (e as Error).message });
    }
  }, [engine]);

  useEffect(() => {
    engine.ready.then(
      (ref) => (ref ? setState({ s: "ready" }) : void setup()),
      (e: Error) => setState({ s: "failed", error: e.message }),
    );
  }, [engine, setup]);

  if (state.s === "ready") return <>{children}<UpdateBar engine={engine} /></>;
  return (
    <div className="min-h-full flex items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-4">
        <div className="flex items-center gap-2">
          <img src="/icon.svg" alt="" className="size-8" />
          <h1 className="text-lg font-semibold">Japanese HQ</h1>
        </div>
        {state.s === "starting" && <p className="text-sm text-ink-soft">Starting…</p>}
        {state.s === "failed" && (
          <p className="text-sm text-accent">The app's engine could not start: {state.error}</p>
        )}
        {state.s === "setup" && (
          <>
            <p className="text-sm text-ink-soft">
              First start: downloading the dictionary, kanji, example sentences and grammar (once; afterwards everything works offline).
            </p>
            {state.progress ? <Bar p={state.progress} /> : !state.error && <p className="text-sm text-ink-faint">Looking for the latest data…</p>}
            {state.error && (
              <div className="space-y-2">
                <p className="text-sm text-accent">{state.error}</p>
                <p className="text-xs text-ink-faint">An internet connection is needed for this first download.</p>
                <Button variant="primary" onClick={() => void setup()}>Try again</Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const MB = (n: number) => `${(n / 1e6).toFixed(n < 10e6 ? 1 : 0)} MB`;

function Bar({ p }: { p: InstallProgress }) {
  const pct = p.total ? Math.min(100, (p.done / p.total) * 100) : 0;
  return (
    <div className="space-y-1.5" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-2 rounded-full bg-line overflow-hidden">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-ink-faint tabular-nums">
        {p.phase === "download" ? "Downloading" : "Installing"} · {MB(p.done)}{p.total ? ` of ${MB(p.total)}` : ""}
      </p>
    </div>
  );
}

const CHECK_EVERY = 24 * 60 * 60_000;
const LAST_CHECK = "jhq.updateCheckedAt";

// Checks on launch and then daily (also when the app comes back to the foreground).
function UpdateBar({ engine }: { engine: Engine }) {
  const [offers, setOffers] = useState<Offers>({ app: null, reference: null });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const launched = useRef(false);

  useEffect(() => {
    const check = async (force = false) => {
      let last = 0;
      try { last = Number(localStorage.getItem(LAST_CHECK)) || 0; } catch { /* storage blocked */ }
      if (!force && Date.now() - last < CHECK_EVERY) return;
      try { localStorage.setItem(LAST_CHECK, String(Date.now())); } catch { /* storage blocked */ }
      setOffers(await checkForUpdates(engine.reference));
    };
    if (!launched.current) { launched.current = true; void check(true); }
    const t = setInterval(() => void check(), 60 * 60_000);
    const sub = native ? CapApp.addListener("resume", () => void check()) : null;
    return () => { clearInterval(t); void sub?.then((s) => s.remove()); };
  }, [engine]);

  const updateApp = async () => {
    const o = offers.app!;
    setMsg(null);
    try {
      const r = await installApp(o, (done, total) => setBusy(`Downloading ${MB(done)}${total ? ` of ${MB(total)}` : ""}`));
      setMsg(r.needsPermission ? "Allow Japanese HQ to install apps, then tap Install again." : null);
    } catch (e) {
      setMsg(`Update failed: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };
  const updateReference = async () => {
    const o = offers.reference!;
    setMsg(null);
    try {
      const r = await installReference(engine, o, (p) => setBusy(`${p.phase === "download" ? "Downloading" : "Installing"} ${MB(p.done)}${p.total ? ` of ${MB(p.total)}` : ""}`));
      setOffers((x) => ({ ...x, reference: null }));
      setMsg(r.applied ? "Dictionary data updated." : "Dictionary data updated; it is used from the next screen you open.");
    } catch (e) {
      setMsg(`Update failed: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  if (hidden || (!offers.app && !offers.reference && !msg)) return null;
  return (
    <div className="fixed inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-50 mx-auto max-w-md rounded-lg border border-line bg-panel shadow-md p-3 text-sm space-y-2">
      {offers.app && (
        <div className="flex items-center justify-between gap-3">
          <span>Update available <span className="text-ink-faint">({offers.app.version})</span></span>
          <Button variant="primary" disabled={!!busy} onClick={() => void updateApp()}>Install</Button>
        </div>
      )}
      {offers.reference && (
        <div className="flex items-center justify-between gap-3">
          <span>New dictionary data <span className="text-ink-faint">({MB(offers.reference.gzSize)})</span></span>
          <Button disabled={!!busy} onClick={() => void updateReference()}>Download</Button>
        </div>
      )}
      {busy && <p className="text-xs text-ink-faint tabular-nums">{busy}</p>}
      {msg && <p className="text-xs text-ink-soft">{msg}</p>}
      {!busy && <button className="text-xs text-ink-faint" onClick={() => setHidden(true)}>Later</button>}
    </div>
  );
}
