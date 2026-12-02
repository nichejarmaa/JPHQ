// Synthetic speech from the device's own text-to-speech (Web Speech API). This is NOT a native
// recording: every control that uses it says "synthetic voice". No external service is called.

export const SYNTHETIC_LABEL = "Synthetic voice (your device's text-to-speech), not a native recording";

let cached: SpeechSynthesisVoice | null | undefined;

// Phone app: Android's WebView has no speechSynthesis, so src/mobile/tts.ts plugs in the device's
// own text-to-speech engine through Capacitor. Same labels: it is still a synthetic voice.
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
