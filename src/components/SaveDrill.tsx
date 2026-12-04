// "Save drill": keeps a drill's setup (its link), and optionally the exact items of a round, on the
// Saved drills page to redo any time. Synced between devices.
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../lib/api.ts";
import { cx } from "./ui.tsx";
import type { FlashItem } from "../../server/flash.ts";

export function SaveDrill({ name, desc, path, items, label = "Save drill", className }: {
  name: string; desc: string; path?: string; items?: FlashItem[]; label?: string; className?: string;
}) {
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(name);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    // Drop the one-off parameters (auto-start, a saved round) from the link.
    const link = new URL(path ?? loc.pathname + loc.search, "http://x");
    link.searchParams.delete("go"); link.searchParams.delete("saved");
    try {
      await api("/drills", { body: { name: value, path: link.pathname + link.search, desc, items } });
      setSaved(true); setOpen(false); setError(null);
    } catch (e) { setError((e as Error).message); }
  };

  if (saved) {
    return <span className={cx("text-xs text-ink-soft", className)}>★ Saved · <Link to="/drills" className="text-accent hover:underline">Saved drills</Link></span>;
  }
  if (!open) {
    return (
      <button type="button" onClick={() => { setValue(name); setOpen(true); }} title="Keep this drill on the Saved drills page to redo any time"
        className={cx("inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-line bg-panel text-xs text-ink-soft hover:text-ink", className)}>
        ☆ {label}
      </button>
    );
  }
  return (
    <form className={cx("inline-flex flex-wrap items-center gap-1.5", className)} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} aria-label="Name for this drill"
        className="h-8 w-56 max-w-full rounded-md border border-line bg-panel px-2 text-sm outline-none focus:border-ink-faint" />
      <button type="submit" className="h-8 px-3 rounded-md bg-ink text-paper text-xs font-medium">Save</button>
      <button type="button" onClick={() => setOpen(false)} className="h-8 px-2 text-xs text-ink-soft hover:text-ink">Cancel</button>
      {error && <span className="text-xs text-accent">{error}</span>}
    </form>
  );
}
