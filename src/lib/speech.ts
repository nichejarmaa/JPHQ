// Synthetic speech. This is NOT a native recording: every control that uses it says "synthetic voice".
// Every place that speaks goes through speak() / sayLine() here. Sources, in order:
//  - Phone app: the phone's own text-to-speech engines (src/mobile/native.ts).
//  - Desktop, when chosen in Settings → Voice and running: VOICEVOX, a free neural voice engine the
//    learner installs (server/voicevox.ts proxies it and keeps each clip, so repeats play at once).
//    Its audio is credited "VOICEVOX:<character>", as its terms require.
//  - Otherwise the system's text-to-speech (Web Speech API), which is also the silent fallback
//    whenever a VOICEVOX clip can't be had.
// No external service is called.
import { useSyncExternalStore } from "react";
import type { EngineStart } from "../../server/voicevoxEngine.ts";

export const SYNTHETIC_LABEL = "Synthetic voice (your device's text-to-speech), not a native recording";
const DESKTOP = import.meta.env.VITE_TARGET !== "mobile";

// ---- Voice preferences (this device only: which voices exist differs per device) ----

export interface VoicePrefs {
  source: "voicevox" | "system";
  speaker: number | null;     // VOICEVOX style id
  speakerName: string | null; // its character, for the credit
  speed: number;              // 1 = normal; applies to both sources
  systemVoice: string | null; // system voice name; null = the first Japanese one
}
const PREFS = "jhq.voice";
const DEFAULT_PREFS: VoicePrefs = { source: "voicevox", speaker: null, speakerName: null, speed: 1, systemVoice: null };
let prefs: VoicePrefs = (() => {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS) ?? "{}") }; } catch { return DEFAULT_PREFS; }
})();
export const voicePrefs = () => prefs;
export function setVoicePrefs(patch: Partial<VoicePrefs>) {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* storage blocked */ }
  cached = undefined;
  changed();
}

// Re-render on voice changes (status, preferences, a clip that failed or played).
const listeners = new Set<() => void>();
let revision = 0;
function changed() { revision++; for (const l of listeners) l(); }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

// ---- VOICEVOX ----

export interface VoicevoxSpeaker { name: string; uuid: string; styles: { id: number; name: string }[] }
// engine: whether the desktop app started VOICEVOX's engine itself (server/voicevoxEngine.ts).
export interface VoicevoxStatus { running: boolean; version?: string; speakers: VoicevoxSpeaker[]; saved?: { clips: number; bytes: number }; engine?: EngineStart }

// Calm, clear voices first (the site's own descriptions); the very character-styled ones after.
// The first one VOICEVOX has is the default (its ノーマル style, looked up by name in /speakers).
export const RECOMMENDED: Record<string, string> = {
  "玄野武宏": "natural, everyday male voice",
  "もち子さん": "clear and gentle",
  "冥鳴ひまり": "soft and warm",
  "青山龍星": "deep, low male voice",
  "No.7": "firm and composed",
  "雀松朱司": "quiet, steady male voice",
  "四国めたん": "clear, with a firm core",
};
// For dialogues: which characters can play the man and the woman, calmest first (the narrator's
// own character is skipped).
const VV_MALE = ["青山龍星", "雀松朱司", "玄野武宏", "白上虎太郎", "剣崎雌雄", "麒ヶ島宗麟"];
const VV_FEMALE = ["冥鳴ひまり", "もち子さん", "No.7", "四国めたん", "九州そら", "春日部つむぎ"];

let vv: VoicevoxStatus | null = null; // null: not asked yet
let vvAt = 0;
let vvPending: Promise<VoicevoxStatus> | null = null;
let vvWorking: boolean | null = null; // did the last clip play?

export const voicevoxStatus = () => vv;
export function refreshVoicevox(force = false): Promise<VoicevoxStatus> {
  if (!DESKTOP) return Promise.resolve({ running: false, speakers: [] });
  if (vvPending) return vvPending;
  if (!force && vv && Date.now() - vvAt < 60_000) return Promise.resolve(vv);
  vvPending = fetch("/api/voicevox/status", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : { running: false }), () => ({ running: false }))
    .then((s: Partial<VoicevoxStatus>) => {
      vv = { running: !!s.running, version: s.version, speakers: s.speakers ?? [], saved: s.saved, engine: s.engine };
      vvAt = Date.now();
      vvPending = null;
      vvWorking = vv.running;
      if (vv.running && (prefs.speaker === null || !styleById(prefs.speaker))) {
        const d = defaultStyle(vv.speakers);
        if (d) setVoicePrefs({ speaker: d.id, speakerName: d.speaker });
      }
      changed();
      if (!vv.running && prefs.source === "voicevox") void startEngine(vv.engine);
      return vv;
    });
  return vvPending;
}

// The desktop app starts VOICEVOX's engine itself, hidden, when the VOICEVOX voice is chosen and it
// isn't running (once per app run; the server decides). The Windows voice speaks meanwhile; this
// checks every 2 s until the engine answers, for up to 2 minutes.
let watching = false;
async function startEngine(e: EngineStart | undefined) {
  if (watching || !e || (e.state !== "idle" && e.state !== "starting")) return;
  watching = true;
  try {
    if (e.state === "idle") {
      const r = await fetch("/api/voicevox/start", { method: "POST", credentials: "same-origin", headers: { "x-jhq": "1" } }).then((x) => x.json()).catch(() => null) as { engine?: EngineStart } | null;
      if (vv && r?.engine) { vv = { ...vv, engine: r.engine }; changed(); }
      if (r?.engine?.state !== "starting") return;
    }
    for (let i = 0; i < 60; i++) {
      await new Promise((ok) => setTimeout(ok, 2000));
      vvPending = null;
      const s = await refreshVoicevox(true);
      if (s.running || s.engine?.state !== "starting") return;
    }
  } finally { watching = false; }
}
if (DESKTOP && typeof window !== "undefined") void refreshVoicevox();

function styleById(id: number) {
  for (const s of vv?.speakers ?? []) for (const st of s.styles) if (st.id === id) return { id, speaker: s.name, style: st.name };
  return null;
}
// A character's plain style: ノーマル / ふつう where it has one, else its first.
export const plainStyle = (s: VoicevoxSpeaker) => s.styles.find((st) => /ノーマル|ふつう/.test(st.name)) ?? s.styles[0];
function defaultStyle(speakers: VoicevoxSpeaker[]) {
  const s = Object.keys(RECOMMENDED).map((n) => speakers.find((x) => x.name === n)).find(Boolean) ?? speakers[0];
  return s ? { id: plainStyle(s).id, speaker: s.name } : null;
}

// VOICEVOX is the source to try: chosen, a voice picked, and not known to be failing. A clip made
// before still plays with VOICEVOX closed (the server keeps it), so a closed engine is tried too.
const voicevoxOn = () => DESKTOP && prefs.source === "voicevox" && prefs.speaker !== null;
// The credit for what plays now, e.g. "VOICEVOX:玄野武宏"; null when the system voice speaks.
// dialogue: every character a dialogue uses (narrator, man, woman).
export function voicevoxCredit(dialogue = false): string | null {
  if (!voicevoxOn() || vvWorking === false || !prefs.speakerName) return null;
  const names = dialogue
    ? [...new Set((["N", "M", "F"] as const).map((w) => styleById(vvStyleFor(w))?.speaker ?? prefs.speakerName!))]
    : [prefs.speakerName];
  return names.map((n) => `VOICEVOX:${n}`).join(", ");
}
export function voiceLabel(): string {
  const credit = voicevoxCredit();
  return credit ? `Synthetic voice (${credit}), not a native recording` : SYNTHETIC_LABEL;
}
// React: the label and credit, kept current.
export function useVoice(dialogue = false) {
  useSyncExternalStore(subscribe, () => revision);
  return { label: voiceLabel(), credit: voicevoxCredit(dialogue) };
}

// A kana on its own goes to every voice as katakana: as hiragana, は and へ are taken for the
// particles and said "wa" and "e". Longer text is left alone, since there that reading is right.
export const spokenText = (text: string) =>
  (/^[ぁ-ゖ][ゃゅょ]?$/.test(text.trim()) ? [...text.trim()].map((c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).join("") : text);
// A dictionary word's reading as it is said: the particles は and へ themselves are "wa" and "e",
// unlike 歯 (は). pos: the part-of-speech tags of its first meaning.
export const saidAs = (reading: string, pos: string[] = []) =>
  (pos.includes("prt") ? { は: "わ", へ: "え" }[reading] ?? reading : reading);

const speedScale = (rate: number) => Math.round(Math.min(2, Math.max(0.5, prefs.speed * (rate / 0.9))) * 20) / 20;
// kana: the same text in VOICEVOX's kana notation with its accent marked (accentKana in
// components/Pitch.tsx), to have it said with that pitch pattern rather than VOICEVOX's guess.
export const clipUrl = (text: string, speaker: number, speed: number, kana?: string | null) =>
  `/api/voicevox/speak?${new URLSearchParams({ text, speaker: String(speaker), speed: speed.toFixed(2), ...(kana ? { kana } : {}) })}`;

let audio: HTMLAudioElement | null = null;
let settle: (() => void) | null = null; // resolves the clip playing now (as stopped)
// Plays one clip; rejects if it couldn't be had (VOICEVOX not running and never made), resolves
// when it ends or is stopped.
function playClip(text: string, speaker: number, speed: number, kana?: string | null): Promise<void> {
  stopSpeech();
  const el = new Audio(clipUrl(text, speaker, speed, kana));
  audio = el;
  return new Promise<void>((resolve, reject) => {
    const done = (ok: boolean, err?: unknown) => {
      if (audio === el) { audio = null; settle = null; }
      if (ok) resolve(); else reject(err ?? new Error("VOICEVOX clip failed"));
    };
    settle = () => { el.pause(); done(true); };
    el.onended = () => done(true);
    el.onerror = () => done(false);
    el.play().then(() => { if (vvWorking !== true) { vvWorking = true; changed(); } }, (e) => done(false, e));
  });
}
// For pitch charts: the VOICEVOX clip that speak(text) plays, as bytes; null when VOICEVOX isn't
// the voice here or the clip can't be had.
export async function voicevoxClipBytes(text: string, kana?: string | null): Promise<ArrayBuffer | null> {
  if (!voicevoxOn() || vvWorking === false) return null;
  const r = await fetch(clipUrl(spokenText(text), prefs.speaker!, speedScale(0.9), kana)).catch(() => null);
  return r?.ok ? r.arrayBuffer() : null;
}
// VOICEVOX's accent for a text (server/voicevox.ts GET /accent): a computer's guess at standard
// Tokyo pitch. null when VOICEVOX isn't the voice here or can't be reached.
export interface AccentPhrase { accent: number; moras: { text: string; pitch: number }[] }
export async function voicevoxAccent(text: string): Promise<AccentPhrase[] | null> {
  if (!voicevoxOn() || vvWorking === false) return null;
  const r = await fetch(`/api/voicevox/accent?${new URLSearchParams({ text, speaker: String(prefs.speaker) })}`).catch(() => null);
  return r?.ok ? ((await r.json()) as { phrases: AccentPhrase[] }).phrases : null;
}
// VOICEVOX can be asked (chosen, and not known to be failing).
export const voicevoxReady = () => voicevoxOn() && vvWorking !== false;

function clipFailed() {
  if (vvWorking !== false) { vvWorking = false; changed(); }
  void refreshVoicevox();
}
// Samples in Settings: this voice, at the chosen speed. VOICEVOX resolves false if it couldn't play.
export const SAMPLE_TEXT = "こんにちは。今日もいっしょに、日本語を勉強しましょう。";
export function playSample(speaker: number, text = SAMPLE_TEXT): Promise<boolean> {
  return playClip(text, speaker, speedScale(0.9)).then(() => true, () => false);
}
export function sampleSystemVoice(name: string, text = SAMPLE_TEXT) {
  const v = systemVoices().find((x) => x.name === name);
  if (!v) return;
  stopSpeech();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v;
  u.lang = v.lang;
  u.rate = 0.9 * prefs.speed;
  speechSynthesis.speak(u);
}

// ---- System text-to-speech ----

let cached: SpeechSynthesisVoice | null | undefined;

// Phone app: Android's WebView has no speechSynthesis, so src/mobile/native.ts plugs in the phone's
// own text-to-speech engines (JapaneseSpeechPlugin.java). Same labels: it is still a synthetic voice.
export interface NativeSpeech { hasJapaneseVoice(): boolean; ready(): Promise<boolean>; speak(text: string, rate: number): void }
let nativeSpeech: NativeSpeech | null = null;
export function setNativeSpeech(s: NativeSpeech) {
  nativeSpeech = s;
}

// The Japanese system voices this device has (Settings lists them).
export function systemVoices(): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === "undefined") return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("ja"));
}

function japaneseVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === "undefined") return null;
  if (cached) return cached;
  const voices = speechSynthesis.getVoices();
  if (!voices.length) return null; // not loaded yet; try again next call
  const ja = voices.filter((v) => v.lang.toLowerCase().startsWith("ja"));
  cached = ja.find((v) => v.name === prefs.systemVoice) ?? ja.find((v) => v.lang.toLowerCase() === "ja-jp") ?? ja[0] ?? null;
  return cached;
}

if (typeof speechSynthesis !== "undefined") {
  speechSynthesis.addEventListener?.("voiceschanged", () => { cached = undefined; japaneseVoice(); changed(); });
}

// The system voice that speaks (Settings marks it).
export const currentSystemVoice = () => japaneseVoice()?.name ?? null;

export function hasJapaneseVoice(): boolean {
  if (import.meta.env.VITE_TARGET === "mobile" && nativeSpeech) return nativeSpeech.hasJapaneseVoice();
  return japaneseVoice() !== null || (voicevoxOn() && vvWorking !== false);
}

// Voices load asynchronously in some browsers; resolves once the list is known (or after a timeout).
export function voicesReady(timeoutMs = 1500): Promise<boolean> {
  if (import.meta.env.VITE_TARGET === "mobile" && nativeSpeech) return nativeSpeech.ready();
  const vvKnown = DESKTOP ? Promise.race([refreshVoicevox(), new Promise((r) => setTimeout(r, timeoutMs))]) : Promise.resolve();
  if (typeof speechSynthesis === "undefined") return vvKnown.then(hasJapaneseVoice);
  if (speechSynthesis.getVoices().length) return vvKnown.then(hasJapaneseVoice);
  return Promise.all([vvKnown, new Promise<void>((resolve) => {
    speechSynthesis.addEventListener?.("voiceschanged", () => resolve(), { once: true });
    setTimeout(resolve, timeoutMs);
  })]).then(hasJapaneseVoice);
}

function speakSystem(text: string, rate: number): boolean {
  const voice = japaneseVoice();
  if (typeof speechSynthesis === "undefined" || !voice) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = rate * prefs.speed;
  speechSynthesis.speak(u);
  return true;
}

// Speaks a word or sentence. False when nothing can speak (no Japanese voice at all).
// kana: see clipUrl (VOICEVOX only; other voices say text).
export function speak(what: string, o: { rate?: number; kana?: string | null } = {}): boolean {
  const text = spokenText(what);
  const rate = o.rate ?? 0.9;
  if (import.meta.env.VITE_TARGET === "mobile" && nativeSpeech) {
    if (!nativeSpeech.hasJapaneseVoice()) return false;
    nativeSpeech.speak(text, rate);
    return true;
  }
  if (voicevoxOn()) {
    if (Date.now() - vvAt > 60_000) void refreshVoicevox(); // picks up VOICEVOX started meanwhile
    playClip(text, prefs.speaker!, speedScale(rate), o.kana).catch(() => { clipFailed(); speakSystem(text, rate); });
    return true;
  }
  return speakSystem(text, rate);
}

// Stops whatever synthetic voice is speaking (before a native recording plays, or on leaving a page).
export function stopSpeech() {
  settle?.();
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}
// Speaking, or fetching a clip to speak.
export const isSpeaking = () => audio !== null || (typeof speechSynthesis !== "undefined" && speechSynthesis.speaking);

// ---- Scripted dialogue (JLPT-style listening): lines spoken one after another, each speaker in
// a different voice where the device has more than one Japanese voice, else at a different pitch.
// Still synthetic: listening items say so.

export type Speaker = "N" | "M" | "F"; // narrator, man, woman
const PITCH: Record<Speaker, number> = { N: 1, M: 0.8, F: 1.2 };
// Voice names that are known to be male or female (Windows, macOS, Google's Android voices).
const MALE = /ichiro|keita|daichi|naoki|otoya|hattori|-jac-|-jad-/i;
const FEMALE = /haruka|ayumi|nanami|sayaka|kyoko|mizuki|o-ren|shiori|-jaa-|-jab-/i;

export interface NativeDialogue { say(text: string, o: { rate: number; pitch: number; speaker: Speaker }): Promise<void>; stop(): void }
let nativeDialogue: NativeDialogue | null = null;
export function setNativeDialogue(d: NativeDialogue) { nativeDialogue = d; }

function voiceFor(speaker: Speaker): SpeechSynthesisVoice | null {
  const ja = systemVoices();
  if (speaker === "M") return ja.find((v) => MALE.test(v.name)) ?? null;
  if (speaker === "F") return ja.find((v) => FEMALE.test(v.name)) ?? null;
  return null;
}
export const pickVoice = (names: string[], speaker: Speaker) =>
  speaker === "N" ? -1 : names.findIndex((n) => (speaker === "M" ? MALE : FEMALE).test(n));

// VOICEVOX: the narrator is your chosen voice; the man and the woman are other characters when
// VOICEVOX has them (never the narrator's own character).
function vvStyleFor(speaker: Speaker): number {
  const mine = prefs.speaker!;
  if (speaker === "N" || !vv?.running) return mine;
  const names = (speaker === "M" ? VV_MALE : VV_FEMALE).filter((n) => n !== prefs.speakerName);
  const s = names.map((n) => vv!.speakers.find((x) => x.name === n)).find(Boolean);
  return s ? plainStyle(s).id : mine;
}

let stopped = false;
export function stopDialogue() {
  stopped = true;
  if (import.meta.env.VITE_TARGET === "mobile" && nativeDialogue) nativeDialogue.stop();
  else stopSpeech();
}

function sayLineSystem(text: string, speaker: Speaker, rate: number): Promise<boolean> {
  const base = japaneseVoice();
  if (!base) return Promise.resolve(false);
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    const v = voiceFor(speaker);
    u.voice = v ?? base;
    u.lang = u.voice.lang;
    u.rate = rate * prefs.speed;
    // A distinct voice needs little pitch shift; keep the woman slightly higher anyway, because on
    // many PCs the narrator's default voice is the same female voice.
    u.pitch = v ? (speaker === "F" ? 1.12 : 1) : PITCH[speaker];
    u.onend = () => resolve(!stopped);
    u.onerror = () => resolve(false);
    speechSynthesis.speak(u);
  });
}

// Speaks one line and resolves when it has been said (false: no Japanese voice, or stopped).
export function sayLine(text: string, speaker: Speaker, rate = 0.95): Promise<boolean> {
  stopped = false;
  if (import.meta.env.VITE_TARGET === "mobile" && nativeDialogue) {
    if (!hasJapaneseVoice()) return Promise.resolve(false);
    return nativeDialogue.say(text, { rate, pitch: PITCH[speaker], speaker }).then(() => !stopped, () => false);
  }
  if (voicevoxOn()) {
    return playClip(text, vvStyleFor(speaker), speedScale(rate)).then(
      () => !stopped,
      () => { clipFailed(); return stopped ? false : sayLineSystem(text, speaker, rate); },
    );
  }
  return sayLineSystem(text, speaker, rate);
}

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
