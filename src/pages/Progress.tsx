import { useState, type PointerEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import { pct } from "../lib/format.ts";
import { Button, ErrorNote, Loading, Page, Section, cx } from "../components/ui.tsx";
import { StudyBars, StudyLegend, TIME_NOTE } from "../components/StudyBars.tsx";
import type { progress } from "../../server/progress.ts";
import type { fsrsStatus, OptimizeResult } from "../../server/optimizer.ts";

type Data = ReturnType<typeof progress>;
type Fsrs = ReturnType<typeof fsrsStatus>;

const KIND: Record<string, string> = { vocab: "Word", kanji: "Kanji", grammar: "Grammar", kana: "Kana", convo: "Conversation" };
const LAYERS = [
  { key: "mature", label: "Mature", color: "var(--color-m-mature)" },
  { key: "young", label: "Young", color: "var(--color-m-young)" },
  { key: "learning", label: "Learning", color: "var(--color-m-learning)" },
  { key: "known", label: "Marked known", color: "var(--color-m-known)" },
] as const;
const RANGES = [30, 90, 180];

const short = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const dimName = (kind: string, label: string) => `${KIND[kind] ?? kind} · ${label}`;

export function Progress() {
  const [days, setDays] = useState(90);
  const { data, error } = useApi<Data>(`/progress?days=${days}`);
  return (
    <Page
      title="Progress"
      actions={
        <div className="flex rounded-md border border-line overflow-hidden" role="group" aria-label="Time range">
          {RANGES.map((d) => (
            <button key={d} onClick={() => setDays(d)} aria-pressed={days === d}
              className={cx("px-3 h-8 text-sm", days === d ? "bg-ink text-paper" : "bg-panel hover:bg-paper text-ink-soft")}>
              {d}d
            </button>
          ))}
        </div>
      }
    >
      {error && <ErrorNote error={error} />}
      {!data ? <Loading /> : <Body d={data} />}
      <FsrsSection />
    </Page>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">{children}</p>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-ink-faint">{children}</p>;
}

function Body({ d }: { d: Data }) {
  return (
    <div className="grid gap-4 [&>*]:min-w-0">
      <Section title="Knowledge by skill over time">
        {d.maturity.length ? (
          <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            {d.maturity.map((m) => <MaturityChart key={m.dimension} m={m} />)}
          </div>
        ) : <Empty>No reviews yet. Each skill gets its own chart once you start reviewing it.</Empty>}
        <Legend items={LAYERS} />
        <Caption>
          Cards in each state at the end of each day, rebuilt from your review log. Mature = FSRS stability of at least {d.matureDays} days;
          young = graduated but less stable; marked known = your own call, not earned in review. Every skill is counted separately — a word
          whose meaning is mature can still have a reading in learning. Card counts measure what you have reviewed, not how much Japanese you know.
        </Caption>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <RetentionSection d={d} />
        <CoverageSection d={d} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <ActivitySection d={d} />
        <StudySection d={d} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <LeechSection d={d} />
        <DrillSection d={d} />
      </div>
    </div>
  );
}

function Legend({ items }: { items: readonly { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-4 text-[11px] text-ink-soft">
      {items.map((s) => (
        <span key={s.label} className="inline-flex items-center gap-1.5">
          <span className={cx("size-2.5 rounded-sm", s.color === "transparent" && "border border-ink-faint")} style={{ background: s.color }} />{s.label}
        </span>
      ))}
    </div>
  );
}

// ---------- Charts (plain SVG, scaled to the container width) ----------

const W = 300;

// Stacked area with a hover crosshair; layers in a fixed order (mature at the bottom).
function MaturityChart({ m }: { m: Data["maturity"][number] }) {
  const [hover, setHover] = useState<number | null>(null);
  const s = m.series;
  const H = 90;
  const max = Math.max(1, ...s.map((p) => p.mature + p.young + p.learning + p.known));
  const x = (i: number) => (s.length === 1 ? 0 : (i / (s.length - 1)) * W);
  const y = (v: number) => H - (v / max) * H;
  let base = s.map(() => 0);
  const areas = LAYERS.map((l) => {
    const top = s.map((p, i) => base[i] + p[l.key]);
    const path = `M${s.map((_, i) => `${x(i)},${y(top[i])}`).join("L")}L${s.map((_, i) => `${x(s.length - 1 - i)},${y(base[s.length - 1 - i])}`).join("L")}Z`;
    base = top;
    return { ...l, path };
  });
  const last = s[s.length - 1];
  const shown = hover != null ? s[hover] : last;
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(s.length - 1, Math.round(((e.clientX - r.left) / r.width) * (s.length - 1)))));
  };
  return (
    <figure className="min-w-0">
      <figcaption className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{dimName(m.kind, m.label)}</span>
        <span className="text-[11px] text-ink-faint tabular-nums">{max} max</span>
      </figcaption>
      <div className="text-[11px] text-ink-soft tabular-nums h-4 mt-0.5 truncate">
        {hover != null ? `${short(shown.day)}: ` : "Today: "}
        {LAYERS.filter((l) => shown[l.key]).map((l) => `${shown[l.key]} ${l.key}`).join(" · ") || "none"}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 w-full h-24 overflow-visible touch-none"
        onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img"
        aria-label={`${dimName(m.kind, m.label)} today: ${LAYERS.map((l) => `${last[l.key]} ${l.label}`).join(", ")}`}>
        <line x1={0} x2={W} y1={H} y2={H} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />
        {areas.map((a) => <path key={a.key} d={a.path} fill={a.color} stroke="var(--color-panel)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="var(--color-ink-soft)" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </svg>
      <Axis days={s.map((p) => p.day)} />
    </figure>
  );
}

function Axis({ days }: { days: number[] }) {
  if (!days.length) return null;
  return (
    <div className="flex justify-between mt-1 text-[10px] text-ink-faint tabular-nums">
      <span>{short(days[0])}</span><span>{short(days[Math.floor(days.length / 2)])}</span><span>today</span>
    </div>
  );
}

// Simple vertical bars; one measure per chart (never two scales on one axis).
function Bars({ values, days, unit, faded, max: fixedMax, target, color = "var(--color-ink-faint)", height = "h-20" }: {
  values: (number | null)[]; days: number[]; unit: string; faded?: boolean[]; max?: number; target?: number; color?: string; height?: string;
}) {
  const max = fixedMax ?? Math.max(1, ...values.map((v) => v ?? 0));
  const fmt = (v: number | null) => (v == null ? "no data" : unit === "%" ? pct(v) : `${v} ${unit}`);
  return (
    <div>
      <div className={cx("relative flex items-end gap-px", height)} role="img"
        aria-label={values.map((v, i) => `${short(days[i])}: ${fmt(v)}`).join(", ")}>
        {target != null && <div className="absolute inset-x-0 border-t border-dashed border-ink-faint/70 pointer-events-none" style={{ bottom: `${(target / max) * 100}%` }} />}
        {values.map((v, i) => (
          <div key={i} className="group relative flex-1 h-full flex items-end" title={`${short(days[i])}: ${fmt(v)}`}>
            <div className="w-full rounded-t-[2px] group-hover:brightness-90" style={{
              height: `${((v ?? 0) / max) * 100}%`, minHeight: v ? 2 : 0, background: color, opacity: faded?.[i] ? 0.35 : 1,
            }} />
          </div>
        ))}
      </div>
      <Axis days={days} />
    </div>
  );
}

// ---------- Sections ----------

function RetentionSection({ d }: { d: Data }) {
  return (
    <Section title="Retention by skill">
      {d.retention.length ? (
        <div className="space-y-5">
          {d.retention.map((r) => (
            <div key={r.dimension}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-medium">{dimName(r.kind, r.label)}</span>
                <span className="text-[12px] tabular-nums text-ink-soft space-x-3">
                  {([["7d", r.last7], ["30d", r.last30], ["90d", r.last90]] as const).map(([k, v]) => (
                    <span key={k} title={`${v.passed} of ${v.n} reviews not Again`}>{k} <b className="font-medium text-ink">{pct(v.rate)}</b> <span className="text-ink-faint">n={v.n}</span></span>
                  ))}
                </span>
              </div>
              <div className="mt-2">
                <Bars values={r.weekly.map((w) => w.rate)} days={r.weekly.map((w) => w.weekStart)} unit="%" max={1} target={0.9}
                  faded={r.weekly.map((w) => w.n < 10)} color="var(--color-m-young)" height="h-14" />
              </div>
            </div>
          ))}
        </div>
      ) : <Empty>No reviews of learned cards yet.</Empty>}
      <Caption>
        True retention: the share of reviews of already-graduated cards that weren't answered Again, per week (pale bars: fewer than 10
        reviews, too few to read much into). The dashed line is the 90% the scheduler aims for — well above it means intervals could be
        longer, well below means they are too long. Learning-step reviews are left out.
      </Caption>
    </Section>
  );
}

function CoverageSection({ d }: { d: Data }) {
  const levels = d.coverage.filter((c) => c.series.at(-1)!.learned > 0);
  return (
    <Section title="JLPT word coverage over time">
      {levels.length ? (
        <div className="space-y-4">
          {levels.map((c) => {
            const last = c.series.at(-1)!.learned;
            const gained = last - c.series[0].learned;
            return (
              <div key={c.level}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium">N{c.level}</span>
                  <span className="tabular-nums text-ink-soft">{last}<span className="text-ink-faint"> / {c.total} words · +{gained} in {d.days}d</span></span>
                </div>
                <Line values={c.series.map((p) => p.learned)} days={c.series.map((p) => p.day)} />
              </div>
            );
          })}
        </div>
      ) : <Empty>No JLPT-listed word has graduated yet.</Empty>}
      <Caption>
        Words on each Waller list (unofficial) whose meaning card has graduated from learning, counted from the day it first did (or
        when you marked it known); a later lapse doesn't remove it. Recognising a word's meaning is not the same as reading or using it,
        and list coverage is not an exam score. The y-axis is scaled to your count, not to the list size.
      </Caption>
    </Section>
  );
}

function Line({ values, days }: { values: number[]; days: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const H = 40;
  const max = Math.max(1, ...values);
  const x = (i: number) => (values.length === 1 ? 0 : (i / (values.length - 1)) * W);
  const y = (v: number) => H - (v / max) * (H - 2) - 1;
  return (
    <div className="mt-1">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-10 overflow-visible touch-none" role="img"
        aria-label={`${values[0]} on ${short(days[0])}, ${values.at(-1)} today`}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(values.length - 1, Math.round(((e.clientX - r.left) / r.width) * (values.length - 1))))); }}
        onPointerLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={H} y2={H} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />
        <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke="var(--color-m-mature)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="var(--color-ink-soft)" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="flex justify-between text-[10px] text-ink-faint tabular-nums">
        <span>{short(days[0])}</span>
        <span className="text-ink-soft">{hover != null ? `${short(days[hover])}: ${values[hover]}` : ""}</span>
        <span>today</span>
      </div>
    </div>
  );
}

function ActivitySection({ d }: { d: Data }) {
  const days = d.activity.map((a) => a.day);
  const sum = (f: (a: Data["activity"][number]) => number) => d.activity.reduce((s, a) => s + f(a), 0);
  const active = d.activity.filter((a) => a.reviews || a.practice || a.drills).length;
  const labels = days.map(short);
  const practised = sum((a) => a.practice);
  return (
    <Section title="Study: reviews and drills">
      {active ? (
        <div className="space-y-4">
          <div>
            <div className="text-sm mb-1 flex flex-wrap justify-between gap-x-3"><span>Answers per day</span><span className="text-[12px] text-ink-faint tabular-nums">{sum((a) => a.reviews + a.practice)} reviews · {sum((a) => a.drills)} drill answers · {active} of {d.days} days</span></div>
            <StudyBars unit="answers" labels={labels} reviews={d.activity.map((a) => a.reviews + a.practice)} drills={d.activity.map((a) => a.drills)} />
            <Axis days={days} />
          </div>
          <div>
            <div className="text-sm mb-1 flex flex-wrap justify-between gap-x-3"><span>Minutes per day</span><span className="text-[12px] text-ink-faint tabular-nums">{sum((a) => a.minutes)} min reviews · {sum((a) => a.drillMinutes)} min drills</span></div>
            <StudyBars unit="min" labels={labels} reviews={d.activity.map((a) => a.minutes)} drills={d.activity.map((a) => a.drillMinutes)} />
            <Axis days={days} />
          </div>
          <StudyLegend />
        </div>
      ) : <Empty>No reviews or drills in this period.</Empty>}
      <Caption>
        Reviews are your cards{practised > 0 && <> ({practised} of them under Practise or Weak spots, which don't change schedules)</>}. Drills are
        the exercises outside Review, such as kana speed drills, Basics and flash reading; <span title={TIME_NOTE} className="underline decoration-dotted">their time</span> includes
        pauses of up to 30 seconds between answers. Kansai-ben (it has its own progress page), mock exams, reading and listening aren't counted, and timed sessions cover these same
        minutes. Time is effort, not learning: a slow day can teach more than a fast one.
      </Caption>
    </Section>
  );
}

function StudySection({ d }: { d: Data }) {
  const totals = new Map<string, { planned: number; actual: number }>();
  for (const day of d.study.days) for (const [k, v] of Object.entries(day.subjects)) {
    const t = totals.get(k) ?? { planned: 0, actual: 0 };
    t.planned += v.planned; t.actual += v.actual;
    totals.set(k, t);
  }
  const rows = [...totals.entries()].filter(([, v]) => v.planned || v.actual).sort((a, b) => b[1].planned + b[1].actual - a[1].planned - a[1].actual);
  const max = Math.max(1, ...rows.flatMap(([, v]) => [v.planned, v.actual]));
  const sessions = d.study.days.reduce((s, x) => s + x.sessions, 0);
  return (
    <Section title="Study sessions: planned vs actual" right={<Link to="/planner" className="text-[12px] text-ink-faint hover:text-accent">Planner →</Link>}>
      {rows.length ? (
        <ul className="space-y-2.5">
          {rows.map(([subject, v]) => (
            <li key={subject} className="text-sm">
              <div className="flex justify-between gap-2">
                <span className="capitalize">{subject === "jlpt" ? "JLPT" : subject}</span>
                <span className="tabular-nums text-ink-soft">{v.actual}<span className="text-ink-faint"> / {v.planned} min planned</span></span>
              </div>
              <div className="mt-1 space-y-0.5" title={`${v.actual} min done, ${v.planned} min planned`}>
                <div className="h-1.5 rounded-sm bg-reading" style={{ width: `${(v.actual / max) * 100}%`, minWidth: v.actual ? 2 : 0 }} />
                <div className="h-1.5 rounded-sm border border-ink-faint/70" style={{ width: `${(v.planned / max) * 100}%`, minWidth: v.planned ? 2 : 0 }} />
              </div>
            </li>
          ))}
        </ul>
      ) : <Empty>No timed study sessions in this period.</Empty>}
      <Legend items={[{ label: "Done (timed sessions)", color: "var(--color-reading)" }, { label: "Planned", color: "transparent" }]} />
      <Caption>
        Minutes per subject over the last {d.days} days from the session timer ({sessions} session{sessions === 1 ? "" : "s"}). Days you
        didn't plan or start a session don't count as planned. Less than planned is information for the next plan, not a failure.
      </Caption>
    </Section>
  );
}

function LeechSection({ d }: { d: Data }) {
  return (
    <Section title="Struggling items">
      {d.leeches.length ? (
        <div className="space-y-4">
          {d.leeches.map((g) => (
            <div key={g.dimension}>
              <h3 className="text-[12px] font-medium text-ink-soft mb-1">{dimName(g.kind, g.label)}</h3>
              <ul className="divide-y divide-line">
                {g.items.map((it) => (
                  <li key={it.cardId} className="flex items-baseline gap-3 py-1.5">
                    <Link to={it.href} className="jp text-[16px] shrink-0 hover:text-accent">{it.text}</Link>
                    {it.reading && it.reading !== it.text && <span className="jp text-[12px] text-reading shrink-0">{it.reading}</span>}
                    <span className="text-[12px] text-ink-soft truncate flex-1 min-w-0">{it.gloss}</span>
                    <span className="text-[11px] tabular-nums text-ink-faint shrink-0" title={`${it.lapses} lapses (forgotten after graduating), ${it.agains} Again of ${it.reviews} reviews`}>
                      {it.lapses} lapse{it.lapses === 1 ? "" : "s"} · {it.agains}/{it.reviews} Again
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : <Empty>Nothing stands out yet: no card has been answered Again twice.</Empty>}
      <Caption>
        Cards answered Again at least twice, most lapses first (a lapse = forgotten after it had graduated). Per skill: a word can be
        easy to read and hard to remember. These are worth a mnemonic or a note on the item's page, or drilling from Review → Weak.
      </Caption>
    </Section>
  );
}

function DrillSection({ d }: { d: Data }) {
  return (
    <Section title="Drill accuracy">
      {d.drills.length ? (
        <div className="space-y-5">
          {d.drills.map((x) => (
            <div key={x.drill}>
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-medium capitalize">{DRILL_NAME[x.drill] ?? x.drill.replace(/[-_]/g, " ")}</span>
                <span className="tabular-nums text-ink-soft">{pct(x.rate)} <span className="text-ink-faint">of {x.n}</span></span>
              </div>
              <div className="mt-1.5">
                <Bars values={x.weekly.map((w) => w.rate)} days={x.weekly.map((w) => w.weekStart)} unit="%" max={1} faded={x.weekly.map((w) => w.n < 10)} color="var(--color-m-known)" height="h-12" />
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {x.keys.slice(0, 10).map((k) => (
                  <span key={k.key} className="rounded border border-line px-1.5 py-0.5 text-[12px] tabular-nums"
                    title={`${k.passed}/${k.n} correct overall; last 7 days ${k.recent.n ? `${k.recent.passed}/${k.recent.n}` : "none"}`}>
                    <span className="jp">{k.key}</span> <span className="text-ink-soft">{pct(k.rate)}</span> <span className="text-ink-faint">n={k.n}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : <Empty>No drill answers yet. Particle, conjugation and other drills show their accuracy here once you use them.</Empty>}
      <Caption>
        Share of correct answers in generated drills, per week (pale: fewer than 10 answers), and the weakest items first. Drill
        questions are freshly generated each time and don't use FSRS, so accuracy here says how you do on that pattern, not on any one card.
      </Caption>
    </Section>
  );
}

// ---------- FSRS parameters ----------

function Metric({ label, v }: { label: string; v?: { logLoss: number; rmse: number } }) {
  if (!v) return null;
  return (
    <tr className="border-t border-line">
      <td className="py-1 pr-3 text-ink-soft">{label}</td>
      <td className="py-1 pr-3 text-right tabular-nums">{v.logLoss.toFixed(4)}</td>
      <td className="py-1 text-right tabular-nums">{(v.rmse * 100).toFixed(2)}%</td>
    </tr>
  );
}

function FsrsSection() {
  const { data: f, error, reload } = useApi<Fsrs>("/progress/fsrs");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OptimizeResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); await reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const optimise = () => run(async () => setResult(await api<OptimizeResult>("/progress/optimize", { body: {} })));
  const reset = () => {
    if (!confirm("Go back to the default FSRS-6 parameters? Your fitted parameters stay on record; cards keep their current memory state.")) return;
    void run(async () => { await api("/progress/fsrs/reset", { body: {} }); setResult(null); });
  };
  const shown = result && result.status !== "insufficient" ? result.metrics : f?.active?.metrics ?? f?.lastAttempt?.metrics;
  return (
    <Section title="Scheduler parameters (FSRS)" className="mt-4">
      {error && <ErrorNote error={error} />}
      {!f ? <Loading /> : (
        <div className="grid gap-5 md:grid-cols-2 [&>*]:min-w-0">
          <div className="text-sm space-y-2">
            <p>
              <b className="font-medium">{f.source === "personal" ? "Personal parameters" : "Default parameters"}</b>
              <span className="text-ink-soft">
                {f.active
                  ? ` · fitted on ${f.active.reviews} reviews on ${new Date(f.active.createdAt).toLocaleDateString()}`
                  : ` · ${f.model} defaults, fitted by the FSRS project on many learners' reviews`}
              </span>
            </p>
            <p className="text-ink-soft">
              History usable for fitting: <span className="tabular-nums">{f.readiness.trainingReviews}</span> reviews after a gap of a day or more,
              on <span className="tabular-nums">{f.readiness.cards}</span> cards, over <span className="tabular-nums">{f.readiness.spanDays}</span> days.
              {!f.readiness.ready && <> Needed first: {f.readiness.missing.join("; ")}.</>}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {import.meta.env.VITE_TARGET === "mobile"
                ? <span className="text-xs text-ink-faint">Fitting runs in the desktop app; the result syncs to this phone.</span>
                : <Button variant="primary" disabled={busy} onClick={() => void optimise()}>{busy ? "Working…" : "Optimise from my reviews"}</Button>}
              {f.source === "personal" && <Button disabled={busy} onClick={reset}>Reset to default</Button>}
            </div>
            {result && (
              <p className={cx("rounded-md border px-3 py-2", result.status === "activated" ? "border-m-mature/50" : "border-line bg-paper")} role="status">
                {result.message}
              </p>
            )}
            {err && <p className="text-accent" role="alert">{err}</p>}
            {!result && f.lastAttempt?.metrics?.decision && (
              <p className="text-[12px] text-ink-faint">Last attempt ({new Date(f.lastAttempt.createdAt).toLocaleDateString()}): {f.lastAttempt.metrics.decision}</p>
            )}
          </div>
          <div className="text-sm min-w-0">
            {shown && (
              <table className="w-full text-[12px] mb-3">
                <thead>
                  <tr className="text-left text-[10.5px] uppercase tracking-wide text-ink-faint">
                    <th className="font-medium pb-1">How well each predicts your answers</th>
                    <th className="font-medium pb-1 text-right">Log loss</th>
                    <th className="font-medium pb-1 text-right">RMSE</th>
                  </tr>
                </thead>
                <tbody>
                  <Metric label={`Before (${shown.current.source})`} v={shown.current} />
                  {shown.current.source === "personal" && <Metric label="FSRS-6 defaults" v={shown.defaults} />}
                  <Metric label="Fitted, same reviews" v={shown.fitted} />
                  <Metric label="Fitted, predicting later reviews" v={shown.outOfSample} />
                </tbody>
              </table>
            )}
            <details>
              <summary className="cursor-pointer text-[12px] text-ink-soft">The {f.weights.length} weights in use</summary>
              <p className="mt-1 font-mono text-[11px] text-ink-soft break-all">{f.weights.map((w) => w.toFixed(4)).join(", ")}</p>
            </details>
          </div>
        </div>
      )}
      <Caption>
        FSRS predicts how likely you are to recall each card and schedules it for when that drops to 90%. Optimising fits its parameters
        to your own review history (needs at least {f?.thresholds.reviews ?? 400} reviews made a day or more after the card's previous
        review, over {f?.thresholds.days ?? 14}+ days and {f?.thresholds.cards ?? 50}+ cards). New parameters are only used if they predict your
        answers better than the current ones (lower log loss on the same reviews, no worse calibration/RMSE), and only if parameters
        fitted on your earlier reviews also predict your later ones better than the defaults do. Lower is better for both measures. Cards
        keep their memory state; only future reviews use the new parameters. Re-optimise every month or so.
      </Caption>
    </Section>
  );
}

const DRILL_NAME: Record<string, string> = {
  sounds: "Sound pairs", loanword: "Loanwords", verbpair: "Verb pairs", lookalike: "Look-alike kanji", kana_word: "Kana words", wordchoice: "Word choice", soundword: "Sound words",
  auto_lesson: "Car lessons", auto_word: "Workshop words", auto_tf: "Car exam questions", auto_pic: "Car exam pictures", auto_mock: "Car exam mocks",
  jft_vocab: "JFT words", jft_expr: "JFT conversation", jft_listen: "JFT listening", jft_read: "JFT reading", jft_mock: "JFT mocks",
  sayword: "Say the word", shadow: "Shadowing", pitch: "Pitch accent", speaking: "Shadow sentences", speech: "Speech",
};
