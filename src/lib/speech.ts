// Synthetic speech from the device's own text-to-speech (Web Speech API). This is NOT a native
// recording: every control that uses it says "synthetic voice". No external service is called.

export const SYNTHETIC_LABEL = "Synthetic voice (your device's text-to-speech), not a native recording";

let cached: SpeechSynthesisVoice | null | undefined;

// Phone app: Android's WebView has no speechSynthesis, so src/mobile/native.ts plugs in the phone's
// own text-to-speech engines (JapaneseSpeechPlugin.java). Same labels: it is still a synthetic voice.
export interface NativeSpeech { hasJapaneseVoice(): boolean; ready(): Promise<boolean>; speak(text: string, rate: number): void }
let nativeSpeech: NativeSpeech | null = null;
export function setNativeSpeech(s: NativeSpeech) {
  nativeSpeech = s;
}

function japaneseVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === "undefined") return null;
  if (cached) return cached;
  const voices = speechSynthesis.getVoices();
  if (!voices.length) return null; // not loaded yet; try again next call
  cached = voices.find((v) => v.lang.toLowerCase() === "ja-jp") ?? voices.find((v) => v.lang.toLowerCase().startsWith("ja")) ?? null;
  return cached;
}

if (typeof speechSynthesis !== "undefined") {
  speechSynthesis.addEventListener?.("voiceschanged", () => { cached = undefined; japaneseVoice(); });
}

export function hasJapaneseVoice(): boolean {
  if (import.meta.env.VITE_TARGET === "mobile" && nativeSpeech) return nativeSpeech.hasJapaneseVoice();
  return japaneseVoice() !== null;
}

// Voices load asynchronously in some browsers; resolves once the list is known (or after a timeout).
export function voicesReady(timeoutMs = 1500): Promise<boolean> {
  if (import.meta.env.VITE_TARGET === "mobile" && nativeSpeech) return nativeSpeech.ready();
  if (typeof speechSynthesis === "undefined") return Promise.resolve(false);
  if (speechSynthesis.getVoices().length) return Promise.resolve(hasJapaneseVoice());
  return new Promise((resolve) => {
    const done = () => resolve(hasJapaneseVoice());
    speechSynthesis.addEventListener?.("voiceschanged", done, { once: true });
    setTimeout(done, timeoutMs);
  });
}

export function speak(text: string, o: { rate?: number } = {}): boolean {
  if (import.meta.env.VITE_TARGET === "mobile" && nativeSpeech) {
    if (!nativeSpeech.hasJapaneseVoice()) return false;
    nativeSpeech.speak(text, o.rate ?? 0.9);
    return true;
  }
  const voice = japaneseVoice();
  if (typeof speechSynthesis === "undefined" || !voice) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = o.rate ?? 0.9;
  speechSynthesis.speak(u);
  return true;
}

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
  if (typeof speechSynthesis === "undefined") return null;
  const ja = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("ja"));
  if (speaker === "M") return ja.find((v) => MALE.test(v.name)) ?? null;
  if (speaker === "F") return ja.find((v) => FEMALE.test(v.name)) ?? null;
  return null;
}
export const pickVoice = (names: string[], speaker: Speaker) =>
  speaker === "N" ? -1 : names.findIndex((n) => (speaker === "M" ? MALE : FEMALE).test(n));

let stopped = false;
export function stopDialogue() {
  stopped = true;
  if (import.meta.env.VITE_TARGET === "mobile" && nativeDialogue) nativeDialogue.stop();
  else if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}

// Speaks one line and resolves when it has been said (false: no Japanese voice, or stopped).
export function sayLine(text: string, speaker: Speaker, rate = 0.95): Promise<boolean> {
  stopped = false;
  if (import.meta.env.VITE_TARGET === "mobile" && nativeDialogue) {
    if (!hasJapaneseVoice()) return Promise.resolve(false);
    return nativeDialogue.say(text, { rate, pitch: PITCH[speaker], speaker }).then(() => !stopped, () => false);
  }
  const base = japaneseVoice();
  if (!base) return Promise.resolve(false);
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    const v = voiceFor(speaker);
    u.voice = v ?? base;
    u.lang = u.voice.lang;
    u.rate = rate;
    // A distinct voice needs little pitch shift; keep the woman slightly higher anyway, because on
    // many PCs the narrator's default voice is the same female voice.
    u.pitch = v ? (speaker === "F" ? 1.12 : 1) : PITCH[speaker];
    u.onend = () => resolve(!stopped);
    u.onerror = () => resolve(false);
    speechSynthesis.speak(u);
  });
}

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
