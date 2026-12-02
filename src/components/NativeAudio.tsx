import { useEffect, useRef, useState } from "react";

export interface NativeAudioInfo {
  audioId: number;
  author: string | null;
  license: string | null;
  url: string;
}

// Plays a native Tatoeba recording (streamed from tatoeba.org) and credits the speaker.
// Imperative helper for keyboard shortcuts and auto-play.
let current: HTMLAudioElement | null = null;
export function playNative(a: NativeAudioInfo, rate = 1) {
  current?.pause();
  current = new Audio(a.url);
  current.playbackRate = rate;
  return current.play().then(() => current!).catch(() => null);
}

export function credit(a: NativeAudioInfo) {
  return `Native recording by ${a.author ?? "a Tatoeba contributor"} (Tatoeba${a.license ? `, ${a.license}` : ", personal use"})`;
}

export function NativeAudio({ audio, autoPlay = false, rate = 1, className = "", big = false }: {
  audio: NativeAudioInfo; autoPlay?: boolean; rate?: number; className?: string; big?: boolean;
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
  }, [audio.audioId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      type="button"
      onClick={play}
      title={credit(audio)}
      aria-label={`Play native recording. ${credit(audio)}`}
      className={`inline-flex items-center gap-1 rounded-md border border-m-mature/40 text-m-mature hover:bg-m-mature/10 ${big ? "px-4 h-12 text-base" : "px-1.5 h-6 text-[11px]"} ${className}`}
    >
      {state === "playing" ? "■" : "▶"} {state === "error" ? "offline?" : "native"}
    </button>
  );
}
