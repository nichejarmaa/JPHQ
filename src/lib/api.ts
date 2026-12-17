// Fetch wrapper plus the offline review outbox. Reviews are stored locally first and sent in
// order; the server ignores ids it has already applied, so resending is always safe.
import { useCallback, useEffect, useState } from "react";
import type { ReviewSubmission } from "../../shared/model.ts";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body ? { "content-type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/login") window.dispatchEvent(new Event("jhq-signed-out"));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? res.statusText);
  return data as T;
}

export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => { void load(); }, [load, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading, reload: load, setData };
}

// ----- Outbox -----
const OUTBOX = "jhq.outbox";
const listeners = new Set<(n: number) => void>();

function readOutbox(): ReviewSubmission[] {
  try { return JSON.parse(localStorage.getItem(OUTBOX) ?? "[]"); } catch { return []; }
}
function writeOutbox(list: ReviewSubmission[]) {
  localStorage.setItem(OUTBOX, JSON.stringify(list));
  listeners.forEach((l) => l(list.length));
}

export interface ReviewResult { id: string; ok: boolean; dueAt?: number; state?: number; duplicate?: boolean; error?: string }

// Queue a review and try to send everything pending. Resolves with the server result for this
// review, or null if it is waiting offline.
export async function sendReview(r: ReviewSubmission): Promise<ReviewResult | null> {
  writeOutbox([...readOutbox(), r]);
  const results = await flushOutbox();
  return results?.find((x) => x.id === r.id) ?? null;
}

// Takes back an answer: dropped from this device's outbox if it never reached the server,
// otherwise undone there (which refuses once it has synced to other devices).
export async function undoAnswer(id: string): Promise<void> {
  if (flushing) await flushing.catch(() => null);
  const pending = readOutbox();
  if (pending.some((r) => r.id === id)) { writeOutbox(pending.filter((r) => r.id !== id)); return; }
  await api(`/review/${encodeURIComponent(id)}/undo`, { method: "POST" });
}

let flushing: Promise<ReviewResult[] | null> | null = null;
export function flushOutbox(): Promise<ReviewResult[] | null> {
  if (flushing) return flushing.then(() => flushOutbox());
  const pending = readOutbox();
  if (!pending.length) return Promise.resolve([]);
  flushing = api<{ results: ReviewResult[] }>("/review", { body: { reviews: pending } })
    .then(({ results }) => {
      // Drop everything the server accepted or permanently rejected (e.g. deleted card).
      const done = new Set(results.map((x) => x.id));
      writeOutbox(readOutbox().filter((r) => !done.has(r.id)));
      return results;
    })
    .catch(() => null)
    .finally(() => { flushing = null; });
  return flushing;
}

export function useOutboxCount() {
  const [n, setN] = useState(() => readOutbox().length);
  useEffect(() => {
    listeners.add(setN);
    const onOnline = () => void flushOutbox();
    window.addEventListener("online", onOnline);
    const t = setInterval(() => readOutbox().length && void flushOutbox(), 30_000);
    return () => { listeners.delete(setN); window.removeEventListener("online", onOnline); clearInterval(t); };
  }, []);
  return n;
}
