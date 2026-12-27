// Results: raw score per section and a review of every question with a sourced explanation.
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { Button, ErrorNote, Loading, Page, Section, cx } from "../../components/ui.tsx";
import { Disclaimer, PassageView, RepeatsNote, ScoreBar, Sentence, pct, sectionInfo, type MockScore, type ReviewQuestion, type TestView } from "./shared.tsx";

export function Results() {
  const { id = "" } = useParams();
  const { data: t, error } = useApi<TestView>(`/jlpt/tests/${id}`);
  const [onlyWrong, setOnlyWrong] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!t || String(t.id) !== id) return <Loading />;
  if (!t.finishedAt) return <Navigate to={`/practice/test/${t.id}`} replace />;
  const qs = t.questions as ReviewQuestion[];
  const correct = qs.filter((q) => q.correct).length;
  const shown = qs.filter((q) => !onlyWrong || !q.correct);
  const took = t.finishedAt - t.startedAt;
  const official = (t as TestView & { official?: { jp: string } }).official;

  return (
    <Page title={`N${t.level} ${official ? "official workbook" : t.mock ? "mock exam" : "practice"} results`} actions={<Link to={`/practice?level=${t.level}`}><Button>Back to practice</Button></Link>}>
      {official
        ? <p className="rounded-md border border-line bg-panel px-3 py-2 text-[12px] text-ink-soft mb-4"><span lang="ja" className="jp">{official.jp}</span>. {t.disclaimer}</p>
        : <Disclaimer className="mb-4" mock={!!t.mock} />}
      {!official && <RepeatsNote r={t.repeats} done className="mb-4" />}
      {t.mockScore && <MockScorePanel s={t.mockScore} level={t.level} />}
      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Section title="Raw score">
          <p className="text-3xl font-semibold tabular-nums">{correct}<span className="text-ink-faint text-xl"> / {qs.length}</span></p>
          <p className="text-sm text-ink-soft mt-1">{pct(t.score)} correct (raw percentage)</p>
          <p className="text-[12px] text-ink-faint mt-2">
            {new Date(t.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {Math.max(1, Math.round(took / 60000))} min
            {t.timeLimit ? ` of ${Math.round(t.timeLimit / 60)} min limit` : " · untimed"}
          </p>
        </Section>
        <Section title="By section" className="lg:col-span-2">
          <table className="w-full text-sm">
            <tbody>
              {(t.scores ?? []).map((s) => (
                <tr key={s.section} className="border-b border-line last:border-0">
                  <td className="py-2 pr-3">
                    {s.label} <span lang="ja" className="jp text-[12px] text-ink-faint whitespace-nowrap">{s.jp}</span>
                    {s.experimental && <span className="ml-2 text-[10px] uppercase tracking-wide rounded px-1 py-0.5 bg-m-learning/20 text-ink-soft">experimental</span>}
                  </td>
                  <td className="py-2 pr-3 w-[35%]"><ScoreBar value={s.pct} /></td>
                  <td className="py-2 text-right tabular-nums whitespace-nowrap">{s.correct}/{s.total} <span className="text-ink-faint">· {pct(s.pct)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {t.notes.length > 0 && <ul className="mt-2 text-[12px] text-ink-faint list-disc pl-5">{t.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        </Section>
      </div>

      <div className="flex items-center justify-between mt-6 mb-2">
        <h2 className="text-[13px] font-semibold tracking-wide text-ink-soft uppercase">Review</h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyWrong} onChange={(e) => setOnlyWrong(e.target.checked)} className="accent-[var(--color-accent)]" />
          Only mistakes
        </label>
      </div>
      <ol className="space-y-3">
        {shown.map((q) => <ReviewItem key={q.id} q={q} n={qs.indexOf(q) + 1} />)}
      </ol>
      {!shown.length && <p className="text-sm text-ink-faint">No mistakes.</p>}
    </Page>
  );
}

// Mock exams: the official scoring sections with a rough estimate on the official scale.
function MockScorePanel({ s, level }: { s: MockScore; level: number }) {
  return (
    <Section title="Estimated score (official scale)" className="mb-4">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 mb-3">
        <p className="text-3xl font-semibold tabular-nums">{s.total}<span className="text-ink-faint text-xl"> / {s.max}</span></p>
        <p className={cx("text-sm font-medium", s.passed ? "text-m-mature" : "text-accent")}>
          {s.passed ? "Above" : "Below"} the N{level} pass mark ({s.pass}){!s.passed && s.total >= s.pass ? " · a section is under its minimum" : ""}
        </p>
      </div>
      <table className="w-full text-sm">
        <tbody>
          {s.sections.map((x) => (
            <tr key={x.key} className="border-b border-line last:border-0">
              <td className="py-2 pr-3">{x.label} <span lang="ja" className="jp text-[12px] text-ink-faint">{x.jp}</span></td>
              <td className="py-2 pr-3 tabular-nums text-ink-soft whitespace-nowrap">{x.correct}/{x.total} correct</td>
              <td className={cx("py-2 text-right tabular-nums whitespace-nowrap", x.meetsMinimum ? "" : "text-accent")}>
                ≈ {x.estimate ?? "—"} / {x.max} <span className="text-ink-faint text-[12px]">(minimum {x.min})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-ink-faint">
        Raw score per section mapped linearly onto the official range. The real JLPT uses equated scaled scores (item response theory),
        so the same number right can score differently: treat this as a rough guide. Pass marks and sectional minimums: jlpt.jp.
      </p>
    </Section>
  );
}

function ReviewItem({ q, n }: { q: ReviewQuestion; n: number }) {
  const info = sectionInfo(q.section);
  const e = q.explain;
  const [added, setAdded] = useState<string | null>(null);
  const add = async () => {
    if (q.ref.kind !== "vocab") return;
    try {
      await api("/items", { body: { kind: "vocab", ref: String(q.ref.id) } });
      setAdded("Added to study");
    } catch (err) {
      setAdded((err as Error).message);
    }
  };
  return (
    <li className={cx("rounded-lg border bg-panel p-4", q.correct ? "border-line" : "border-accent/40")}>
      <div className="flex flex-wrap items-center gap-2 mb-2 text-[12px]">
        <span className="tabular-nums font-semibold">{n}.</span>
        <span className="uppercase tracking-wide text-ink-soft font-semibold">{info.label}</span>
        <span lang="ja" className="jp text-ink-faint">{info.jp}</span>
        <span className={cx("ml-auto font-medium", q.correct ? "text-m-mature" : "text-accent")}>
          {q.correct ? "Correct" : q.chosen == null ? "Not answered" : "Wrong"}
        </span>
      </div>
      {q.passage && (
        <details className="mb-3">
          <summary className="text-[12px] text-ink-soft cursor-pointer">Show the text <span lang="ja" className="jp">（{q.passage.typeJp}）</span></summary>
          <PassageView p={q.passage} className="mt-2" />
        </details>
      )}
      {q.listen && (
        <details className="mb-3">
          <summary className="text-[12px] text-ink-soft cursor-pointer">Show the transcript <span lang="ja" className="jp">（{q.listen.typeJp}）</span></summary>
          <div lang="ja" className="jp mt-2 rounded-md border border-line bg-paper p-3 text-[15px] leading-relaxed space-y-1">
            {q.listen.scene && <p className="text-ink-soft">［{q.listen.scene}］</p>}
            {[...q.listen.intro, ...q.listen.lines].map((l, i) => <p key={i}><span className="text-ink-faint text-[12px] mr-2">{l.who === "M" ? "男" : l.who === "F" ? "女" : "　"}</span>{l.text}</p>)}
          </div>
        </details>
      )}
      <Sentence parts={q.parts} fill={q.passage || q.listen || q.typeJp ? undefined : q.choices[q.answer]} className="text-[18px] mb-3" />
      <ul className="grid gap-1.5 sm:grid-cols-2 mb-3">
        {q.choices.map((c, i) => (
          <li key={i} className={cx("rounded-md border px-3 py-1.5 text-sm",
            i === q.answer ? "border-m-mature bg-m-mature/10" : i === q.chosen ? "border-accent bg-accent-soft" : "border-line")}>
            <div className="flex items-baseline gap-2">
              <span className="text-[11px] text-ink-faint tabular-nums">{i + 1}</span>
              <span lang="ja" className="jp text-[16px]">{c}</span>
              {i === q.answer && <span className="ml-auto text-[11px] text-m-mature font-medium">answer</span>}
              {i === q.chosen && i !== q.answer && <span className="ml-auto text-[11px] text-accent font-medium">your choice</span>}
            </div>
            {e.choiceNotes[i] && <p className="text-[12px] text-ink-soft mt-0.5">{e.choiceNotes[i]}</p>}
          </li>
        ))}
      </ul>

      <div className="text-[13px] text-ink-soft space-y-1 border-t border-line pt-2">
        {q.ref.kind === "content" ? (
          e.why && <p className="text-ink">{e.why}</p>
        ) : q.ref.kind === "vocab" ? (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Link to={`/word/${q.ref.id}`} className="jp text-[16px] text-ink hover:text-accent">{e.headword}</Link>
            {e.readings?.length ? <span className="jp text-reading">{e.readings.join("・")}</span> : null}
            <span className="min-w-0">{e.glosses?.join("; ")}</span>
            {e.level ? <span className="text-[11px] text-ink-faint">N{e.level} (Waller, unofficial)</span> : null}
            <span className="ml-auto flex items-center gap-2">
              {added ? <span className="text-[12px] text-ink-faint">{added}</span> : <Button onClick={add}>Add to study</Button>}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Link to={`/grammar/${encodeURIComponent(q.ref.id)}`} className="jp text-[16px] text-ink hover:text-accent">{e.pattern}</Link>
            <span>{e.meaning}</span>
            {e.grammarSourceKind === "ai" && <span className="text-[11px] text-ink-faint">explanation AI-drafted, unreviewed</span>}
          </div>
        )}
        {e.sentence && (
          <p className="text-[12px]">
            {e.sentence.en && <span className="italic">“{e.sentence.en}” </span>}
            <a className="text-ink-faint hover:text-ink" href={e.sentence.url} target="_blank" rel="noreferrer">Tatoeba #{e.sentence.id}</a>
          </p>
        )}
        <p className="text-[11px] text-ink-faint">{e.source}{q.ms != null ? ` · answered in ${(q.ms / 1000).toFixed(1)} s` : ""}</p>
      </div>
    </li>
  );
}
