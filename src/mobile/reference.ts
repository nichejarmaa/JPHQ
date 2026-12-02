// Phone app only: downloads the reference data (dictionary, kanji, sentences, grammar) from the
// releases and streams it, decompressed, into the engine, which writes it to the app's storage.
import type { Engine } from "./bridge.ts";
import type { ReferenceInfo } from "../../server/mobile/protocol.ts";
import { openStream, removeCached, type ReferenceOffer } from "./releases.ts";

export interface InstallProgress { phase: "download" | "install"; done: number; total: number }

const CACHE_NAME = "reference-mobile.db.gz";
const CHUNK = 4 << 20; // bytes per message to the worker

// Gunzips unless the server already did (Content-Encoding: gzip on a .gz file).
async function decompressed(stream: ReadableStream<Uint8Array>): Promise<ReadableStream<Uint8Array>> {
  const reader = stream.getReader();
  const first = await reader.read();
  const rest = new ReadableStream<Uint8Array>({
    start(c) { if (first.value) c.enqueue(first.value); if (first.done) c.close(); },
    async pull(c) {
      const r = await reader.read();
      if (r.done) c.close(); else c.enqueue(r.value);
    },
    cancel(reason) { return reader.cancel(reason); },
  });
  const v = first.value;
  const gz = !!v && v.length >= 2 && v[0] === 0x1f && v[1] === 0x8b;
  return gz ? rest.pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>) : rest;
}

export async function installReference(engine: Engine, offer: ReferenceOffer, onProgress: (p: InstallProgress) => void): Promise<{ reference: ReferenceInfo; applied: boolean }> {
  const result = new Promise<{ reference: ReferenceInfo; applied: boolean }>((resolve, reject) => {
    const off = engine.on((m) => {
      if (m.type === "imported") { off(); resolve({ reference: m.reference, applied: m.applied }); }
      if (m.type === "error" && m.during === "import") { off(); reject(new Error(m.message)); }
    });
  });
  result.catch(() => {}); // awaited below; this only keeps an early failure from counting as unhandled
  let started = false;
  try {
    const raw = await openStream(offer.url, offer.gzSize, (done, total) => onProgress({ phase: "download", done, total }), CACHE_NAME);
    const reader = (await decompressed(raw)).getReader();
    engine.send({ type: "import-begin", builtAt: offer.builtAt });
    started = true;
    let done = 0;
    let buf = new Uint8Array(CHUNK);
    let fill = 0;
    const flush = () => {
      if (!fill) return;
      const chunk = buf.slice(0, fill);
      engine.send({ type: "import-chunk", chunk }, [chunk.buffer]);
      fill = 0;
    };
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      let off = 0;
      while (off < value.length) {
        const n = Math.min(value.length - off, CHUNK - fill);
        buf.set(value.subarray(off, off + n), fill);
        fill += n;
        off += n;
        if (fill === CHUNK) { flush(); buf = new Uint8Array(CHUNK); }
      }
      done += value.length;
      onProgress({ phase: "install", done, total: offer.size });
    }
    flush();
    engine.send({ type: "import-end" });
  } catch (e) {
    if (started) engine.send({ type: "import-abort" });
    throw e;
  } finally {
    void removeCached(CACHE_NAME);
  }
  return result;
}
