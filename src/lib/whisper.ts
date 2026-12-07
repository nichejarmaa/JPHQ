// Whisper speech recognition on this PC: OpenAI's open model (MIT licence), the ONNX build from
// Hugging Face (onnx-community/whisper-small), run with transformers.js on the graphics card
// (WebGPU) or, without one, the processor. Downloaded once, when you ask (Settings → Speech input),
// and kept in the app's cache; after that it works offline and nothing you say leaves the device.
import type { Hearer, Heard, HearStatus, Listening } from "./hear.ts";

export const WHISPER = {
  model: "onnx-community/whisper-small",
  name: "Whisper small (OpenAI, MIT licence)",
  source: "https://huggingface.co/onnx-community/whisper-small",
};
const STORE = "jhq.whisper";          // localStorage: { device, dtype } once the model is downloaded
const CACHE = "transformers-cache";   // transformers.js keeps downloaded files in this Cache Storage

type Device = "webgpu" | "wasm";
type Dtype = Record<string, string>;
interface Setup { device: Device; dtype: Dtype }

// The graphics card runs the encoder in half precision when it can; the processor gets 8-bit weights.
async function pickSetup(): Promise<Setup & { mb: number }> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  const adapter = gpu ? await gpu.requestAdapter().catch(() => null) : null;
  if (adapter) {
    const f16 = adapter.features.has("shader-f16");
    return { device: "webgpu", dtype: { encoder_model: f16 ? "fp16" : "fp32", decoder_model_merged: "q4" }, mb: f16 ? 410 : 590 };
  }
  return { device: "wasm", dtype: { encoder_model: "q8", decoder_model_merged: "q8" }, mb: 250 };
}

const saved = (): Setup | null => { try { return JSON.parse(localStorage.getItem(STORE) ?? "null"); } catch { return null; } };

export async function whisperDownloadSize() { return (await pickSetup()).mb; }

let worker: Worker | null = null;
let loaded: Promise<void> | null = null;
let seq = 0;
const waiting = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", (e) => {
    const m = e.data;
    if (m.id == null) return;
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.type === "text") w.resolve(m.text); else w.reject(new Error(m.message));
  });
  return worker;
}

// Loads the model (downloading it the first time) and reports download progress in bytes.
export function loadWhisper(onProgress?: (loaded: number, total: number) => void, setup?: Setup): Promise<void> {
  if (loaded) return loaded;
  const w = getWorker();
  loaded = (async () => {
    const s = setup ?? saved() ?? (await pickSetup());
    await new Promise<void>((resolve, reject) => {
      const on = (e: MessageEvent) => {
        const m = e.data;
        if (m.id != null) return;
        if (m.type === "progress") onProgress?.(m.loaded, m.total);
        else if (m.type === "loaded") { w.removeEventListener("message", on); resolve(); }
        else if (m.type === "error") { w.removeEventListener("message", on); reject(new Error(m.message)); }
      };
      w.addEventListener("message", on);
      w.postMessage({ type: "load", model: WHISPER.model, device: s.device, dtype: s.dtype });
    });
    localStorage.setItem(STORE, JSON.stringify({ device: s.device, dtype: s.dtype }));
  })().catch((e) => { loaded = null; throw e; });
  return loaded;
}

export async function downloadWhisper(onProgress?: (loaded: number, total: number) => void) {
  const { device, dtype } = await pickSetup();
  return loadWhisper(onProgress, { device, dtype });
}

export async function removeWhisper() {
  worker?.terminate(); worker = null; loaded = null;
  localStorage.removeItem(STORE);
  await caches.delete(CACHE).catch(() => false);
}

export const whisperDevice = () => saved()?.device ?? null;

export function transcribe(audio: Float32Array): Promise<string> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ type: "transcribe", id, audio }, [audio.buffer]);
  });
}

// Records until you stop, or until about 1.5 s of quiet after you've spoken (max 20 s).
function record(): { done: Promise<{ blob: Blob; spoke: boolean }>; stop(): void; cancel(): void } {
  let stopNow = () => {}, cancelled = false;
  const done = (async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      throw new Error((e as Error).name === "NotAllowedError"
        ? "Microphone access was refused. Allow it for Japanese HQ (system or app settings) and try again."
        : `No microphone: ${(e as Error).message}`);
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const r = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => chunks.push(e.data);
    let spoke = false, quietSince = 0;
    const began = performance.now();
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const loud = Math.sqrt(sum / buf.length) > 0.02;
      const now = performance.now();
      if (loud) { spoke = true; quietSince = 0; } else if (!quietSince) quietSince = now;
      if ((spoke && quietSince && now - quietSince > 1500) || now - began > 20_000) stopNow();
    }, 100);
    const finished = new Promise<Blob>((resolve) => {
      r.onstop = () => {
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        resolve(new Blob(chunks, { type: r.mimeType }));
      };
    });
    stopNow = () => { if (r.state === "recording") r.stop(); };
    r.start();
    if (cancelled) stopNow();
    return { blob: await finished, spoke };
  })();
  return { done, stop: () => stopNow(), cancel: () => { cancelled = true; stopNow(); } };
}

export async function to16k(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try { return (await ctx.decodeAudioData(await blob.arrayBuffer())).getChannelData(0).slice(); }
  finally { void ctx.close(); }
}

export function whisperHearer(): Hearer {
  return {
    engine: "whisper",
    label: "Heard by Whisper on this PC",
    status: async (): Promise<HearStatus> => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return "unavailable";
      return saved() ? "ready" : "needs-download";
    },
    listen: (o): Listening => {
      let cancelled = false;
      const rec = record();
      const done = (async (): Promise<Heard> => {
        const model = loadWhisper(); // warms up while you speak
        const { blob, spoke } = await rec.done;
        if (cancelled) throw new Error("Cancelled");
        // Whisper invents words for silence ("ご視聴ありがとうございました"): don't ask it.
        if (!spoke) throw new Error("Didn't hear anything. Check the microphone and speak a little louder.");
        o.onWorking?.();
        await model;
        const text = (await transcribe(await to16k(blob))).trim();
        if (!text) throw new Error("Couldn't make out any words. Try again a little closer to the microphone.");
        return { texts: [text], audioUrl: URL.createObjectURL(blob) };
      })();
      return { done, stop: rec.stop, cancel: () => { cancelled = true; rec.cancel(); } };
    },
  };
}
