// Pieces shared by the Basics drills: page frame, filter chips, choice buttons, feedback panel and
// the keyboard flow (Enter submit · 1–4 choose · Space/Enter next · R replay).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { toHiragana } from "wanakana";
import { cx } from "../../components/ui.tsx";
import { SYNTHETIC_LABEL } from "../../lib/speech.ts";
import { SaveDrill } from "../../components/SaveDrill.tsx";

export const MAX_COUNTED_MS = 90_000;

// The drill's options in words, for a saved drill ("mode: context · kinds: sonkei").
function describeParams(search: string) {
  const p = [...new URLSearchParams(search)].filter(([k]) => k !== "go");
  return p.length ? p.map(([k, v]) => `${k}: ${v.split(",").join(", ")}`).join(" · ") : "Default options";
}

export function DrillFrame({ title, jp, stats, filters, children }: { title: string; jp: string; stats: { n: number; correct: number }; filters?: ReactNode; children: ReactNode }) {
  const { search } = useLocation();
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-4 md:py-6">
      <div className="flex items-center gap-3 mb-3">
        <Link to="/basics" className="text-sm text-ink-soft hover:text-ink whitespace-nowrap" aria-label="Back to Basics">← Basics</Link>
        <h1 className="text-lg font-semibold truncate min-w-0">{title} <span className="jp text-sm font-normal text-ink-faint hidden sm:inline">{jp}</span></h1>
        <span className="ml-auto text-xs text-ink-faint tabular-nums whitespace-nowrap" aria-live="polite" title="Correct / answered this session">
          {stats.n ? `${stats.correct}/${stats.n}` : ""}<span className="hidden sm:inline">{stats.n ? " this session" : ""}</span>
        </span>
        <SaveDrill key={search} name={title} desc={describeParams(search)} label="Save" />
      </div>
      {filters && <details className="mb-4 rounded-lg border border-line bg-panel px-3 py-2 text-sm group"><summary className="cursor-pointer text-ink-soft select-none">Options</summary><div className="pt-3 space-y-3">{filters}</div></details>}
      {children}
    </div>
  );
}

// A row of toggle chips bound to a comma-separated URL parameter (empty = all / default).
export function Chips<T extends string>({ label, options, value, onChange, render }: {
  label: string; options: readonly T[]; value: T[]; onChange: (v: T[]) => void; render?: (o: T) => ReactNode;
}) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-ink-faint mb-1">{label}</div>
      <div className="flex flex-wrap gap-1">
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
              className={cx("px-2 h-7 rounded-full border text-xs", on ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-paper")}>
              {render ? render(o) : o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-md border border-line bg-panel p-0.5 text-xs" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={cx("px-2.5 h-7 rounded", o.value === value ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper")}>{o.label}</button>
      ))}
    </div>
  );
}

// List-valued URL parameter helpers.
export function useListParam<T extends string>(name: string, allowed: readonly T[]): [T[], (v: T[]) => void] {
  const [params, setParams] = useSearchParams();
  const value = (params.get(name)?.split(",") ?? []).filter((x): x is T => (allowed as readonly string[]).includes(x));
  const set = (v: T[]) => setParams((p) => { const n = new URLSearchParams(p); if (v.length) n.set(name, v.join(",")); else n.delete(name); return n; }, { replace: true });
  return [value, set];
}
export function useParam<T extends string>(name: string, allowed: readonly T[], fallback: T): [T, (v: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(name);
  const value = raw && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
  const set = (v: T) => setParams((p) => { const n = new URLSearchParams(p); n.set(name, v); return n; }, { replace: true });
  return [value, set];
}

export function ChoiceGrid<T extends string>({ choices, render, onPick, picked, correct, disabled }: {
  choices: T[]; render: (c: T) => ReactNode; onPick: (c: T) => void; picked: T | null; correct: T | null; disabled: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {choices.map((c, i) => (
        <button key={c} type="button" disabled={disabled} onClick={() => onPick(c)}
          className={cx(
            "relative min-h-14 rounded-md border px-3 py-2 text-center transition-colors",
            correct === c ? "border-m-mature bg-m-mature/10" : picked === c ? "border-accent bg-accent-soft" : "border-line bg-panel hover:bg-paper",
            disabled && correct !== c && picked !== c && "opacity-60",
          )}>
          <kbd className="absolute left-2 top-2">{i + 1}</kbd>
          {render(c)}
        </button>
      ))}
    </div>
  );
}

export function Verdict({ ok, children }: { ok: boolean | "partly"; children?: ReactNode }) {
  return (
    <div className={cx("rounded-lg border px-4 py-3 text-sm space-y-2", ok === true ? "border-m-mature/50 bg-m-mature/5" : ok === "partly" ? "border-m-learning/60 bg-m-learning/10" : "border-accent/40 bg-accent-soft/60")}
      role="status">
      {children}
    </div>
  );
}

export function NextBar({ answered, onSubmit, onNext, submitLabel = "Check", canSubmit = true }: {
  answered: boolean; onSubmit?: () => void; onNext: () => void; submitLabel?: string; canSubmit?: boolean;
}) {
  return answered ? (
    <button type="button" onClick={onNext} className="w-full h-12 rounded-md bg-accent text-white font-medium hover:brightness-110">
      Next <kbd className="!text-white/70 !border-white/30 ml-2">Space</kbd>
    </button>
  ) : onSubmit ? (
    <button type="button" onClick={onSubmit} disabled={!canSubmit} className="w-full h-12 rounded-md bg-ink text-paper font-medium disabled:opacity-40">
      {submitLabel} <kbd className="!text-paper/70 !border-paper/30 ml-2">Enter</kbd>
    </button>
  ) : null;
}

// One window-level key handler per question. Space and Enter go to the next question once answered
// (Space is ignored while typing in an input); 1–4 pick a choice; R replays audio.
export function useDrillKeys(o: { answered: boolean; submit?: () => void; next: () => void; choose?: (i: number) => void; replay?: () => void }) {
  const ref = useRef(o);
  ref.current = o;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const x = ref.current;
      const typing = e.target instanceof HTMLInputElement && !e.target.disabled;
      if (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLElement && e.target.closest("details summary"))) return;
      if (x.answered) {
        if (e.key === "Enter" || (e.key === " " && !typing)) { e.preventDefault(); x.next(); }
        return;
      }
      if (e.key === "Enter" && x.submit) { e.preventDefault(); x.submit(); return; }
      if (typing) return;
      if (x.choose && /^[1-4]$/.test(e.key)) { e.preventDefault(); x.choose(Number(e.key) - 1); return; }
      if (x.replay && (e.key === "r" || e.key === "R")) { e.preventDefault(); x.replay(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function useTimer() {
  const start = useRef(Date.now());
  return { reset: () => { start.current = Date.now(); }, ms: () => Math.min(Date.now() - start.current, MAX_COUNTED_MS) };
}

export function SyntheticNote({ voice }: { voice: boolean | null }) {
  if (voice === false) return <p className="text-xs text-accent">This device has no Japanese text-to-speech voice, so listening questions can't play.</p>;
  return <p className="text-[11px] text-ink-faint" title={SYNTHETIC_LABEL}>Synthetic voice (device text-to-speech), not a native recording.</p>;
}

// Romaji is converted on submit (and by the server), not while typing: live IME-style conversion
// turns "zannen" into ざんえん. This shows what the romaji will become.
export function RomajiPreview({ value }: { value: string }) {
  if (!/[a-z]/i.test(value)) return null;
  return <p className="jp text-center text-sm text-reading mt-1" aria-live="polite">→ {toHiragana(value)}</p>;
}

export function useSession() {
  const [s, set] = useState({ n: 0, correct: 0 });
  return { stats: s, record: (ok: boolean) => set((x) => ({ n: x.n + 1, correct: x.correct + (ok ? 1 : 0) })) };
}
