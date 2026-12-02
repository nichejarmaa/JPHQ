// Phone app only: the engine (server/mobile/worker.ts) runs in a Web Worker, and every /api/...
// request the app makes, through src/lib/api.ts or a direct fetch(), is answered by it instead of
// a server. The rest of the app doesn't know the difference.
import type { FromEngine, ReferenceInfo, ToEngine } from "../../server/mobile/protocol.ts";

type Listener = (m: FromEngine) => void;

export interface Engine {
  ready: Promise<ReferenceInfo | null>;
  reference: ReferenceInfo | null;
  send(m: ToEngine, transfer?: Transferable[]): void;
  on(fn: Listener): () => void;
}

let engine: Engine | null = null;

export function startEngine(): Engine {
  if (engine) return engine;
  const worker = new Worker("/engine.js", { type: "module", name: "jhq-engine" });
  const listeners = new Set<Listener>();
  const pending = new Map<number, (r: Response) => void>();
  let nextId = 1;

  let resolveReady!: (r: ReferenceInfo | null) => void;
  let rejectReady!: (e: Error) => void;
  const ready = new Promise<ReferenceInfo | null>((res, rej) => { resolveReady = res; rejectReady = rej; });

  worker.onmessage = (e: MessageEvent<FromEngine>) => {
    const m = e.data;
    if (m.type === "response") {
      const done = pending.get(m.id);
      pending.delete(m.id);
      const nullBody = m.status === 204 || m.status === 304;
      done?.(new Response(nullBody ? null : m.body, { status: m.status, headers: m.headers }));
      return;
    }
    if (m.type === "ready") { e2.reference = m.reference; resolveReady(m.reference); }
    if (m.type === "imported") e2.reference = m.reference;
    if (m.type === "error" && m.during === "init") rejectReady(new Error(m.message));
    for (const l of listeners) l(m);
  };
  worker.onerror = (e) => rejectReady(new Error(e.message || "The app's engine failed to start."));

  const e2: Engine = {
    ready,
    reference: null,
    send: (m, transfer = []) => worker.postMessage(m, transfer),
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
  engine = e2;

  // Route same-origin /api/* requests to the worker; everything else goes to the network as usual.
  const network = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return network(input, init);
    const body = req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer();
    const id = nextId++;
    return new Promise<Response>((resolve) => {
      pending.set(id, resolve);
      e2.send({ type: "request", id, method: req.method, url: req.url, headers: [...req.headers], body }, body ? [body] : []);
    });
  };

  worker.postMessage({ type: "init" } satisfies ToEngine);
  return e2;
}
