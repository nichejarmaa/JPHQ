// Claude's check of a conversation answer (saved through the MCP connection: check_conversation_answer).
// AI-written and labelled so; you choose whether to use the correction.
import { useState } from "react";
import { api } from "../lib/api.ts";
import type { ConvoView } from "../../server/convo.ts";
import { Button } from "./ui.tsx";

export function ConvoCheckNote({ q, onChange }: { q: ConvoView; onChange: (used: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const c = q.check;
  if (!c) return null;
  const run = async (path: string, method: string, used: string | null) => {
    setBusy(true); setErr(null);
    try { await api(path, { method }); onChange(used); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const ref = encodeURIComponent(q.ref);
  return (
    <div className="rounded-md border border-line bg-paper p-3 space-y-1.5 text-left">
      <p className="text-[11px] uppercase tracking-wide text-ink-faint">Checked by {c.by} · {new Date(c.at).toLocaleDateString()}</p>
      {c.stale && <p className="text-xs text-ink-soft">This was for an earlier version of your answer: <span lang="ja" className="jp">{c.answer}</span></p>}
      {c.verdict === "natural"
        ? <p className="text-sm">Natural as written.</p>
        : <p lang="ja" className="jp text-lg">{c.corrected}</p>}
      {c.notes && <p className="text-sm text-ink-soft whitespace-pre-line">{c.notes}</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        {c.verdict === "fix" && !c.stale && (
          <Button variant="primary" className="h-7 text-xs" disabled={busy} onClick={() => void run(`/convo/check/${ref}/accept`, "POST", c.corrected ?? null)}>Use this version</Button>
        )}
        <Button variant="ghost" className="h-7 text-xs" disabled={busy} onClick={() => void run(`/convo/check/${ref}`, "DELETE", null)}>Dismiss</Button>
      </div>
      {err && <p className="text-xs text-accent">{err}</p>}
      <p className="text-[11px] text-ink-faint">AI-written feedback: usually right, not guaranteed. A native speaker has the last word.</p>
    </div>
  );
}
