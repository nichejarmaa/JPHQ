// Japanese OCR on this device with tesseract.js (Apache-2.0). Its worker, WebAssembly core and the
// jpn / jpn_vert models are served from /ocr/ by the app itself (copied there at build time, see
// vite.config.ts), so nothing goes to a CDN and it works offline. Only the Scan page imports this,
// so none of it is in the main bundle.
import { createWorker, PSM, type Worker } from "tesseract.js";
import { cleanOcrText } from "./ocrText.ts";

export type Direction = "horizontal" | "vertical";
export interface OcrProgress { status: string; progress: number }

const LANG: Record<Direction, string> = { horizontal: "jpn", vertical: "jpn_vert" };
// Vertical text is read as one block of columns, right to left; horizontal text is laid out
// automatically (several blocks, captions, ...).
const MODE: Record<Direction, PSM> = { horizontal: PSM.AUTO, vertical: PSM.SINGLE_BLOCK_VERT_TEXT };

let worker: Promise<Worker> | null = null;
let lang = "";
let onProgress: ((p: OcrProgress) => void) | null = null;

function start(want: string) {
  const dir = new URL("/ocr/", location.href).href;
  lang = want;
  return new Promise<Worker>((resolve, reject) => {
    createWorker(want, 1 /* LSTM only */, {
      workerPath: `${dir}worker.min.js`,
      corePath: `${dir}tesseract-core-simd-lstm.js`,
      langPath: dir.replace(/\/$/, ""),
      // A real worker URL (not a blob:) so the core finds its .wasm next to it.
      workerBlobURL: false,
      // The models are already local; don't keep a second copy in IndexedDB.
      cacheMethod: "none",
      logger: (m) => onProgress?.({ status: m.status, progress: m.progress }),
      // If a model fails to load, createWorker's own promise never settles; this reports it.
      errorHandler: (e) => reject(new Error(String(e))),
    }).then(resolve, reject);
  });
}

/** Recognises Japanese text in an image (or a cropped canvas) and returns it cleaned up. */
export async function recognize(image: HTMLCanvasElement | Blob, direction: Direction, progress?: (p: OcrProgress) => void) {
  onProgress = progress ?? null;
  const want = LANG[direction];
  try {
    worker ??= start(want);
    const w = await worker;
    if (lang !== want) { lang = want; await w.reinitialize(want, 1); }
    await w.setParameters({ tessedit_pageseg_mode: MODE[direction] });
    const { data } = await w.recognize(image);
    return { text: cleanOcrText(data.text), confidence: Math.round(data.confidence) };
  } catch (e) {
    // Start afresh next time rather than reuse a worker in an unknown state.
    void stopOcr();
    throw e instanceof Error ? e : new Error(String(e));
  } finally {
    onProgress = null;
  }
}

/** Frees the worker (it holds the model in memory); the next scan starts a new one. */
export async function stopOcr() {
  const w = worker;
  worker = null;
  lang = "";
  await (await w?.catch(() => null))?.terminate();
}
