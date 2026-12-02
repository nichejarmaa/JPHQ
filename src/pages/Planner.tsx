// Study planner: today's time blocks, weekday templates, a focused session timer and planned vs
// actual time. A flexible plan, not a checklist: no streaks, no penalties, no nagging.
// The timer state lives on the server (computed from timestamps), so reloads lose nothing.
import { Link } from "react-router-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api.ts";
import { Button, ErrorNote, Loading, Page, Section, cx } from "../components/ui.tsx";
import type { Block, Plan, SessionView, Subject, Template } from "../../server/study.ts";
import type { ExportResult, ImportResult } from "../../server/vault.ts";

const SUBJECTS: Record<Subject, { label: string; jp: string; to?: string }> = {
  kanji: { label: "Kanji", jp: "漢字", to: "/kanji" },
  vocabulary: { label: "Vocabulary", jp: "単語", to: "/review?kind=vocab" },
  grammar: { label: "Grammar", jp: "文法", to: "/grammar" },
  listening: { label: "Listening", jp: "聴解", to: "/listen" },
  reading: { label: "Reading", jp: "読書", to: "/reader" },
  immersion: { label: "Immersion", jp: "多読多聴" },
  jlpt: { label: "JLPT practice", jp: "模試", to: "/practice" },
  review: { label: "Review (SRS)", jp: "復習", to: "/review" },
  custom: { label: "Custom", jp: "他" },
};
const SUBJECT_KEYS = Object.keys(SUBJECTS) as Subject[];
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const blockName = (b: { subject: Subject; label?: string }) => (b.subject === "custom" ? b.label || "Custom" : SUBJECTS[b.subject].label);
const sumMinutes = (blocks: { minutes: number }[]) => blocks.reduce((s, b) => s + b.minutes, 0);
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
const hm = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ""}`);
const clock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s % 60).padStart(2, "0")}`;
};
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayLabel = (day: string, today: string) => {
  const diff = Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  const name = new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  return diff === 0 ? `Today · ${name}` : diff === 1 ? `Tomorrow · ${name}` : diff === -1 ? `Yesterday · ${name}` : name;
};

interface Stats {
  today: string;
  days: { day: string; planned: number; actual: number; sessions: number; subjects: Record<string, { planned: number; actual: number }> }[];
  week: Record<string, { planned: number; actual: number }>;
}

function notify(title: string, body: string) {
  try {
    if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body, icon: "/icon.svg", tag: "jhq-study" });
  } catch { /* some mobile browsers only allow notifications from a service worker */ }
}

export function Planner() {
  const [today, setToday] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [session, setSession] = useState<SessionView | null>(null);
  const [finished, setFinished] = useState<SessionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statsKey, setStatsKey] = useState(0);
  const [planKey, setPlanKey] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const [{ day: t }, { session: s }] = await Promise.all([
          api<{ day: string }>("/study/today"), api<{ session: SessionView | null }>("/study/session/current"),
        ]);
        setToday(t); setDay(t); setSession(s);
      } catch (e) { setError((e as Error).message); }
    })();
  }, []);

  const onSession = useCallback((s: SessionView | null) => {
    if (s && s.status !== "ended") setSession(s);
    else {
      if (s) setFinished(s);
      setSession(null);
      setStatsKey((k) => k + 1);
    }
  }, []);

  if (error) return <ErrorNote error={error} />;
  if (!today || !day) return <Loading />;
  if (session) return <SessionScreen session={session} onChange={onSession} onError={setError} />;

  return (
    <Page title="Study plan">
      {finished && <FinishedNote s={finished} onClose={() => setFinished(null)} />}
      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <DayPlan key={`${day}-${planKey}`} day={day} today={today} setDay={setDay} onStarted={onSession} />
        <div className="space-y-4 min-w-0">
          <Templates onChange={() => setPlanKey((k) => k + 1)} />
          {/* The Markdown vault is a folder on the desktop; the phone's notes reach it through sync. */}
          {!(import.meta.env.VITE_TARGET === "mobile") && <VaultSection />}
        </div>
        <WeekView key={statsKey} />
      </div>
    </Page>
  );
}

// ---------------- Day plan ----------------

function DayPlan({ day, today, setDay, onStarted }: { day: string; today: string; setDay: (d: string) => void; onStarted: (s: SessionView) => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"idle" | "pending" | "saved">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Block[] | null>(null);

  const load = useCallback(async () => {
    try { setPlan(await api<Plan>(`/study/plan/${day}`)); setError(null); } catch (e) { setError((e as Error).message); }
  }, [day]);
  useEffect(() => { void load(); }, [load]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const blocks = pending.current;
    if (!blocks) return;
    pending.current = null;
    try {
      const p = await api<Plan>(`/study/plan/${day}`, { method: "PUT", body: { blocks } });
      // Keep the local blocks (the user may have edited again meanwhile); take only the metadata.
      setPlan((cur) => (cur ? { ...cur, source: p.source, origin: p.origin, template: p.template } : p));
      setSaving(pending.current ? "pending" : "saved");
    } catch (e) { setError((e as Error).message); }
  }, [day]);
  useEffect(() => () => { void flush(); }, [flush]);

  const edit = (blocks: Block[]) => {
    setPlan((p) => p && { ...p, blocks, totalMinutes: sumMinutes(blocks), source: "plan" });
    pending.current = blocks;
    setSaving("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 600);
  };

  const reset = async () => { pending.current = null; setPlan(await api<Plan>(`/study/plan/${day}`, { method: "DELETE" })); setSaving("idle"); };
  const start = async () => {
    try {
      await flush();
      onStarted((await api<{ session: SessionView }>("/study/session/start", { body: { day } })).session);
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <Section
      title="Plan"
      className="lg:col-span-2"
      right={<span className="text-[11px] text-ink-faint">{saving === "pending" ? "Saving…" : saving === "saved" ? "Saved" : ""}</span>}
    >
      <div className="flex items-center gap-1 mb-3">
        <Button variant="ghost" className="px-2" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}>‹</Button>
        <span className="text-sm font-medium flex-1 text-center truncate">{dayLabel(day, today)}</span>
        <Button variant="ghost" className="px-2" aria-label="Next day" onClick={() => setDay(addDays(day, 1))}>›</Button>
        {day !== today && <Button variant="ghost" className="text-xs px-2" onClick={() => setDay(today)}>Today</Button>}
      </div>
      <ErrorNote error={error} />
      {!plan ? <Loading /> : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[12px] text-ink-soft">
            <span>
              {plan.source === "template" && <>From template <b className="font-medium text-ink">{plan.template?.name}</b> · edits apply to this day only</>}
              {plan.source === "plan" && <>Custom plan for this day{plan.origin === "mcp" ? " (set by an assistant)" : ""}</>}
              {plan.source === "empty" && <>Nothing planned. Add a block, or give this weekday a template.</>}
            </span>
            {plan.source === "plan" && <button className="underline hover:text-ink" onClick={() => void reset()}>Reset to template</button>}
          </div>

          <BlockList blocks={plan.blocks} onChange={edit} />

          <div className="mt-4 flex flex-wrap items-center gap-3 justify-between">
            <span className="text-sm text-ink-soft">Total <b className="text-ink tabular-nums">{hm(plan.totalMinutes)}</b></span>
            <Button variant="primary" className="h-10 px-5" disabled={!plan.blocks.length} onClick={() => void start()}>Start session</Button>
          </div>

          {plan.blocks.length > 0 && <FitControl plan={plan} onFit={async (totalMinutes, prioritize) => {
            await flush();
            setPlan(await api<Plan>(`/study/plan/${day}/scale`, { body: { totalMinutes, prioritize } }));
          }} />}
        </>
      )}
    </Section>
  );
}

function FitControl({ plan, onFit }: { plan: Plan; onFit: (total: number, prioritize: Subject[]) => Promise<void> }) {
  const [total, setTotal] = useState(Math.max(15, Math.round((plan.totalMinutes * 0.6) / 5) * 5));
  const [keep, setKeep] = useState<Subject[]>([]);
  const [busy, setBusy] = useState(false);
  const present = [...new Set(plan.blocks.map((b) => b.subject))];
  return (
    <details className="mt-4 rounded-md border border-line px-3 py-2 text-sm">
      <summary className="cursor-pointer text-ink-soft">Short on time? Fit this day to…</summary>
      <div className="mt-3 space-y-3">
        <label className="flex items-center gap-2">
          <input type="number" min={5} max={1440} step={5} value={total} onChange={(e) => setTotal(Number(e.target.value))}
            className="w-20 h-8 rounded-md border border-line bg-panel px-2 tabular-nums" aria-label="Target minutes" />
          minutes in total
        </label>
        <div>
          <p className="text-[12px] text-ink-faint mb-1.5">Keep these whole (the rest shrink proportionally):</p>
          <div className="flex flex-wrap gap-1.5">
            {present.map((s) => (
              <button key={s} onClick={() => setKeep((k) => (k.includes(s) ? k.filter((x) => x !== s) : [...k, s]))}
                className={cx("h-7 px-2.5 rounded-full border text-xs", keep.includes(s) ? "border-ink bg-ink text-panel" : "border-line hover:bg-paper")}
                aria-pressed={keep.includes(s)}>
                {SUBJECTS[s].label}
              </button>
            ))}
          </div>
        </div>
        <Button disabled={busy || !total} onClick={async () => { setBusy(true); try { await onFit(total, keep); } finally { setBusy(false); } }}>
          Fit to {hm(total)}
        </Button>
      </div>
    </details>
  );
}

// Editable list of blocks: reorder with ↑/↓, subject, minutes stepper, note, remove, add.
function BlockList({ blocks, onChange, startIndex = 0 }: { blocks: Block[]; onChange: (b: Block[]) => void; startIndex?: number }) {
  const set = (i: number, patch: Partial<Block>) => onChange(blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const move = (i: number, d: number) => {
    const next = [...blocks];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div>
      <ol className="space-y-2">
        {blocks.map((b, i) => (
          <li key={b.id} className="rounded-md border border-line bg-panel px-2 py-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
              <span className="w-5 text-center text-[11px] text-ink-faint tabular-nums">{startIndex + i + 1}</span>
              <select value={b.subject} onChange={(e) => set(i, { subject: e.target.value as Subject })} aria-label="Subject"
                className="h-8 rounded-md border border-line bg-panel px-1.5 text-sm min-w-[8rem] flex-1 sm:flex-none sm:w-36">
                {SUBJECT_KEYS.map((s) => <option key={s} value={s}>{SUBJECTS[s].label}</option>)}
              </select>
              {b.subject === "custom" && (
                <input value={b.label ?? ""} placeholder="Name" maxLength={60} onChange={(e) => set(i, { label: e.target.value })} aria-label="Custom block name"
                  className="h-8 rounded-md border border-line bg-panel px-2 text-sm min-w-[6rem] flex-1 sm:flex-none sm:w-32" />
              )}
              <div className="flex items-center gap-2 ml-auto">
                <Stepper value={b.minutes} onChange={(m) => set(i, { minutes: m })} />
                <div className="flex">
                  <Button variant="ghost" className="px-2" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</Button>
                  <Button variant="ghost" className="px-2" aria-label="Move down" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>↓</Button>
                  <Button variant="ghost" className="px-2" aria-label={`Remove ${blockName(b)}`} onClick={() => onChange(blocks.filter((_, j) => j !== i))}>×</Button>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 mt-1.5 pl-7">
              <input value={b.note ?? ""} placeholder="Note (optional)" maxLength={500} onChange={(e) => set(i, { note: e.target.value })} aria-label="Note"
                className="h-7 flex-1 min-w-0 bg-transparent text-[13px] text-ink-soft placeholder:text-ink-faint/70 outline-none border-b border-transparent focus:border-line" />
              {SUBJECTS[b.subject].to && <Link to={SUBJECTS[b.subject].to!} className="text-[12px] text-ink-faint hover:text-accent shrink-0">Open →</Link>}
            </div>
          </li>
        ))}
      </ol>
      <Button className="mt-2" onClick={() => onChange([...blocks, { id: newId(), subject: "vocabulary", minutes: 15 }])}>+ Add block</Button>
    </div>
  );
}

function Stepper({ value, onChange, step = 5 }: { value: number; onChange: (n: number) => void; step?: number }) {
  return (
    <div className="flex items-center rounded-md border border-line">
      <button className="h-8 w-8 text-ink-soft hover:bg-paper rounded-l-md disabled:opacity-40" aria-label={`${step} minutes less`} disabled={value <= step}
        onClick={() => onChange(Math.max(step, value - step))}>−</button>
      <span className="w-14 text-center text-sm tabular-nums">{value} min</span>
      <button className="h-8 w-8 text-ink-soft hover:bg-paper rounded-r-md" aria-label={`${step} minutes more`} onClick={() => onChange(Math.min(600, value + step))}>+</button>
    </div>
  );
}

// ---------------- Templates ----------------

function Templates({ onChange }: { onChange: () => void }) {
  const [list, setList] = useState<Template[] | null>(null);
  const [editing, setEditing] = useState<Partial<Template> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { setList(await api<Template[]>("/study/templates")); }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!editing) return;
    try {
      const body = { name: editing.name ?? "", weekdays: editing.weekdays ?? [], blocks: editing.blocks ?? [] };
      await api(editing.id ? `/study/templates/${editing.id}` : "/study/templates", { method: editing.id ? "PUT" : "POST", body });
      setEditing(null); setError(null);
      await load(); onChange();
    } catch (e) { setError((e as Error).message); }
  };
  const remove = async (id: number) => {
    if (!confirm("Delete this template? Days that used it will have no plan unless another template covers them.")) return;
    await api(`/study/templates/${id}`, { method: "DELETE" });
    setEditing(null); await load(); onChange();
  };

  return (
    <Section title="Templates" right={!editing && <Button className="h-7 px-2 text-xs" onClick={() => setEditing({ name: "", weekdays: [], blocks: [] })}>New</Button>}>
      <ErrorNote error={error} />
      {!list ? <Loading /> : editing ? (
        <div className="space-y-3">
          <input value={editing.name ?? ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Template name" maxLength={60} aria-label="Template name"
            className="w-full h-9 rounded-md border border-line bg-panel px-2 text-sm" />
          <div>
            <p className="text-[12px] text-ink-faint mb-1.5">Used on (a day belongs to one template):</p>
            <WeekdayChips value={editing.weekdays ?? []} onChange={(weekdays) => setEditing({ ...editing, weekdays })} />
          </div>
          <BlockList blocks={editing.blocks ?? []} onChange={(blocks) => setEditing({ ...editing, blocks })} />
          <p className="text-sm text-ink-soft">Total <b className="text-ink">{hm(sumMinutes(editing.blocks ?? []))}</b></p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void save()}>Save template</Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            {editing.id && <Button variant="ghost" className="ml-auto" onClick={() => void remove(editing.id!)}>Delete</Button>}
          </div>
        </div>
      ) : list.length ? (
        <ul className="divide-y divide-line -my-1">
          {list.map((t) => (
            <li key={t.id} className="py-2 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{t.name}</p>
                <p className="text-[12px] text-ink-faint truncate">{hm(sumMinutes(t.blocks))} · {t.blocks.map(blockName).join(", ") || "no blocks"}</p>
                <div className="mt-1"><WeekdayChips value={t.weekdays} /></div>
              </div>
              <Button className="h-7 px-2 text-xs" onClick={() => setEditing(structuredClone(t))}>Edit</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-ink-faint">No templates. Days without a template start empty.</p>}
    </Section>
  );
}

function WeekdayChips({ value, onChange }: { value: number[]; onChange?: (v: number[]) => void }) {
  return (
    <div className="flex gap-1" role={onChange ? "group" : undefined} aria-label="Weekdays">
      {WEEKDAYS.map((d, i) => {
        const on = value.includes(i);
        const cls = cx("size-7 rounded-full text-[11px] font-medium border", on ? "border-ink bg-ink text-panel" : "border-line text-ink-faint");
        return onChange ? (
          <button key={i} className={cx(cls, "hover:border-ink-faint")} aria-pressed={on} aria-label={WEEKDAY_NAMES[i]} title={WEEKDAY_NAMES[i]}
            onClick={() => onChange(on ? value.filter((x) => x !== i) : [...value, i].sort())}>{d}</button>
        ) : <span key={i} className={cx(cls, "inline-flex items-center justify-center size-5 text-[10px]")} title={WEEKDAY_NAMES[i]}>{d}</span>;
      })}
    </div>
  );
}

// ---------------- Session ----------------

function useServerNow(session: SessionView) {
  const offset = useRef(session.now - Date.now());
  useEffect(() => { offset.current = session.now - Date.now(); }, [session]);
  const [now, setNow] = useState(() => Date.now() + offset.current);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset.current), 500);
    return () => clearInterval(t);
  }, []);
  return now;
}

function SessionScreen({ session, onChange, onError }: { session: SessionView; onChange: (s: SessionView | null) => void; onError: (e: string) => void }) {
  const now = useServerNow(session);
  const [busy, setBusy] = useState(false);
  const [perm, setPerm] = useState(() => ("Notification" in window ? Notification.permission : "unsupported"));
  const settling = useRef(0);

  const cur = session.current != null ? session.blocks[session.current] : null;
  const live = (b: SessionView["blocks"][number]) => b.actualSeconds + (b.runningSince ? Math.max(0, now - b.runningSince) / 1000 : 0);
  const remaining = cur ? cur.plannedSeconds - live(cur) : 0;
  const running = session.status === "running";
  const upcoming = session.current != null ? session.blocks.slice(session.current + 1) : [];
  const finishedBlocks = session.blocks.filter((b) => b.status !== "pending");
  const waiting = !running && cur && cur.actualSeconds === 0 && finishedBlocks.length > 0;

  const act = async (path: string, body?: unknown, method?: string) => {
    setBusy(true);
    try { onChange((await api<{ session: SessionView }>(`/study/session/${path}`, { method: method ?? "POST", body })).session); }
    catch (e) { onError((e as Error).message); }
    finally { setBusy(false); }
  };

  // When the running block's time is up, let the server settle it and say so (only if allowed).
  useEffect(() => {
    if (!running || !cur || remaining > 0 || Date.now() - settling.current < 3000) return;
    settling.current = Date.now();
    const ended = cur;
    void api<{ session: SessionView | null }>("/study/session/current").then(({ session: s }) => {
      if (s && s.blocks.find((b) => b.id === ended.id)?.status === "pending") { onChange(s); return; } // clocks disagree; try again shortly
      const next = s?.current != null ? s.blocks[s.current] : null;
      notify(`${blockName(ended)} done`, s ? (next ? `Next: ${blockName(next)} · ${Math.round(next.plannedSeconds / 60)} min` : "") : "That was the last block. Nice work.");
      onChange(s ?? { ...session, status: "ended", current: null, endedAt: Date.now(), blocks: session.blocks.map((b) => (b.id === ended.id ? { ...b, status: "done", actualSeconds: b.plannedSeconds, runningSince: null } : b)) });
    }).catch(() => { /* offline: the server settles it on the next request */ });
  }, [running, cur, remaining, session, onChange]);

  // Remaining time in the tab title while a block runs.
  useEffect(() => {
    const before = document.title;
    return () => { document.title = before; };
  }, []);
  useEffect(() => {
    if (cur) document.title = `${running ? clock(remaining) : "Paused"} · ${blockName(cur)} · Japanese HQ`;
  }, [cur, running, remaining]);

  const editUpcoming = (blocks: Block[]) => {
    if (!cur) return;
    const toBlock = (b: SessionView["blocks"][number]): Block => ({ id: b.id, subject: b.subject, minutes: Math.max(1, Math.round(b.plannedSeconds / 60)), label: b.label, note: b.note });
    void act("blocks", { blocks: [toBlock(cur), ...blocks] }, "PUT");
  };
  const upcomingBlocks: Block[] = upcoming.map((b) => ({ id: b.id, subject: b.subject, minutes: Math.round(b.plannedSeconds / 60), label: b.label, note: b.note }));
  const pct = cur ? Math.min(100, (live(cur) / cur.plannedSeconds) * 100) : 100;
  const doneMin = Math.round(session.blocks.reduce((s, b) => s + live(b), 0) / 60);
  const planMin = Math.round(session.blocks.reduce((s, b) => s + b.plannedSeconds, 0) / 60);

  return (
    <Page title="Study session" actions={<Button disabled={busy} onClick={() => void act("end")}>End session</Button>}>
      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <section className="lg:col-span-2 rounded-lg border border-line bg-panel p-5 sm:p-8 text-center">
          {cur ? (
            <>
              <p className="text-[12px] uppercase tracking-wide text-ink-faint">
                Block {session.current! + 1} of {session.blocks.length}{waiting ? " · ready when you are" : !running ? " · paused" : ""}
              </p>
              <h2 className="mt-1 text-2xl font-semibold">
                {blockName(cur)} <span className="jp text-base text-ink-faint font-normal">{SUBJECTS[cur.subject].jp}</span>
              </h2>
              {cur.note && <p className="mt-1 text-sm text-ink-soft">{cur.note}</p>}
              <p className={cx("my-5 font-semibold tabular-nums leading-none text-[64px] sm:text-[88px]", !running && "text-ink-faint")} aria-live="off" role="timer">
                {clock(remaining)}
              </p>
              <div className="mx-auto max-w-md h-1.5 rounded-full bg-line overflow-hidden">
                <div className="h-full bg-ink-soft transition-[width] duration-500" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-2 text-[12px] text-ink-faint tabular-nums">{clock(live(cur))} of {Math.round(cur.plannedSeconds / 60)} min</p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                <Button className="h-10 w-14" disabled={busy || cur.plannedSeconds <= 60} onClick={() => void act("adjust", { deltaMinutes: -5 })} aria-label="5 minutes less">−5</Button>
                {running
                  ? <Button className="h-10 px-6" disabled={busy} onClick={() => void act("pause")}>Pause</Button>
                  : <Button variant="primary" className="h-10 px-6" disabled={busy} onClick={() => void act("resume")}>{waiting ? "Start" : "Resume"}</Button>}
                <Button className="h-10 w-14" disabled={busy} onClick={() => void act("adjust", { deltaMinutes: 5 })} aria-label="5 minutes more">+5</Button>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <Button variant="ghost" disabled={busy} onClick={() => void act("next")}>Done with this block</Button>
                <Button variant="ghost" disabled={busy} onClick={() => void act("skip")}>Skip</Button>
                {SUBJECTS[cur.subject].to && <Link to={SUBJECTS[cur.subject].to!} className="text-sm text-accent hover:underline px-2">Open {SUBJECTS[cur.subject].label} →</Link>}
              </div>
              {perm === "default" && (
                <button className="mt-6 text-[12px] text-ink-faint underline hover:text-ink"
                  onClick={async () => setPerm(await Notification.requestPermission())}>
                  Notify me when a block ends
                </button>
              )}
            </>
          ) : <p className="text-sm text-ink-faint">No blocks left.</p>}
        </section>

        <div className="space-y-4 min-w-0">
          <Section title="Up next" right={<span className="text-[11px] text-ink-faint tabular-nums">{doneMin} / {planMin} min</span>}>
            <BlockList blocks={upcomingBlocks} onChange={editUpcoming} startIndex={(session.current ?? 0) + 1} />
          </Section>
          {finishedBlocks.length > 0 && (
            <Section title="Done">
              <ul className="space-y-1.5 text-sm">
                {finishedBlocks.map((b) => (
                  <li key={b.id} className="flex items-baseline gap-2">
                    <span className="flex-1 truncate">{blockName(b)}</span>
                    {b.status === "skipped" && <span className="text-[11px] text-ink-faint">skipped</span>}
                    <span className="tabular-nums text-ink-soft">{Math.round(b.actualSeconds / 60)}<span className="text-ink-faint"> / {Math.round(b.plannedSeconds / 60)} min</span></span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </Page>
  );
}

function FinishedNote({ s, onClose }: { s: SessionView; onClose: () => void }) {
  const actual = Math.round(s.blocks.reduce((t, b) => t + b.actualSeconds, 0) / 60);
  const planned = Math.round(s.blocks.reduce((t, b) => t + b.plannedSeconds, 0) / 60);
  return (
    <div className="mb-4 flex items-center gap-3 rounded-lg border border-line bg-panel px-4 py-3 text-sm">
      <p className="flex-1">Session finished: <b>{hm(actual)}</b> studied <span className="text-ink-faint">(planned {hm(planned)})</span>.</p>
      <Button variant="ghost" className="px-2" aria-label="Dismiss" onClick={onClose}>×</Button>
    </div>
  );
}

// ---------------- Week view ----------------

function WeekView() {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => { void api<Stats>("/study/stats?days=14").then(setStats); }, []);
  if (!stats) return null;
  const max = Math.max(1, ...stats.days.flatMap((d) => [d.planned, d.actual]));
  const week = Object.entries(stats.week).filter(([, v]) => v.planned || v.actual).sort((a, b) => b[1].planned - a[1].planned);
  const weekMax = Math.max(1, ...week.flatMap(([, v]) => [v.planned, v.actual]));
  return (
    <Section title="Planned vs actual, last 14 days" className="lg:col-span-3">
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <div className="flex items-end gap-1 h-28" role="img"
            aria-label={stats.days.map((d) => `${d.day}: planned ${d.planned} min, studied ${d.actual} min`).join("; ")}>
            {stats.days.map((d) => (
              <div key={d.day} className="flex-1 flex items-end justify-center gap-px h-full" title={`${d.day}: planned ${d.planned} min · studied ${d.actual} min`}>
                <div className="w-1/2 rounded-t-sm bg-ink-faint/35" style={{ height: `${(d.planned / max) * 100}%` }} />
                <div className="w-1/2 rounded-t-sm bg-ink-soft" style={{ height: `${(d.actual / max) * 100}%`, minHeight: d.actual ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="flex gap-1 mt-1">
            {stats.days.map((d) => (
              <span key={d.day} className={cx("flex-1 text-center text-[10px] truncate", d.day === stats.today ? "text-ink font-medium" : "text-ink-faint")}>
                {new Date(`${d.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "narrow", timeZone: "UTC" })}
              </span>
            ))}
          </div>
          <div className="flex gap-4 mt-2 text-[11px] text-ink-faint">
            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-ink-faint/35" />Planned</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-ink-soft" />Studied (session timer)</span>
          </div>
        </div>
        <div>
          <p className="text-[12px] text-ink-faint mb-2">Last 7 days by subject (minutes)</p>
          {week.length ? (
            <ul className="space-y-2">
              {week.map(([s, v]) => (
                <li key={s} className="text-sm">
                  <div className="flex justify-between">
                    <span>{SUBJECTS[s as Subject]?.label ?? s}</span>
                    <span className="tabular-nums text-ink-soft">{v.actual}<span className="text-ink-faint"> / {v.planned}</span></span>
                  </div>
                  <div className="relative mt-1 h-1.5 rounded-full bg-paper overflow-hidden">
                    <div className="absolute inset-y-0 left-0 bg-ink-faint/35" style={{ width: `${(v.planned / weekMax) * 100}%` }} />
                    <div className="absolute inset-y-0 left-0 bg-ink-soft" style={{ width: `${(v.actual / weekMax) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-ink-faint">Nothing planned yet.</p>}
        </div>
      </div>
    </Section>
  );
}

// ---------------- Markdown vault ----------------

function VaultSection() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (what: "export" | "sync") => {
    setBusy(true); setMsg(null);
    try {
      if (what === "export") {
        const r = await api<ExportResult>("/study/vault/export", { method: "POST" });
        setMsg(`${r.written} files written, ${r.unchanged} unchanged${r.skipped.length ? `, ${r.skipped.length} edited notes kept (use Sync)` : ""}. Folder: ${r.dir}`);
      } else {
        const r = await api<{ dir: string; imported: ImportResult; exported: ExportResult }>("/study/vault/sync", { method: "POST" });
        const c = r.imported.conflicts;
        setMsg(`${r.imported.updated.length} notes brought in from the vault, ${r.exported.written} files written.` +
          (c.length ? ` ${c.length} conflict${c.length > 1 ? "s" : ""}: the app's note was kept, yours saved as ${c.map((x) => x.conflictFile).join(", ")}.` : "") +
          ` Folder: ${r.dir}`);
      }
    } catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Section title="Markdown vault">
      <p className="text-[12px] text-ink-soft mb-3">
        Writes your words, kanji and grammar as Obsidian-style notes. Edits to a note's <b>## Notes</b> section come back with Sync; reviews never do.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void run("export")}>Export</Button>
        <Button disabled={busy} onClick={() => void run("sync")}>Sync notes</Button>
      </div>
      {msg && <p className="mt-3 text-[12px] text-ink-soft break-all">{msg}</p>}
    </Section>
  );
}
