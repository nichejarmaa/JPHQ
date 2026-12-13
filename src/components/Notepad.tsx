// The notepad: one note shared by every device (synced) that Claude can read over MCP (get_notepad).
// It opens as a small panel that stays put while you move between pages, and after a restart; in the
// desktop app it can pop out into its own window that stays on top of other windows (/notepad).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../lib/api.ts";
import { desktop } from "../lib/reminders.ts";
import { cx } from "./ui.tsx";

const OPEN = "jhq.notepad"; // "open" | "small" (just the title bar) | absent
const listeners = new Set<() => void>();
const read = () => localStorage.getItem(OPEN);
function set(v: "open" | "small" | null) {
  if (v) localStorage.setItem(OPEN, v); else localStorage.removeItem(OPEN);
  listeners.forEach((f) => f());
}
export const toggleNotepad = () => set(read() ? null : "open");
const useNotepadState = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, read);

// Saves 0.6 s after you stop typing; picks up changes from other devices (after a sync) and from the
// other notepad window whenever you aren't in the middle of an edit.
function NoteEditor({ className }: { className?: string }) {
  const [text, setText] = useState<string | null>(null);
  const [state, setState] = useState<"saved" | "saving" | "failed">("saved");
  const latest = useRef("");
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    const value = latest.current;
    try {
      await api("/notepad", { method: "PUT", body: { text: value } });
      if (latest.current === value) { dirty.current = false; setState("saved"); }
    } catch {
      setState("failed");
      timer.current = setTimeout(save, 5000);
    }
  };

  useEffect(() => {
    const load = () => {
      if (dirty.current || document.hidden) return;
      api<{ text: string }>("/notepad")
        .then((n) => { if (!dirty.current) { latest.current = n.text; setText(n.text); } })
        .catch(() => setText((t) => t ?? ""));
    };
    // Closing the window right after typing: send what's left even as the page goes away.
    const flush = () => {
      if (!dirty.current) return;
      void fetch("/api/notepad", { method: "PUT", keepalive: true, credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ text: latest.current }) });
    };
    load();
    const poll = setInterval(load, 15_000);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("pagehide", flush);
    return () => {
      clearInterval(poll);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("pagehide", flush);
      void save();
    };
  }, []);

  return (
    <div className={cx("flex flex-col min-h-0", className)}>
      <textarea
        value={text ?? ""} disabled={text === null} lang="ja" aria-label="Notepad"
        placeholder="Anything to keep: words you heard, questions for later… Shared with your other devices, and Claude can read it when you ask."
        onChange={(e) => {
          latest.current = e.target.value;
          setText(e.target.value);
          dirty.current = true;
          setState("saving");
          clearTimeout(timer.current);
          timer.current = setTimeout(save, 600);
        }}
        onBlur={() => void save()}
        className="flex-1 min-h-0 w-full resize-none bg-transparent px-3 py-2 text-[15px] leading-relaxed outline-none placeholder:text-ink-faint"
      />
      <p className={cx("px-3 pb-1.5 text-[11px]", state === "failed" ? "text-accent" : "text-ink-faint")}>
        {state === "saving" ? "Saving…" : state === "failed" ? "Couldn't save yet, trying again" : "Saved"}
      </p>
    </div>
  );
}

const headerButton = "size-7 rounded-md flex items-center justify-center text-ink-soft hover:text-ink hover:bg-paper";

// The panel inside the app (every page).
export function NotepadPanel() {
  const state = useNotepadState();
  if (!state) return null;
  const small = state === "small";
  return (
    <section aria-label="Notepad"
      className={cx("fixed z-30 right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:right-4 md:bottom-4 flex flex-col rounded-xl border border-line bg-panel shadow-lg",
        small ? "w-44" : "w-[calc(100%-1.5rem)] max-w-sm md:w-80 h-[45vh] md:h-80")}>
      <header className={cx("flex items-center gap-0.5 pl-3 pr-1 h-9 shrink-0", !small && "border-b border-line")}>
        <button type="button" onClick={() => set(small ? "open" : "small")} className="flex-1 text-left text-sm font-semibold"
          aria-expanded={!small} title={small ? "Show the notepad" : "Shrink to this bar"}>Notepad</button>
        {desktop?.openNotepad && (
          <button type="button" className={headerButton} title="Pop out: its own small window that stays on top" aria-label="Pop out into its own window"
            onClick={() => { desktop!.openNotepad!(); set(null); }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
          </button>
        )}
        <button type="button" className={headerButton} onClick={() => set(small ? "open" : "small")} aria-label={small ? "Show the notepad" : "Shrink the notepad"}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d={small ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
        </button>
        <button type="button" className={headerButton} onClick={() => set(null)} aria-label="Close the notepad">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      {!small && <NoteEditor className="flex-1" />}
    </section>
  );
}

// The popped-out window (desktop app), or the note on its own page in a browser.
export function NotepadWindow() {
  useEffect(() => { document.title = "Notepad · Japanese HQ"; }, []);
  return <NoteEditor className="h-full bg-panel" />;
}
