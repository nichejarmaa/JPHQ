import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import type { GrammarDetail, GrammarListItem } from "../lib/types.ts";
import { Button, ErrorNote, Loading, MasteryDot, Page, Section, cx } from "../components/ui.tsx";
import { StudyControls } from "../components/StudyControls.tsx";
import { NativeAudio } from "../components/NativeAudio.tsx";
import { ExampleText, Furigana, markOf, useExampleFurigana } from "../components/Furigana.tsx";
import type { Readings } from "../../shared/furigana.ts";

const LEVELS = [5, 4, 3, 2, 1];

export function GrammarList() {
  const [params, setParams] = useSearchParams();
  const level = Number(params.get("level") ?? 5);
  const toCheck = params.get("check") === "1";
  const { data: all, error } = useApi<GrammarListItem[]>(`/grammar?level=${level}`);
  const { data: readings } = useApi<Readings>(`/grammar/readings?level=${level}`);
  const data = toCheck ? all?.filter((g) => g.sourceKind === "ai" && g.check?.status !== "reviewed") : all;
  const checked = all?.filter((g) => g.check?.status === "reviewed").length ?? 0;
  const flagged = all?.filter((g) => g.check?.status === "flagged").length ?? 0;
  return (
    <Page title="Grammar">
      <div className="flex gap-1 mb-3">
        {LEVELS.map((l) => (
          <button key={l} onClick={() => setParams({ level: String(l), ...(toCheck ? { check: "1" } : {}) })}
            className={cx("px-3 h-8 rounded-full text-sm border", l === level ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-panel")}>
            N{l}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-ink-soft">
          <input type="checkbox" checked={toCheck} onChange={(e) => setParams({ level: String(level), ...(e.target.checked ? { check: "1" } : {}) })} />
          Only explanations I haven't checked
        </label>
      </div>
      <ErrorNote error={error} />
      {!data ? <Loading /> : data.length === 0 ? (
        <p className="text-sm text-ink-faint">No grammar points imported for this level yet. Run <code>npm run import</code> after adding content/grammar files.</p>
      ) : (
        <Section title={`N${level} · ${data.length} points`} right={<span className="text-[11px] text-ink-faint">{checked} checked by you{flagged ? ` · ${flagged} flagged` : ""}</span>}>
          <ul className="divide-y divide-line">
            {data.map((g) => (
              <li key={g.id}>
                <Link to={`/grammar/${g.id}`} className="flex items-baseline gap-3 py-2 hover:text-accent">
                  <MasteryDot m={g.mastery} />
                  <span lang="ja" className="jp text-[16px] min-w-0 sm:shrink-0"><Furigana text={g.pattern} readings={readings} /></span>
                  <span className="text-[13px] text-ink-soft truncate flex-1 min-w-0"><Furigana text={g.meaning} readings={readings} /></span>
                  {g.check?.status === "reviewed" && <span className="text-[10px] text-m-mature shrink-0" title="You checked this explanation">✓ checked</span>}
                  {g.check?.status === "flagged" && <span className="text-[10px] text-accent shrink-0" title={g.check.note}>⚑ flagged</span>}
                  <span className="text-[11px] text-ink-faint shrink-0 tabular-nums" title="Real example sentences found">{g.examples} ex.</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-ink-faint">
            Levels follow common community lists (no official JLPT grammar lists exist). Explanations were drafted with AI; open one to
            mark it checked once you've compared it with a grammar reference, or flag what's wrong. Every example sentence is a real
            sentence from Tatoeba.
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
  useExampleFurigana(g?.examples.map((e) => e.jp) ?? []);
  if (error) return <ErrorNote error={error} />;
  if (!g || g.id !== id) return <Loading />;
  const re = safeRegex(g.match);
  // Checked readings exist for N5 text only; on other pages just the N5 points they link to have them.
  const own = (text: string) => <Furigana text={text} readings={g.level === 5 ? g.readings : null} />;
  const of = (id: string, text: string) => <Furigana text={text} readings={id.startsWith("n5-") ? g.readings : null} />;

  return (
    <Page title={<span className="text-ink-soft font-normal text-base">Grammar · N{g.level}</span>}>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel p-4 space-y-3">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 lang="ja" className="jp text-3xl leading-normal">{own(g.pattern)}</h1>
              {g.variants && g.variants.length > 0 && <span lang="ja" className="jp text-ink-soft">{g.variants.join("、")}</span>}
            </div>
            <p className="text-lg">{own(g.meaning)}</p>
            <div>
              <h3 className="text-[11px] uppercase tracking-wide text-ink-faint mb-1">Formation</h3>
              <ul className="space-y-1.5">{g.formation.map((f) => <li key={f} lang="ja" className={cx("jp text-[16px]", g.level === 5 && "leading-loose")}>{own(f)}</li>)}</ul>
            </div>
            <p className={g.level === 5 ? "leading-loose" : "leading-relaxed"}>{own(g.explanation)}</p>
            {g.register && <p className="text-sm text-ink-soft"><b className="font-medium text-ink">Register:</b> {own(g.register)}</p>}
            {g.drill && (
              <Link to={`/basics/conjugation?${g.drill}`} className="inline-flex items-center h-8 px-3 rounded-md border border-line text-sm font-medium hover:bg-paper">Practise making this form</Link>
            )}
            {g.sourceKind === "ai" && <AiCheck g={g} onChange={reload} />}
          </div>

          {g.mistakes && g.mistakes.length > 0 && (
            <Section title="Common mistakes">
              <ul className={cx("list-disc pl-5 space-y-1", g.level === 5 ? "leading-loose" : "text-sm")}>{g.mistakes.map((m) => <li key={m}>{own(m)}</li>)}</ul>
            </Section>
          )}

          {g.contrasts && g.contrasts.length > 0 && (
            <Section title="Compared with">
              <ul className={cx("space-y-2", g.level === 5 ? "leading-loose" : "text-sm")}>
                {g.contrasts.map((c) => {
                  const other = g.related.find((r) => r.id === c.with);
                  return (
                    <li key={c.with}>
                      <Link to={`/grammar/${c.with}`} className="jp font-medium hover:text-accent">{other ? of(other.id, other.pattern) : c.with}</Link>
                      <span className="text-ink-soft"> — {own(c.difference)}</span>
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
                    <p lang="ja" className="jp text-[17px] leading-loose"><ExampleText text={ex.jp} mark={markOf(ex.jp, ex.spanStart, ex.spanLength, re)} />
                      {ex.audio && <> <NativeAudio audio={ex.audio} className="align-middle ml-1" /></>}</p>
                    {english && ex.en && <p className="text-sm text-ink-soft">{ex.en}</p>}
                    <a className="text-[11px] text-ink-faint hover:text-ink" href={`https://tatoeba.org/en/sentences/show/${ex.id}`} target="_blank" rel="noreferrer">Tatoeba #{ex.id}</a>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[11px] text-ink-faint">Found by pattern matching, so an occasional sentence may use a look-alike construction. Furigana here is automatic: a word that can be read two ways is left without it.</p>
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
                  <li key={r.id}><Link to={`/grammar/${r.id}`} className="jp hover:text-accent">{of(r.id, r.pattern)}</Link> <span className="text-ink-faint">{of(r.id, r.meaning)}</span></li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </Page>
  );
}

function safeRegex(src: string | null | undefined) {
  if (!src) return null;
  try { return new RegExp(src); } catch { return null; }
}

// The AI-draft label, and your own check of the explanation against a grammar reference.
function AiCheck({ g, onChange }: { g: GrammarDetail; onChange: () => void }) {
  const [flagging, setFlagging] = useState(false);
  const [note, setNote] = useState(g.check?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const set = async (status: "reviewed" | "flagged" | "unreviewed") => {
    setError(null);
    try {
      await api(`/grammar/${encodeURIComponent(g.id)}/check`, { body: { status, note } });
      setFlagging(false);
      onChange();
    } catch (e) { setError((e as Error).message); }
  };
  const lookup = `https://www.google.com/search?q=${encodeURIComponent(`${g.pattern} 文法 意味 使い方`)}`;
  const when = g.check ? new Date(g.check.at).toLocaleDateString() : "";
  return (
    <div className={cx("text-xs rounded-md px-2.5 py-2 space-y-2", g.check?.status === "reviewed" ? "bg-m-mature/10" : g.check?.status === "flagged" ? "bg-accent/10" : "bg-m-learning/15")}>
      {g.check?.status === "reviewed" ? (
        <p>Explanation drafted with AI. <b className="font-medium">You checked it against a reference on {when}.</b></p>
      ) : g.check?.status === "flagged" ? (
        <p>Explanation drafted with AI. <b className="font-medium">You flagged it on {when}:</b> {g.check.note || "no note"}</p>
      ) : (
        <p>Explanation drafted with AI and not yet checked. Compare it with a grammar reference (<a className="underline" href={lookup} target="_blank" rel="noreferrer">look it up</a>), then mark it.</p>
      )}
      {flagging ? (
        <div className="space-y-1.5">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="What's wrong or missing? (kept with the point, shown to you here)"
            className="w-full rounded-md border border-line bg-panel px-2 py-1 text-[13px]" />
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => void set("flagged")}>Save flag</Button>
            <Button onClick={() => setFlagging(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {g.check?.status !== "reviewed" && <Button onClick={() => void set("reviewed")}>✓ I checked it: it's right</Button>}
          {g.check?.status !== "flagged" && <Button onClick={() => setFlagging(true)}>⚑ Something's wrong</Button>}
          {g.check && <Button onClick={() => void set("unreviewed")}>Undo</Button>}
        </div>
      )}
      {error && <p className="text-accent">{error}</p>}
    </div>
  );
}
