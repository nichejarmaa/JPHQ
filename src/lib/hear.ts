// Speech input: what you say, as Japanese text.
//   Phone app — Android's own speech recogniser (SpeechInputPlugin.java, plugged in by src/mobile/native.ts).
//   PC / browser — Whisper (OpenAI's open speech-recognition model), downloaded once and run on this
//                  device (src/lib/whisper.ts). Nothing you say leaves the PC.
import { useEffect, useRef, useState } from "react";

export interface Heard {
  texts: string[];          // best guess first
  audioUrl?: string;        // your recording, when the engine keeps one (Whisper)
}
export interface Listening { done: Promise<Heard>; stop(): void; cancel(): void }
export type HearStatus = "ready" | "needs-download" | "unavailable";

export interface Hearer {
  engine: "android" | "whisper";
  label: string;                                   // shown next to results: who did the hearing
  status(): Promise<HearStatus>;
  listen(o: { onPartial?: (text: string) => void; onWorking?: () => void }): Listening;
}

// Set by the phone app (its own recogniser); a test can plug in a stand-in the same way.
let nativeHearer: Hearer | null = null;
export function setNativeHearer(h: Hearer) { nativeHearer = h; }

let whisper: Promise<Hearer | null> | null = null;
let loadError: string | null = null;
/** Why the PC's speech input couldn't load, when it couldn't. */
export const hearerLoadError = () => loadError;
export function getHearer(): Promise<Hearer | null> {
  if (import.meta.env.VITE_TARGET === "mobile" || nativeHearer) return Promise.resolve(nativeHearer);
  // Loaded on first use: the Whisper engine is large and most pages never need it.
  return (whisper ??= import("./whisper.ts").then((m) => m.whisperHearer()).catch((e) => {
    loadError = (e as Error).message || String(e);
    whisper = null; // try again next time
    return null;
  }));
}

export type HearState = "idle" | "listening" | "working";

// One listening attempt at a time: start → (partial text) → result, or an error.
export function useHear() {
  const [hearer, setHearer] = useState<Hearer | null>(null);
  const [status, setStatus] = useState<HearStatus | null>(null);
  const [state, setState] = useState<HearState>("idle");
  const [partial, setPartial] = useState("");
  const [heard, setHeard] = useState<Heard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<Listening | null>(null);

  useEffect(() => {
    let live = true;
    void getHearer().then(async (h) => {
      if (!live) return;
      setHearer(h);
      setStatus(h ? await h.status() : "unavailable");
    });
    return () => { live = false; current.current?.cancel(); };
  }, []);
  useEffect(() => () => { if (heard?.audioUrl) URL.revokeObjectURL(heard.audioUrl); }, [heard]);

  const start = () => {
    if (!hearer || state !== "idle") return;
    setError(null); setPartial(""); setHeard(null); setState("listening");
    const l = hearer.listen({ onPartial: setPartial, onWorking: () => setState("working") });
    current.current = l;
    l.done.then((h) => { if (current.current === l) setHeard(h); })
      .catch((e) => { if (current.current === l) setError((e as Error).message); })
      .finally(() => { if (current.current === l) { current.current = null; setState("idle"); } });
  };
  return {
    hearer, status, state, partial, heard, error, start,
    stop: () => current.current?.stop(),
    reset: () => { current.current?.cancel(); current.current = null; setHeard(null); setPartial(""); setError(null); setState("idle"); },
    refresh: async () => { if (hearer) setStatus(await hearer.status()); },
  };
}
