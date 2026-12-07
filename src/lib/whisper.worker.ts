// Runs Whisper off the page's thread (see src/lib/whisper.ts). Messages:
//   in:  { type: "load", model, device, dtype }        out: progress… then { type: "loaded" } or { type: "error" }
//   in:  { type: "transcribe", id, audio (16 kHz) }    out: { type: "text", id, text } or { type: "error", id }
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

// The ONNX runtime's WebAssembly file is bundled with the app (Vite copies it into assets/), never
// fetched from a CDN. Only the model itself is downloaded (from Hugging Face), once, when you ask for it.
env.allowLocalModels = false;
const ort = env.backends.onnx as { wasm?: { wasmPaths?: unknown } };
if (ort.wasm) ort.wasm.wasmPaths = { wasm: ortWasm };

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  if (m.type === "load") {
    asr ??= pipeline("automatic-speech-recognition", m.model, {
      device: m.device, dtype: m.dtype,
      progress_callback: (p: { status: string; loaded?: number; total?: number }) => {
        if (p.status === "progress_total") self.postMessage({ type: "progress", loaded: p.loaded, total: p.total });
      },
    }) as Promise<AutomaticSpeechRecognitionPipeline>;
    try { await asr; self.postMessage({ type: "loaded" }); }
    catch (err) { asr = null; self.postMessage({ type: "error", message: (err as Error).message }); }
    return;
  }
  if (m.type === "transcribe") {
    try {
      if (!asr) throw new Error("The speech model isn't loaded");
      const out = await (await asr)(m.audio as Float32Array, { language: "japanese", task: "transcribe" });
      self.postMessage({ type: "text", id: m.id, text: (Array.isArray(out) ? out[0] : out).text });
    } catch (err) { self.postMessage({ type: "error", id: m.id, message: (err as Error).message }); }
  }
};
