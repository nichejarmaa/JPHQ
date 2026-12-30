// Kana listening cards on this device: which recorded word plays, and the promise that a card never
// waits for one. The words come from server/kanaListen.ts; a recording that can't start in time
// (offline, slow, gone) gives way to the synthetic voice.
import { api } from "../../lib/api.ts";
import { audioSrc, savedAudio, type AudioKey } from "../../lib/offlineAudio.ts";
import type { HeardWord, HeardWords } from "../../../server/kanaListen.ts";
import { kanaInfo } from "../../../shared/kana.ts";

export const WAIT_MS = 5000; // in all, before the synthetic voice speaks
const FIRST_MS = 3000; // of that, for the first recording tried

/** The parts of an audio element used here (tests pass their own). */
export type Player = Pick<HTMLAudioElement, "play" | "pause" | "currentTime">;
export interface Heard { at: HeardWords["at"]; word: HeardWord; el: HTMLAudioElement }

// ---- Which word ----

/** A word not heard lately, at random; when all were, the one heard longest ago. Offline: only saved recordings.
 *  tofuguFirst: Wikimedia's only when there is no other. */
export function pickHeard(words: HeardWord[], o: { recent?: string[]; online?: boolean; saved?: Set<AudioKey>; tofuguFirst?: boolean } = {}, rng: () => number = Math.random): HeardWord | null {
  const recent = o.recent ?? [];
  let can = o.online === false ? words.filter((w) => o.saved?.has(w.audio.key)) : words;
  const tofugu = can.filter((w) => w.audio.source === "tofugu");
  if (o.tofuguFirst && tofugu.length) can = tofugu;
  const fresh = can.filter((w) => !recent.includes(w.audio.key));
  if (fresh.length) return fresh[Math.floor(rng() * fresh.length)];
  return [...can].sort((a, b) => recent.lastIndexOf(a.audio.key) - recent.lastIndexOf(b.audio.key))[0] ?? null;
}

// Recordings heard lately on this device, newest last, by sound (hiragana and katakana share them).
const RECENT = "jhq.kanaHeard", KEEP = 15;
const soundOf = (kana: string) => kanaInfo(kana)?.romaji ?? kana;
function recentAll(): Record<string, string[]> {
  try { return JSON.parse(localStorage.getItem(RECENT) ?? "{}"); } catch { return {}; }
}
export function rememberHeard(kana: string, key: string) {
  const all = recentAll(), k = soundOf(kana);
  all[k] = [...(all[k] ?? []).filter((x) => x !== key), key].slice(-KEEP);
  try { localStorage.setItem(RECENT, JSON.stringify(all)); } catch { /* storage blocked */ }
}

// ---- Loading ----

// When a Wikimedia recording fails it is mostly their limit on requests, which lasts minutes.
const LIMITED_MS = 10 * 60_000;
let limitedAt = -Infinity;
/** Call for a recording that didn't play. */
export function noteFailed(h: { word: HeardWord }) {
  if (h.word.audio.source !== "tofugu") limitedAt = Date.now();
}

async function load(kana: string): Promise<Heard | null> {
  const { at, words } = await api<HeardWords>(`/kana/heard?kana=${encodeURIComponent(kana)}`);
  const online = navigator.onLine !== false;
  const word = pickHeard(words, { recent: recentAll()[soundOf(kana)], online, saved: online ? undefined : await savedAudio(), tofuguFirst: Date.now() - limitedAt < LIMITED_MS });
  if (!word) return null;
  const el = new Audio();
  el.preload = "auto";
  el.src = await audioSrc(word.audio.key, word.audio.url);
  return { at, word, el };
}

const ready = new Map<string, Promise<Heard | null>>();
/** Picks and starts loading the word for a card that comes next. */
export function prepareHeard(kana: string) {
  if (!ready.has(kana)) ready.set(kana, load(kana).catch(() => null));
}
/** The prepared word, or one picked now. */
export function takeHeard(kana: string): Promise<Heard | null> {
  const p = ready.get(kana) ?? load(kana);
  ready.delete(kana);
  return p;
}

// ---- Playing, with a time limit ----

/** blocked: the browser wants a tap before it plays sound. stopped: something else took over. */
export type Started = "playing" | "blocked" | "stopped" | "failed";

function within<T>(p: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((r) => { timer = setTimeout(() => r(late), ms); })]).finally(() => clearTimeout(timer));
}

/** Plays from the start; "failed" when no sound has begun after `ms` (it won't begin later either). */
export async function startWithin(el: Player, ms = WAIT_MS): Promise<Started> {
  el.currentTime = 0;
  const started = await within<Started>(el.play().then(() => "playing", (e: unknown) => {
    const name = (e as Error)?.name;
    return name === "NotAllowedError" ? "blocked" : name === "AbortError" ? "stopped" : "failed";
  }), ms, "failed");
  if (started === "failed") el.pause();
  return started;
}

/**
 * A card's first play: a recorded word (a second one when the first doesn't start), or null for
 * "use the synthetic voice". Settles within WAIT_MS whatever happens. begin: runs just before the
 * sound; returning false (card gone) cancels it. failed: told of each recording that didn't play.
 */
export async function firstHearing<H extends { el: Player }>(next: () => Promise<H | null>, begin: (h: H) => boolean, failed: (h: H) => void = () => {}): Promise<{ heard: H | null; started: Started }> {
  const end = Date.now() + WAIT_MS;
  for (const until of [end - WAIT_MS + FIRST_MS, end]) {
    const left = () => Math.max(0, until - Date.now());
    const heard = await within(next().catch(() => null), left(), null);
    if (!heard) break;
    if (!begin(heard)) return { heard, started: "stopped" };
    const started = await startWithin(heard.el, left());
    if (started !== "failed") return { heard, started };
    failed(heard);
  }
  return { heard: null, started: "failed" };
}
