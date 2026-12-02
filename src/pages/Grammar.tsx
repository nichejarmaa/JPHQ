import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useApi } from "../lib/api.ts";
import type { GrammarDetail, GrammarListItem } from "../lib/types.ts";
import { ErrorNote, Loading, MasteryDot, Page, Section, cx } from "../components/ui.tsx";
import { StudyControls } from "../components/StudyControls.tsx";
import { NativeAudio } from "../components/NativeAudio.tsx";

const LEVELS = [5, 4, 3, 2, 1];

export function GrammarList() {
  const [params, setParams] = useSearchParams();
  const level = Number(params.get("level") ?? 5);
  const { data, error } = useApi<GrammarListItem[]>(`/grammar?level=${level}`);
  return (
    <Page title="Grammar">
      <div className="flex gap-1 mb-3">
        {LEVELS.map((l) => (
          <button key={l} onClick={() => setParams({ level: String(l) })}
            className={cx("px-3 h-8 rounded-full text-sm border", l === level ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-panel")}>
            N{l}
          </button>
        ))}
      </div>
      <ErrorNote error={error} />
      {!data ? <Loading /> : data.length === 0 ? (
        <p className="text-sm text-ink-faint">No grammar points imported for this level yet. Run <code>npm run import</code> after adding content/grammar files.</p>
      ) : (
        <Section title={`N${level} · ${data.length} points`}>
          <ul className="divide-y divide-line">
            {data.map((g) => (
              <li key={g.id}>
                <Link to={`/grammar/${g.id}`} className="flex items-baseline gap-3 py-2 hover:text-accent">
                  <MasteryDot m={g.mastery} />
                  <span lang="ja" className="jp text-[16px] shrink-0">{g.pattern}</span>
                  <span className="text-[13px] text-ink-soft truncate flex-1 min-w-0">{g.meaning}</span>
                  <span className="text-[11px] text-ink-faint shrink-0 tabular-nums" title="Real example sentences found">{g.examples} ex.</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-ink-faint">
            Levels follow common community lists (no official JLPT grammar lists exist). Explanations were drafted with AI and are marked
            unreviewed; every example sentence is a real sentence from Tatoeba.
          </p>
        </Section>
      )}
    </Page>
  );
}

export function GrammarPage() {
  const { id = "" } = useParams();
  const { data: g, error, reload } = useApi<GrammarDetail>(`/grammar/${encodeURIComponent(id)}`);
  const [english, setEnglish] = useState(true);
  if (error) return <ErrorNote error={error} />;
  if (!g || g.id !== id) return <Loading />;
  const re = safeRegex(g.match);

  return (
    <Page title={<span className="text-ink-soft font-normal text-base">Grammar · N{g.level}</span>}>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel p-4 space-y-3">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 lang="ja" className="jp text-3xl">{g.pattern}</h1>
              {g.variants && g.variants.length > 0 && <span lang="ja" className="jp text-ink-soft">{g.variants.join("、")}</span>}
            </div>
            <p className="text-lg">{g.meaning}</p>
            <div>
              <h3 className="text-[11px] uppercase tracking-wide text-ink-faint mb-1">Formation</h3>
              <ul className="space-y-0.5">{g.formation.map((f) => <li key={f} lang="ja" className="jp text-[15px]">{f}</li>)}</ul>
            </div>
            <p className="leading-relaxed">{g.explanation}</p>
            {g.register && <p className="text-sm text-ink-soft"><b className="font-medium text-ink">Register:</b> {g.register}</p>}
            {g.sourceKind === "ai" && (
              <p className="text-xs rounded-md bg-m-learning/15 px-2.5 py-1.5">
                Explanation drafted with AI and not yet reviewed ({g.validation}). Check it against a grammar reference if something looks off.
              </p>
            )}
          </div>

          {g.mistakes && g.mistakes.length > 0 && (
            <Section title="Common mistakes">
              <ul className="list-disc pl-5 space-y-1 text-sm">{g.mistakes.map((m) => <li key={m}>{m}</li>)}</ul>
            </Section>
          )}

          {g.contrasts && g.contrasts.length > 0 && (
            <Section title="Compared with">
              <ul className="space-y-2 text-sm">
                {g.contrasts.map((c) => {
                  const other = g.related.find((r) => r.id === c.with);
                  return (
                    <li key={c.with}>
                      <Link to={`/grammar/${c.with}`} className="jp font-medium hover:text-accent">{other?.pattern ?? c.with}</Link>
                      <span className="text-ink-soft"> — {c.difference}</span>
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}

          <Section title="Real examples" right={
            <button onClick={() => setEnglish(!english)} className="text-xs text-ink-soft hover:text-ink">{english ? "Hide" : "Show"} English</button>
          }>
            {g.examples.length === 0 ? (
              <p className="text-sm text-ink-faint">No matching sentences in the imported Tatoeba set.</p>
            ) : (
              <ul className="space-y-3">
                {g.examples.map((ex) => (
                  <li key={ex.id}>
                    <p lang="ja" className="jp text-[17px]">{highlightSpan(ex.jp, ex.spanStart, ex.spanLength) ?? highlight(ex.jp, re)}
                      {ex.audio && <> <NativeAudio audio={ex.audio} className="align-middle ml-1" /></>}</p>
                    {english && ex.en && <p className="text-sm text-ink-soft">{ex.en}</p>}
                    <a className="text-[11px] text-ink-faint hover:text-ink" href={`https://tatoeba.org/en/sentences/show/${ex.id}`} target="_blank" rel="noreferrer">Tatoeba #{ex.id}</a>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[11px] text-ink-faint">Found by pattern matching, so an occasional sentence may use a look-alike construction.</p>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Your study">
            <StudyControls kind="grammar" refId={g.id} cards={g.cards} notes={g.notes} onChange={reload} />
          </Section>
          {g.related.length > 0 && (
            <Section title="Related">
              <ul className="space-y-1 text-sm">
                {g.related.map((r) => (
                  <li key={r.id}><Link to={`/grammar/${r.id}`} className="jp hover:text-accent">{r.pattern}</Link> <span className="text-ink-faint">{r.meaning}</span></li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </Page>
  );
}

// Highlights a known position (particles found by the tokenizer); null when there is none.
export function highlightSpan(text: string, start: number | null, length: number | null) {
  if (start == null || !length) return null;
  return <>{text.slice(0, start)}<mark className="bg-accent-soft text-ink rounded-sm">{text.slice(start, start + length)}</mark>{text.slice(start + length)}</>;
}

export function safeRegex(src: string | null | undefined) {
  if (!src) return null;
  try { return new RegExp(src); } catch { return null; }
}

export function highlight(text: string, re: RegExp | null) {
  const m = re?.exec(text);
  if (!m || !m[0]) return text;
  return <>{text.slice(0, m.index)}<mark className="bg-accent-soft text-ink rounded-sm">{m[0]}</mark>{text.slice(m.index + m[0].length)}</>;
}
