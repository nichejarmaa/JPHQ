import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.ts";

interface Session {
  status: "running" | "paused" | "ended";
  current: number | null;
  now: number;
  blocks: { subject: string; label?: string; minutes: number; elapsedSeconds: number }[];
}

// Small "studying: kanji · 12 min left" link shown on every page while a study session is open.
export function SessionChip({ className = "" }: { className?: string }) {
  const [s, setS] = useState<Session | null>(null);
  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    const load = () => api<Session | null>("/study/session/current").then((x) => { setS(x); setFetchedAt(Date.now()); }).catch(() => setS(null));
    void load();
    const poll = setInterval(load, 30_000);
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => { clearInterval(poll); clearInterval(t); };
  }, []);
  if (!s || s.status === "ended" || s.current == null) return null;
  const b = s.blocks[s.current];
  const running = s.status === "running";
  const elapsed = b.elapsedSeconds + (running ? (Date.now() - fetchedAt) / 1000 : 0);
  const left = Math.max(0, b.minutes * 60 - elapsed);
  return (
    <Link to="/planner" className={`inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 h-7 text-xs ${className}`}>
      <span className={`size-1.5 rounded-full ${running ? "bg-m-mature" : "bg-ink-faint"}`} />
      {b.label ?? b.subject} · {running ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")} left` : "paused"}
    </Link>
  );
}
