// Record yourself from the microphone and play it back. The recording stays in memory on this
// device and is dropped when the component goes away; nothing is uploaded or saved.
import { useEffect, useRef, useState } from "react";

export const micAvailable = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

export function useRecorder(limitMs = 30_000) {
  const [url, setUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<{ stop: () => void } | null>(null);

  useEffect(() => () => { rec.current?.stop(); }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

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
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      setUrl(URL.createObjectURL(new Blob(chunks, { type: r.mimeType })));
    };
    // Stops by itself after a generous limit, in case you forget.
    const limit = setTimeout(() => r.state === "recording" && r.stop(), limitMs);
    rec.current = { stop: () => { clearTimeout(limit); if (r.state === "recording") r.stop(); } };
    r.start();
    setRecording(true);
  };

  return {
    url, recording, error, start,
    stop: () => rec.current?.stop(),
    play: () => { if (url) void new Audio(url).play(); },
  };
}
