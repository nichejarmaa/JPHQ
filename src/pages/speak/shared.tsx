// Pieces shared by the speaking pages: their tabs, the model voice (native recording, else VOICEVOX,
// else the device voice) with its pitch contour, and recording yourself into a contour.
import { useEffect, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { cx } from "../../components/ui.tsx";
import { credit, playNative, type NativeAudioInfo, type WordAudio } from "../../components/NativeAudio.tsx";
import { VoiceNote } from "../../components/VoiceNote.tsx";
import { audioSrc } from "../../lib/offlineAudio.ts";
import { clipAvailable, clipBytes } from "../../lib/clip.ts";
import { decodeContour, type Contour } from "../../lib/pitch.ts";
import { micAvailable } from "../../lib/recorder.ts";
import { speak, voicevoxClipBytes, voicevoxReady } from "../../lib/speech.ts";

const TABS: [string, string][] = [
  ["/speak", "Shadow sentences"], ["/speak/words", "Say the word"], ["/speak/shadow", "Shadow anything"], ["/speak/pitch", "Pitch accent"],
];
export function SpeakTabs() {
  return (
    <nav className="flex flex-wrap gap-1 mb-4 text-sm" aria-label="Speaking drills">
      {TABS.map(([to, label]) => (
        <NavLink key={to} to={to} end className={({ isActive }) => cx("px-3 h-8 inline-flex items-center rounded-md border",
          isActive ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-paper")}>{label}</NavLink>
      ))}
    </nav>
  );
}

// What plays as the model for a word or sentence.
export type Model =
  | { kind: "word"; audio: WordAudio }
  | { kind: "sentence"; audio: NativeAudioInfo }
  | { kind: "synthetic"; text: string; kana: string | null };

// kana: the text's reading with its pitch accent marked (accentKana), when known, so VOICEVOX says
// the dictionary's pattern rather than guessing.
export function modelFor(text: string, audio: WordAudio | NativeAudioInfo | null, kana: string | null = null): Model {
  if (audio) return "key" in audio ? { kind: "word", audio } : { kind: "sentence", audio };
  return { kind: "synthetic", text, kana };
}
export function playModel(m: Model, rate = 1) {
  if (m.kind === "synthetic") speak(m.text, { rate: 0.9 * rate, kana: m.kana });
  else void playNative(m.audio, rate);
}
// The model's pitch contour: native recordings and VOICEVOX clips can be analysed; the device's own
// voice can't be recorded, so it has none (null).
export async function modelContour(m: Model): Promise<Contour | null> {
  let bytes: ArrayBuffer | null = null;
  if (m.kind === "word") bytes = await fetch(await audioSrc(m.audio.key, m.audio.url)).then((r) => (r.ok ? r.arrayBuffer() : null));
  else if (m.kind === "sentence") bytes = clipAvailable() ? await clipBytes(m.audio.audioId) : null;
  else bytes = await voicevoxClipBytes(m.text, m.kana);
  return bytes ? decodeContour(bytes) : null;
}
export function ModelCredit({ m, chart = true }: { m: Model; chart?: boolean }) {
  if (m.kind === "synthetic") {
    return (
      <div className="text-[11px] text-ink-faint">
        <VoiceNote />
        {chart && !voicevoxReady() && <p>No pitch chart for your device's own voice: it can't be recorded. With VOICEVOX on the PC (Settings → Voice), there is one.</p>}
      </div>
    );
  }
  return m.kind === "word"
    ? <a href={m.audio.page} target="_blank" rel="noreferrer" className="text-[11px] text-ink-faint hover:text-ink">{credit(m.audio)}</a>
    : <p className="text-[11px] text-ink-faint">{credit(m.audio)}</p>;
}

// Model contour for the current item: undefined while working it out, null when there is none.
export function useModelContour(m: Model, key: string) {
  const [c, setC] = useState<Contour | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setC(undefined);
    modelContour(m).then((x) => live && setC(x), () => live && setC(null));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return c;
}

// Record yourself; when you stop, your recording and its pitch contour. Stays on this device.
export interface Take { url: string; contour: Contour }
export function useTake(limitMs = 10_000) {
  const [take, setTake] = useState<Take | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<{ stop: () => void } | null>(null);
  useEffect(() => () => rec.current?.stop(), []);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  const start = async () => {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setError((e as Error).name === "NotAllowedError"
        ? "Microphone access was refused. Allow it for Japanese HQ (system or app settings) and try again."
        : `No microphone: ${(e as Error).message}`);
      return;
    }
    const r = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      const blob = new Blob(chunks, { type: r.mimeType });
      try { setTake({ url: URL.createObjectURL(blob), contour: await decodeContour(await blob.arrayBuffer()) }); }
      catch (e) { setError(`Couldn't read the recording: ${(e as Error).message}`); }
    };
    const limit = setTimeout(() => r.state === "recording" && r.stop(), limitMs);
    rec.current = { stop: () => { clearTimeout(limit); if (r.state === "recording") r.stop(); } };
    r.start();
    setRecording(true);
  };
  return {
    take, recording, error, start,
    stop: () => rec.current?.stop(),
    clear: () => setTake(null),
    playMine: () => { if (take) void new Audio(take.url).play(); },
  };
}

export const recordingPossible = () => micAvailable();
export function NoMic() {
  return <p className="text-sm text-ink-soft">This needs a microphone, and permission to use it. In a browser it also needs the app served over HTTPS or from this PC.</p>;
}
