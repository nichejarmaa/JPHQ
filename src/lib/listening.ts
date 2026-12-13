// "Can't listen now": turns listening cards off on this device for an hour (somewhere you can't play
// sound). Those cards are set aside, not answered, so they stay due and come back once it ends;
// conversation questions are then shown without being read aloud.
import { useSyncExternalStore } from "react";
import type { ReviewCard } from "./types.ts";

const KEY = "jhq.listenOffUntil";
const HOUR = 60 * 60_000;
const listeners = new Set<() => void>();

export const listeningOffUntil = () => Number(localStorage.getItem(KEY)) || 0;
export const listeningOff = () => listeningOffUntil() > Date.now();
export const needsListening = (c: Pick<ReviewCard, "dimension">) => c.dimension === "vocab_listening" || c.dimension === "kana_listening";

export function setListeningOff(off: boolean) {
  if (off) localStorage.setItem(KEY, String(Date.now() + HOUR)); else localStorage.removeItem(KEY);
  listeners.forEach((f) => f());
}

export function useListeningOff() {
  const until = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, listeningOffUntil);
  return until > Date.now() ? until : 0;
}
