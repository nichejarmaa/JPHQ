// Study per day as stacked bars: reviews below, drills above, in the same two colours everywhere.
import { cx } from "./ui.tsx";

const SERIES = [{ label: "Reviews", color: "var(--color-study-reviews)" }, { label: "Drills", color: "var(--color-study-drills)" }] as const;

export const TIME_NOTE = "Review time is the time spent on each card. Drill time counts from your previous answer when that was at most 30 seconds before, so short pauses between questions are included; after a longer break only the time to answer counts (at most 90 seconds).";

export function StudyLegend({ className = "" }: { className?: string }) {
  return (
    <div className={cx("flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-soft", className)}>
      {SERIES.map((s) => (
        <span key={s.label} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span>
      ))}
    </div>
  );
}

// totals: the day's sum above each bar (few bars only).
export function StudyBars({ reviews, drills, labels, unit, totals = false, height = "h-20" }: {
  reviews: number[]; drills: number[]; labels: string[]; unit: string; totals?: boolean; height?: string;
}) {
  const sum = reviews.map((r, i) => r + drills[i]);
  const max = Math.max(1, ...sum);
  const text = (i: number) => `${labels[i]}: ${sum[i]} ${unit}${sum[i] ? ` (reviews ${reviews[i]}, drills ${drills[i]})` : ""}`;
  return (
    <div className={cx("flex items-end", totals ? "gap-1" : "gap-px", height)} role="img" aria-label={sum.map((_, i) => text(i)).join("; ")}>
      {sum.map((s, i) => (
        <div key={i} title={text(i)} className="group flex-1 min-w-0 h-full flex flex-col items-center justify-end">
          {totals && <span className="text-[10px] text-ink-soft tabular-nums mb-0.5">{s || ""}</span>}
          <div className="w-full flex flex-col justify-end gap-[2px] group-hover:brightness-90" style={{ height: `${(s / max) * (totals ? 82 : 100)}%`, minHeight: s ? 2 : 0 }}>
            {drills[i] > 0 && <div className="w-full rounded-t-[3px] min-h-px" style={{ flex: `${drills[i]} 1 0`, background: SERIES[1].color }} />}
            {reviews[i] > 0 && <div className={cx("w-full min-h-px", !drills[i] && "rounded-t-[3px]")} style={{ flex: `${reviews[i]} 1 0`, background: SERIES[0].color }} />}
          </div>
        </div>
      ))}
    </div>
  );
}
