// Start screen: choose a level and sections, readiness for that level, and past tests.
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { Button, ErrorNote, Loading, Page, Section, cx } from "../../components/ui.tsx";
import { Disclaimer, OFFICIAL_SAMPLES, SECTIONS, pct, sectionInfo, type HistoryRow, type Readiness, type SectionId, type Status, type TestView } from "./shared.tsx";

const LEVELS = [5, 4, 3, 2, 1];
const COUNTS = [10, 20, 30, 50];

export function PracticeHome() {
  const [params, setParams] = useSearchParams();
  const level = Number(params.get("level") ?? 5);
  return (
    <Page title="JLPT practice">
      <Disclaimer className="mb-4" />
      <div className="flex gap-1 mb-4" role="group" aria-label="Level">
        {LEVELS.map((l) => (
          <button key={l} onClick={() => setParams({ level: String(l) })} aria-pressed={l === level}
            className={cx("px-3 h-8 rounded-full text-sm border", l === level ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-panel")}>
            N{l}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <StartForm level={level} />
        <ReadinessPanel level={level} />
        <History />
        <NotCovered />
      </div>
    </Page>
  );
}

function StartForm({ level }: { level: number }) {
  const nav = useNavigate();
  const [sections, setSections] = useState<SectionId[]>(["kanji_reading", "orthography", "context"]);
  const [count, setCount] = useState(20);
  const [timed, setTimed] = useState(false);
  const [minutes, setMinutes] = useState(15);
  const [weakFirst, setWeakFirst] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = (s: SectionId) => setSections((xs) => (xs.includes(s) ? xs.filter((x) => x !== s) : [...xs, s]));

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const t = await api<TestView>("/jlpt/tests", { body: { level, sections, count, timeLimit: timed ? minutes * 60 : null, weakFirst } });
      nav(`/practice/test/${t.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Section title={`New N${level} test`}>
      <fieldset className="space-y-1.5">
        <legend className="text-[12px] text-ink-faint mb-1.5">Sections (vocabulary and grammar question types)</legend>
        {SECTIONS.map((s) => (
          <label key={s.id} className="flex items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-paper cursor-pointer">
            <input type="checkbox" className="mt-1 accent-[var(--color-accent)]" checked={sections.includes(s.id)} onChange={() => toggle(s.id)} />
            <span className="min-w-0">
              <span className="text-sm font-medium">{s.label}</span>
              <span lang="ja" className="jp text-[12px] text-ink-faint ml-2">{s.jp}</span>
              {s.experimental && <span className="ml-2 text-[10px] uppercase tracking-wide rounded px-1 py-0.5 bg-m-learning/20 text-ink-soft">experimental</span>}
              <span className="block text-[12px] text-ink-soft">{s.blurb}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
        <label className="flex items-center gap-2">
          Questions
          <select value={count} onChange={(e) => setCount(Number(e.target.value))} className="h-8 rounded-md border border-line bg-panel px-2">
            {COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} className="accent-[var(--color-accent)]" />
          Timer
        </label>
        {timed && (
          <label className="flex items-center gap-2">
            <input type="number" min={1} max={240} value={minutes} onChange={(e) => setMinutes(Math.max(1, Number(e.target.value) || 1))}
              className="h-8 w-16 rounded-md border border-line bg-panel px-2 tabular-nums" aria-label="Minutes" />
            min
          </label>
        )}
        <label className="flex items-center gap-2" title="Words you are learning or recently failed come up more often">
          <input type="checkbox" checked={weakFirst} onChange={(e) => setWeakFirst(e.target.checked)} className="accent-[var(--color-accent)]" />
          Favour my weak words
        </label>
      </div>
      <ErrorNote error={error} />
      <div className="mt-4 flex items-center gap-3">
        <Button variant="primary" className="h-9 px-4" disabled={!sections.length || busy} onClick={start}>{busy ? "Building…" : "Start test"}</Button>
        <span className="text-[12px] text-ink-faint">Words come from the Waller N{level} list (unofficial); sentences from Tatoeba.</span>
      </div>
    </Section>
  );
}

const BAND_COLOR: Record<Readiness["band"], string> = {
  "not enough data": "var(--color-m-none)", building: "var(--color-m-learning)", approaching: "var(--color-m-young)", "likely ready": "var(--color-m-mature)",
};
const STATUS_COLOR: Record<Status, string> = {
  strong: "var(--color-m-mature)", ok: "var(--color-m-young)", weak: "var(--color-m-learning)", "no data": "var(--color-m-none)",
};

function ReadinessPanel({ level }: { level: number }) {
  const { data: r, error } = useApi<Readiness>(`/jlpt/readiness?level=${level}`);
  return (
    <Section title={`N${level} readiness`}>
      <ErrorNote error={error} />
      {!r ? <Loading /> : (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="size-3 rounded-full" style={{ background: BAND_COLOR[r.band] }} />
            <span className="text-base font-semibold">{r.band[0].toUpperCase() + r.band.slice(1)}</span>
          </div>
          <ul className="text-[13px] text-ink-soft list-disc pl-5 space-y-0.5">
            {r.reasons.map((x, i) => <li key={i}>{x}</li>)}
          </ul>
          <ul className="divide-y divide-line border-t border-line">
            {r.signals.map((s) => (
              <li key={s.key} className="py-2">
                <div className="flex items-center gap-2 text-sm">
                  <span className="size-2 rounded-full shrink-0" style={{ background: STATUS_COLOR[s.status] }} title={s.status} />
                  <span className="font-medium flex-1 min-w-0">{s.label}</span>
                  <span className="tabular-nums text-ink-soft">{s.value == null ? "—" : pct(s.value)}</span>
                  <span className="text-[11px] text-ink-faint w-14 text-right">{s.status}</span>
                </div>
                <p className="text-[12px] text-ink-faint mt-0.5 pl-4">{s.evidence}</p>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-ink-faint">{r.disclaimer}</p>
        </div>
      )}
    </Section>
  );
}

function History() {
  const { data, error } = useApi<HistoryRow[]>("/jlpt/history");
  return (
    <Section title="History">
      <ErrorNote error={error} />
      {!data ? <Loading /> : !data.length ? <p className="text-sm text-ink-faint">No practice tests yet.</p> : (
        <ul className="divide-y divide-line">
          {data.map((t) => (
            <li key={t.id}>
              <Link to={t.finishedAt ? `/practice/test/${t.id}/results` : `/practice/test/${t.id}`} className="flex items-center gap-3 py-2 hover:text-accent">
                <span className="text-sm font-semibold w-8">N{t.level}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] truncate">{t.sections.map((s) => sectionInfo(s).label).join(" · ")}</span>
                  <span className="block text-[11px] text-ink-faint">
                    {new Date(t.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {t.count} questions
                    {t.timeLimit ? ` · timed ${Math.round(t.timeLimit / 60)} min` : " · untimed"}
                  </span>
                </span>
                <span className="text-sm tabular-nums text-right">
                  {t.finishedAt ? pct(t.score) : <span className="text-[12px] text-m-learning">In progress {t.answered}/{t.count}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function NotCovered() {
  return (
    <Section title="Not covered here">
      <div className="text-[13px] text-ink-soft space-y-2 leading-relaxed">
        <p>
          <b className="text-ink">Reading comprehension (読解)</b> and <b className="text-ink">listening (聴解)</b> are not practised here: this app has no
          authentic exam-style passages or recorded audio, and it will not invent them.
        </p>
        <p>
          Use the official sample questions from the Japan Foundation / JEES for those sections:{" "}
          <a className="text-accent underline" href={OFFICIAL_SAMPLES} target="_blank" rel="noreferrer">JLPT sample questions (jlpt.jp)</a>.
        </p>
      </div>
    </Section>
  );
}
