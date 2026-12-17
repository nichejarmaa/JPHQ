// Phone app only: Android integration — back button, status bar colours, the device's text-to-speech,
// and saving files the app offers as links to /api/... (exports), which have no server to download from.
import { App } from "@capacitor/app";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { pickVoice, setNativeDialogue, setNativeSpeech } from "../lib/speech.ts";
import { setNativeHearer } from "../lib/hear.ts";
import { releaseMic, setRecogniserStop } from "../lib/mic.ts";
import { native } from "./releases.ts";

export function setupNative() {
  interceptApiLinks();
  if (!native) return;

  // Text shared from other apps or picked from the text-selection menu goes to the lookup inbox,
  // which saves it (same path as the PWA share target: /inbox?text=..).
  const openShared = (s: Shared) => {
    if (!s.text) return;
    const q = new URLSearchParams({ text: s.text, ...(s.title ? { title: s.title } : {}) });
    history.pushState(null, "", `/inbox?${q}`);
    dispatchEvent(new PopStateEvent("popstate")); // the router follows popstate
  };
  void ShareIntent.addListener("shared", openShared);
  void ShareIntent.take().then(openShared).catch(() => {});

  // Back: go back in the app's history; at the start page, leave the app running in the background.
  void App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack && location.pathname !== "/") history.back();
    else void App.minimizeApp();
  });

  // Status bar follows the light/dark theme (ThemeToggle flips the "dark" class on <html>).
  const syncBars = () => {
    const dark = document.documentElement.classList.contains("dark");
    const bg = getComputedStyle(document.body).backgroundColor || (dark ? "#151413" : "#f6f3ec");
    void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
    void StatusBar.setBackgroundColor({ color: toHex(bg) }).catch(() => {}); // ignored when edge-to-edge (Android 15+)
  };
  syncBars();
  new MutationObserver(syncBars).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  // Device text-to-speech (Android WebView has no speechSynthesis): JapaneseSpeechPlugin.java picks
  // whichever of the phone's engines has a Japanese voice. Checked again on returning to the app,
  // in case a voice was installed meanwhile.
  const none: SpeechStatus = { japanese: false, engine: "", voices: [] };
  let speech: SpeechStatus | null = null;
  let probe = JapaneseSpeech.status().catch(() => none).then((s) => (speech = s));
  void App.addListener("resume", () => {
    if (speech?.japanese) return;
    probe = JapaneseSpeech.recheck().catch(() => none).then((s) => (speech = s));
  });
  // Dialogue for listening practice: a male/female voice when the engine has them, else pitch.
  setNativeDialogue({
    say: async (text, o) => {
      const names = (await probe).voices;
      const i = pickVoice(names, o.speaker);
      await JapaneseSpeech.speak({ text, rate: o.rate, pitch: i >= 0 ? 1 : o.pitch, ...(i >= 0 ? { voice: names[i] } : {}) });
    },
    stop: () => void JapaneseSpeech.stop().catch(() => {}),
  });
  // Speech input: Android's own speech recogniser (SpeechInputPlugin.java). It and a recording
  // (shadowing, the pitch drill, conversation cards) can't both have the microphone: starting one
  // stops the other.
  let listening = false, forRecording = false;
  setRecogniserStop(() => { if (listening) { forRecording = true; void SpeechInput.cancel(); } });
  setNativeHearer({
    engine: "android",
    label: "Heard by your phone's speech recognition",
    status: () => SpeechInput.available().then((r) => (r.available ? "ready" : "unavailable"), () => "unavailable"),
    listen: (o) => {
      releaseMic();
      listening = true; forRecording = false;
      const sub = SpeechInput.addListener("partial", (e) => o.onPartial?.(e.text));
      const done = SpeechInput.listen({ lang: "ja-JP" })
        .then((r) => ({ texts: r.texts }), (e) => {
          throw forRecording ? new Error("Stopped listening: a recording started, and they can't share the microphone.") : e;
        })
        .finally(() => { listening = false; void sub.then((h) => h.remove()); });
      return { done, stop: () => void SpeechInput.stop(), cancel: () => void SpeechInput.cancel() };
    },
  });
  setNativeSpeech({
    hasJapaneseVoice: () => speech?.japanese === true,
    ready: () => probe.then((s) => s.japanese),
    speak: (text, rate) => void JapaneseSpeech.speak({ text, rate }).catch(() => {}),
  });
}

function toHex(color: string) {
  const m = color.match(/\d+(\.\d+)?/g);
  if (!m || m.length < 3) return color;
  return `#${m.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, "0")).join("")}`;
}

// <a href="/api/export"> and similar: fetch through the engine, then share/save the file.
function interceptApiLinks() {
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || e.defaultPrevented || e.button !== 0) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return;
    e.preventDefault();
    void saveFromApi(url.pathname + url.search).catch((err) => alert(`Could not save the file: ${(err as Error).message}`));
  }, true);
}

async function saveFromApi(path: string) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? path.split("/").pop() ?? "export";
  const text = await res.text();
  if (!native) {
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: res.headers.get("content-type") ?? "application/octet-stream" })), download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    return;
  }
  // Written to the app's cache, then handed to Android's share sheet (save to Files, Drive, email...).
  const { uri } = await Filesystem.writeFile({ directory: Directory.Cache, path: `exports/${name}`, data: text, encoding: Encoding.UTF8, recursive: true });
  await Share.share({ title: name, files: [uri], dialogTitle: "Save or send the export" });
}

// JapaneseSpeechPlugin.java in the Android project.
interface SpeechStatus { japanese: boolean; engine: string; voices: string[] }
const JapaneseSpeech = registerPlugin<{
  status(): Promise<SpeechStatus>;
  recheck(): Promise<SpeechStatus>;
  speak(o: { text: string; rate: number; pitch?: number; voice?: string }): Promise<void>;
  stop(): Promise<void>;
}>("JapaneseSpeech");

// SpeechInputPlugin.java in the Android project.
const SpeechInput = registerPlugin<{
  available(): Promise<{ available: boolean; onDevice: boolean }>;
  listen(o: { lang: string }): Promise<{ texts: string[]; onDevice: boolean }>;
  stop(): Promise<void>;
  cancel(): Promise<void>;
  addListener(event: "partial", fn: (e: { text: string }) => void): Promise<PluginListenerHandle>;
}>("SpeechInput");

// ShareIntentPlugin.java in the Android project.
interface Shared { text?: string; title?: string; via?: "share" | "selection" }
const ShareIntent = registerPlugin<{
  take(): Promise<Shared>;
  addListener(event: "shared", fn: (s: Shared) => void): Promise<PluginListenerHandle>;
}>("ShareIntent");
