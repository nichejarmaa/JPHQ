import { useEffect, useRef, useState } from "react";
import { audioSrc, type AudioKey } from "../lib/offlineAudio.ts";
import type { WordAudio } from "../../server/audio.ts";
import { PlayButton, accentKana } from "./Pitch.tsx";
import { speak, stopSpeech } from "../lib/speech.ts";

export interface NativeAudioInfo {
  audioId: number;
  author: string | null;
  license: string | null;
  url: string;
}
export type { WordAudio };

// A native recording: of a sentence (Tatoeba) or of a single word (Tofugu / WaniKani or Wikimedia Commons).
export type Recording = NativeAudioInfo | WordAudio;
const isWord = (a: Recording): a is WordAudio => "key" in a;
const keyOf = (a: Recording): AudioKey => (isWord(a) ? a.key : a.audioId);

// Plays a native recording and credits the speaker: the copy saved on this device when there is
// one (Settings → offline recordings), otherwise streamed from tatoeba.org or upload.wikimedia.org.
// Imperative helper for keyboard shortcuts and auto-play.
let current: HTMLAudioElement | null = null;
/** Makes this the one recording that plays: stops any other, and the synthetic voice. */
export function takeOver(el: HTMLAudioElement) {
  if (current !== el) current?.pause();
  stopSpeech();
  current = el;
}
export async function playNative(a: Recording, rate = 1) {
  current?.pause();
  stopSpeech(); // never on top of the synthetic voice
  const el = new Audio(await audioSrc(keyOf(a), a.url));
  current?.pause(); // another play may have started while the source was looked up
  current = el;
  el.playbackRate = rate;
  return el.play().then(() => el).catch(() => null);
}

export function credit(a: Recording) {
  if (isWord(a)) {
    if (a.source === "tofugu") return `Native recording by Tofugu / WaniKani (${a.license})`;
    const where = a.source === "lingualibre" ? "Lingua Libre" : "Wikimedia Commons";
    return `Native recording by ${a.speaker ?? "a Wikimedia Commons contributor"} (${where}, ${a.license})`;
  }
  return `Native recording by ${a.author ?? "a Tatoeba contributor"} (Tatoeba${a.license ? `, ${a.license}` : ", personal use"})`;
}

export function NativeAudio({ audio, autoPlay = false, rate = 1, className = "", big = false }: {
  audio: Recording; autoPlay?: boolean; rate?: number; className?: string; big?: boolean;
}) {
  const [state, setState] = useState<"idle" | "playing" | "error">("idle");
  const el = useRef<HTMLAudioElement | null>(null);
  const play = () => {
    setState("playing");
    void playNative(audio, rate).then((a) => {
      if (!a) return setState("error");
      el.current = a;
      a.onended = () => setState("idle");
    });
  };
  useEffect(() => {
    if (autoPlay) play();
    return () => el.current?.pause();
  }, [keyOf(audio)]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); play(); }}
      title={credit(audio)}
      aria-label={`Play native recording. ${credit(audio)}`}
      className={`inline-flex items-center justify-center gap-1 border border-m-mature/40 text-m-mature hover:bg-m-mature/10 ${big ? "h-20 w-20 text-3xl rounded-full" : "rounded-md px-1.5 h-6 text-[11px]"} ${className}`}
    >
      {state === "playing" ? "■" : "▶"}{!big && <> {state === "error" ? "offline?" : "native"}</>}
    </button>
  );
}

// The credit line under a word recording, linking to its Commons or GitHub page (speaker and licence).
export function WordAudioCredit({ audio, className = "" }: { audio: WordAudio; className?: string }) {
  return (
    <a href={audio.page} target="_blank" rel="noreferrer" className={`text-[11px] text-ink-faint hover:text-ink ${className}`}>
      {credit(audio)}
    </a>
  );
}

// How a single word is spoken: its native recording when there is one (credited),
// otherwise the device's synthetic voice (labelled as such).
export function WordVoice({ text, audio, accent, big = false, credit: showCredit = true, autoPlay = false, className = "" }: {
  text: string; audio: WordAudio | null | undefined; accent?: number; big?: boolean; credit?: boolean; autoPlay?: boolean; className?: string;
}) {
  if (!audio) return <PlayButton text={text} accent={accent} big={big} className={className} />;
  return (
    <span className={`inline-flex items-center gap-2 ${big ? "flex-col" : "flex-wrap"} ${className}`}>
      <NativeAudio audio={audio} big={big} autoPlay={autoPlay} />
      {showCredit && <WordAudioCredit audio={audio} />}
    </span>
  );
}

// Plays a word: the native recording if there is one, else the synthetic voice. Returns false
// when neither could start (no recording and no Japanese voice on the device). accent: its pitch
// pattern when known (text is then its kana reading), so VOICEVOX says it that way.
export function speakWord(text: string, audio: WordAudio | null | undefined, accent?: number): boolean {
  if (audio) { void playNative(audio); return true; }
  return speak(text, { kana: accentKana(text, accent) });
}
