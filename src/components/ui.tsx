import { Link } from "react-router-dom";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { DIMENSIONS, type Dimension, type KanjiSummary, type Mastery, type WordSummary } from "../../shared/model.ts";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Button({ variant = "default", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" | "ghost" }) {
  return (
    <button
      {...p}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-md px-3 h-8 text-sm font-medium transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap",
        variant === "primary" && "bg-accent text-white hover:brightness-110",
        variant === "default" && "border border-line bg-panel hover:bg-paper",
        variant === "ghost" && "hover:bg-line/50 text-ink-soft",
        className,
      )}
    />
  );
}

// id: an anchor for links like /settings#speech.
export function Section({ id, title, right, children, className }: { id?: string; title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cx("border border-line bg-panel rounded-lg scroll-mt-4", className)}>
      <header className="flex items-center justify-between gap-2 px-4 h-10 border-b border-line">
        <h2 className="text-[13px] font-semibold tracking-wide text-ink-soft uppercase">{title}</h2>
        {right}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

export const MASTERY_LABEL: Record<Mastery, string> = {
  none: "Not studying", new: "Not started", learning: "Learning", young: "Young", mature: "Mature", known: "Marked known", suspended: "Suspended",
};

export function masteryColor(m: Mastery | undefined) {
  return `var(--color-m-${m === "suspended" || !m ? "none" : m})`;
}

export function MasteryDot({ m, title }: { m?: Mastery; title?: string }) {
  return (
    <span
      title={title ?? MASTERY_LABEL[m ?? "none"]}
      className="inline-block size-2 rounded-full shrink-0"
      style={{ background: masteryColor(m) }}
    />
  );
}

// One small bar per dimension so meaning and reading knowledge are never merged.
export function MasteryBars({ mastery, kind }: { mastery: Partial<Record<Dimension, Mastery>>; kind: "kanji" | "vocab" }) {
  const dims = (Object.keys(DIMENSIONS) as Dimension[]).filter((d) => DIMENSIONS[d].kind === kind && (DIMENSIONS[d].defaultOn || mastery[d]));
  return (
    <span className="inline-flex gap-0.5" aria-label={dims.map((d) => `${DIMENSIONS[d].label}: ${MASTERY_LABEL[mastery[d] ?? "none"]}`).join(", ")}>
      {dims.map((d) => (
        <span key={d} title={`${DIMENSIONS[d].label}: ${MASTERY_LABEL[mastery[d] ?? "none"]}`} className="h-1 w-2.5 rounded-sm" style={{ background: masteryColor(mastery[d]) }} />
      ))}
    </span>
  );
}

export function KanjiTile({ k }: { k: KanjiSummary }) {
  return (
    <Link
      to={`/kanji/${encodeURIComponent(k.literal)}`}
      className="group flex flex-col items-center gap-1 rounded-md border border-line bg-panel px-1 pt-2 pb-1.5 hover:border-ink-faint"
      title={`${k.meanings.slice(0, 3).join(", ")}${k.freq ? ` · #${k.freq}` : ""}`}
    >
      <span className="jp text-[28px] leading-none">{k.literal}</span>
      <span className="text-[10.5px] text-ink-faint truncate max-w-full">{k.meanings[0] ?? ""}</span>
      <MasteryBars mastery={k.mastery} kind="kanji" />
    </Link>
  );
}

export function WordRow({ w, right }: { w: WordSummary; right?: ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 py-1.5 border-b border-line last:border-0">
      <Link to={`/word/${w.id}`} className="flex items-baseline gap-3 min-w-0 flex-1 hover:text-accent">
        <span className="jp text-[17px] shrink-0">{w.text}</span>
        {w.reading !== w.text && <span className="jp text-[13px] text-reading shrink-0">{w.reading}</span>}
        <span className="text-[13px] text-ink-soft truncate">{w.gloss}</span>
      </Link>
      {w.mastery && Object.keys(w.mastery).length > 0 && <MasteryBars mastery={w.mastery} kind="vocab" />}
      {!w.common && <span className="text-[10px] uppercase text-ink-faint">rare</span>}
      {right}
    </div>
  );
}

export function Loading() {
  return <div className="p-6 text-sm text-ink-faint">Loading…</div>;
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="m-4 rounded-md border border-accent/40 bg-accent-soft px-3 py-2 text-sm">{error}</div>;
}

export function Page({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 md:px-6 py-4 md:py-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 className="text-xl font-semibold">{title}</h1>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
