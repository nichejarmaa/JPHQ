// Native recordings kept on this device so they play without internet: Tatoeba recordings of
// sentences and Wikimedia Commons recordings of single words. Off by default (it takes space); a
// per-device choice, so it isn't synced. While on, recordings for new words are saved in the
// background whenever the device is online.
//
// Storage depends on the host: the desktop app/server keeps files in its data folder
// (/api/audio/saved, server/audioStore.ts); the phone app registers a native store
// (src/mobile/audioStore.ts). A phone build running in a plain browser has none: the option is hidden.
import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { audioUrl } from "../../server/audio.ts";

/** A Tatoeba audio id (sentence), or a word recording key ("w<Commons page id>" / "t<git blob id prefix>"). */
export type AudioKey = number | string;

export interface AudioStore {
  list(): Promise<{ ids: AudioKey[]; bytes: number }>;
  /** Downloads one recording (from `url`: tatoeba.org, upload.wikimedia.org or raw.githubusercontent.com) and keeps it; resolves to its size. */
  save(key: AudioKey, url: string): Promise<number>;
  /** A playable URL for a saved recording. */
  src(key: AudioKey): string;
  clear(): Promise<void>;
}

const serverStore: AudioStore = {
  list: () => api<{ ids: AudioKey[]; bytes: number }>("/audio/saved"),
  // The server looks the address up itself: it never downloads a URL named by a request.
  save: (key) => api<{ bytes: number }>(`/audio/saved/${key}`, { method: "POST" }).then((r) => r.bytes),
  src: (key) => `/api/audio/saved/${key}`,
  clear: () => api("/audio/saved", { method: "DELETE" }).then(() => {}),
};

let store: AudioStore | null = import.meta.env.VITE_TARGET === "mobile" ? null : serverStore;
export function setAudioStore(s: AudioStore | null) {
  store = s;
  saved = null;
}
export const audioStoreAvailable = () => store !== null;

const KEY = "jhq.offlineAudio";
export const offlineAudioEnabled = () => store !== null && localStorage.getItem(KEY) === "1";

// Keys saved on this device, loaded once and kept current as files are added.
let saved: Promise<Set<AudioKey>> | null = null;
let savedBytes = 0;
function savedIds() {
  if (!store) return Promise.resolve(new Set<AudioKey>());
  saved ??= store.list().then((r) => { savedBytes = r.bytes; return new Set(r.ids); }).catch(() => new Set<AudioKey>());
  return saved;
}

/** Keys of the recordings saved on this device. */
export const savedAudio = () => savedIds();

// The saved copy when there is one, otherwise the stream (Tatoeba or Wikimedia).
export async function audioSrc(key: AudioKey, streamUrl: string): Promise<string> {
  if (!store) return streamUrl;
  return (await savedIds()).has(key) ? store.src(key) : streamUrl;
}

// What the studied items need: sentence recordings (Tatoeba) and word recordings (Commons, Tofugu).
interface Wanted { key: AudioKey; url: string }
async function wantedAudio(): Promise<Wanted[]> {
  const r = await api<{ ids: number[]; words?: { key: string; url: string }[] }>("/audio/wanted");
  return [...r.ids.map((id) => ({ key: id, url: audioUrl(id) })), ...(r.words ?? []).map((w) => ({ key: w.key, url: w.url }))];
}

// ---- Download state, shared by the background runner and the Settings panel ----

export interface OfflineAudioState {
  running: boolean;
  wanted: number; // recordings used by what you study
  saved: number; // of those, saved on this device
  missingWords: number; // word recordings not saved yet (larger files than sentence recordings)
  bytes: number; // everything saved on this device
  failed: number;
  error: string | null;
}
let state: OfflineAudioState = { running: false, wanted: 0, saved: 0, missingWords: 0, bytes: 0, failed: 0, error: null };
const listeners = new Set<(s: OfflineAudioState) => void>();
function set(patch: Partial<OfflineAudioState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l(state);
}
function counts(wanted: Wanted[], have: Set<AudioKey>) {
  const missing = wanted.filter((w) => !have.has(w.key));
  return { wanted: wanted.length, saved: wanted.length - missing.length, missingWords: missing.filter((w) => typeof w.key === "string").length, bytes: savedBytes };
}

export function useOfflineAudio() {
  const [s, setS] = useState(state);
  useEffect(() => { listeners.add(setS); return () => { listeners.delete(setS); }; }, []);
  return s;
}

// Counts without downloading (for the panel and its size estimate).
export async function refreshOfflineAudio() {
  if (!store) return;
  try {
    const [wanted, have] = await Promise.all([wantedAudio(), savedIds()]);
    set(counts(wanted, have));
  } catch (e) {
    set({ error: (e as Error).message });
  }
}

let stopRequested = false;
export function stopOfflineAudio() { stopRequested = true; }

// Saves every wanted recording that isn't on this device yet. Safe to call repeatedly.
export async function downloadOfflineAudio() {
  const s = store;
  if (!s || state.running) return;
  stopRequested = false;
  set({ running: true, failed: 0, error: null });
  try {
    const [wanted, have] = await Promise.all([wantedAudio(), savedIds()]);
    const missing = wanted.filter((w) => !have.has(w.key));
    set(counts(wanted, have));
    let next = 0;
    let failedInARow = 0;
    // A few at a time: quick enough, and gentle on Tatoeba and Wikimedia.
    const worker = async () => {
      while (next < missing.length && !stopRequested) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) { set({ error: "Offline: the rest will download when you're back online." }); return; }
        const w = missing[next++];
        try {
          savedBytes += await s.save(w.key, w.url);
          have.add(w.key);
          failedInARow = 0;
          set({ saved: state.saved + 1, missingWords: state.missingWords - (typeof w.key === "string" ? 1 : 0), bytes: savedBytes });
        } catch (e) {
          set({ failed: state.failed + 1 });
          // Many failures in a row: the site is down or the connection dropped. Try again later.
          if (++failedInARow >= 10) { stopRequested = true; set({ error: (e as Error).message || "Downloads keep failing; will retry later." }); }
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  } catch (e) {
    set({ error: (e as Error).message });
  } finally {
    set({ running: false });
  }
}

export function setOfflineAudio(on: boolean) {
  localStorage.setItem(KEY, on ? "1" : "0");
  if (on) void downloadOfflineAudio();
  else stopOfflineAudio();
}

export async function clearOfflineAudio() {
  if (!store) return;
  stopOfflineAudio();
  await store.clear();
  saved = Promise.resolve(new Set());
  savedBytes = 0;
  set({ saved: 0, bytes: 0 });
  void refreshOfflineAudio(); // recount what's missing
}

// Background top-up while the option is on: at start, when the device comes back online, and
// every 30 minutes (new words added since). Returns a stop function.
export function startOfflineAudioSync() {
  const run = () => { if (offlineAudioEnabled() && navigator.onLine !== false) void downloadOfflineAudio(); };
  const first = setTimeout(run, 15_000);
  const every = setInterval(run, 30 * 60_000);
  window.addEventListener("online", run);
  return () => { clearTimeout(first); clearInterval(every); window.removeEventListener("online", run); };
}
