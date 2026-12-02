import { useEffect, useState } from "react";
import { api } from "../lib/api.ts";
import type { CardInfo } from "../lib/types.ts";
import { Button, MASTERY_LABEL, MasteryDot } from "./ui.tsx";
import { DIMENSIONS, dimensionsFor, type Dimension, type ItemKind } from "../../shared/model.ts";

// Per-skill status with its own actions: each skill (meaning, on'yomi, ...) is studied, marked
// known or suspended independently.
export function StudyControls({ kind, refId, cards, notes, onChange, unavailable = [] }: {
  kind: ItemKind; refId: string; cards: CardInfo[]; notes: string; onChange: () => void; unavailable?: Dimension[];
}) {
  const studying = cards.length > 0;
  const byDim = new Map(cards.map((c) => [c.dimension, c]));
  const [open, setOpen] = useState<number | null>(null); // card whose reschedule panel is open

  const add = async () => { await api("/items", { body: { kind, ref: refId } }); onChange(); };
  const addDim = async (dimension: Dimension) => { await api(`/items/${kind}/${encodeURIComponent(refId)}/cards`, { body: { dimension } }); onChange(); };
  const setStatus = async (id: number, status: string) => { await api(`/cards/${id}`, { method: "PATCH", body: { status } }); onChange(); };
  const remove = async () => {
    if (!confirm("Stop studying this and delete its review history? This cannot be undone.")) return;
    await api(`/items/${kind}/${encodeURIComponent(refId)}`, { method: "DELETE" });
    onChange();
  };

  if (!studying) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={add}>Start studying</Button>
        <span className="text-xs text-ink-faint">
          Creates separate cards for {dimensionsFor(kind).filter((d) => DIMENSIONS[d].defaultOn && !unavailable.includes(d)).map((d) => DIMENSIONS[d].label.toLowerCase()).join(", ")}.
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-md border border-line">
        {dimensionsFor(kind).filter((d) => !unavailable.includes(d)).map((d) => {
          const c = byDim.get(d);
          const schedulable = c && c.status !== "known" && c.mastery !== "new";
          return (
            <li key={d} className="text-sm">
              <div className="flex items-center gap-2 pl-3 pr-1 py-1.5">
                <MasteryDot m={c?.mastery} />
                <div className="flex-1 min-w-0">
                  <div>{DIMENSIONS[d].label}</div>
                  <div className="text-ink-faint text-[11px]">
                    {c ? MASTERY_LABEL[c.mastery] : "Not tracked"}
                    {c && c.status === "active" && c.mastery !== "new" && ` · due ${new Date(c.dueAt).toLocaleDateString()}`}
                    {schedulable && (
                      <> · <button className="underline decoration-dotted hover:text-accent" aria-expanded={open === c.id}
                        onClick={() => setOpen(open === c.id ? null : c.id)}>Reschedule…</button></>
                    )}
                  </div>
                </div>
                {!c && <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => addDim(d)}>Track</Button>}
                {c && c.status !== "known" && <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setStatus(c.id, "known")} title="I already know this; don't review it">Mark known</Button>}
                {c && c.status !== "active" && <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setStatus(c.id, "active")}>Resume</Button>}
                {c && c.status === "active" && <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setStatus(c.id, "suspended")}>Suspend</Button>}
              </div>
              {schedulable && open === c.id && <Reschedule card={c} onDone={() => { setOpen(null); onChange(); }} />}
            </li>
          );
        })}
      </ul>
      <Notes kind={kind} refId={refId} initial={notes} />
      <button onClick={remove} className="text-xs text-ink-faint hover:text-accent">Stop studying…</button>
    </div>
  );
}

const DAY = 86_400_000;
const ymd = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// Move one card's due date (its memory state is untouched), or reset it to new.
function Reschedule({ card, onDone }: { card: CardInfo; onDone: () => void }) {
  const [date, setDate] = useState(() => ymd(Math.max(card.dueAt, Date.now())));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); onDone(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const move = (dueAt: number) => act(() => api(`/progress/cards/${card.id}/reschedule`, { body: { dueAt } }));
  const moveToDate = () => {
    const [y, m, d] = date.split("-").map(Number);
    if (!y) return;
    const t = new Date(y, m - 1, d).getTime();
    void move(date === ymd(Date.now()) ? Date.now() : t);
  };
  const reset = () => {
    if (!confirm("Reset this card to new? It will be introduced again like a new card. Its review history is kept.")) return;
    void act(() => api(`/progress/cards/${card.id}/reset`, { body: {} }));
  };
  const now = Date.now();
  return (
    <div className="mx-3 mb-2 rounded-md border border-line bg-paper p-2 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-ink-faint mr-1">Due</span>
        <Button className="h-7 px-2 text-xs" disabled={busy} onClick={() => void move(now)}>Today</Button>
        <Button className="h-7 px-2 text-xs" disabled={busy} onClick={() => void move(now + DAY)}>+1 day</Button>
        <Button className="h-7 px-2 text-xs" disabled={busy} onClick={() => void move(now + 7 * DAY)}>+1 week</Button>
        <input type="date" value={date} min={ymd(now)} max={ymd(now + 3650 * DAY)} onChange={(e) => setDate(e.target.value)}
          aria-label="Due date" className="h-7 rounded-md border border-line bg-panel px-1.5 text-xs" />
        <Button variant="primary" className="h-7 px-2 text-xs" disabled={busy || !date} onClick={moveToDate}>Set</Button>
      </div>
      <p className="text-[11px] text-ink-faint">Changes only when it's due; what FSRS knows about your memory of it stays the same.</p>
      <div className="flex items-center justify-between gap-2">
        {error ? <span className="text-[11px] text-accent" role="alert">{error}</span> : <span />}
        <button className="text-[11px] text-ink-faint hover:text-accent" disabled={busy} onClick={reset}>Reset card…</button>
      </div>
    </div>
  );
}

function Notes({ kind, refId, initial }: { kind: ItemKind; refId: string; initial: string }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(true);
  useEffect(() => { setText(initial); setSaved(true); }, [initial, refId]);
  const save = async () => {
    if (saved) return;
    await api(`/items/${kind}/${encodeURIComponent(refId)}`, { method: "PATCH", body: { notes: text } });
    setSaved(true);
  };
  return (
    <label className="block">
      <span className="text-xs text-ink-faint">Notes {saved ? "" : "· unsaved"}</span>
      <textarea
        value={text}
        onChange={(e) => { setText(e.target.value); setSaved(false); }}
        onBlur={save}
        rows={3}
        placeholder="Mnemonics, contexts you've seen it in, confusions…"
        className="mt-1 w-full rounded-md border border-line bg-panel p-2 text-sm outline-none focus:border-ink-faint"
      />
    </label>
  );
}
