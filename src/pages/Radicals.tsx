// Radicals (部首): the meaning parts common kanji are built from, most useful first. Study them
// when you choose to (they never arrive on their own); the ones you know move words built on them
// forward on your word path (server/radicals.ts, server/learn.ts).
import { useCallback, useEffect, useState } from "react";
import { Link, Route, Routes, useParams } from "react-router-dom";
import { api } from "../lib/api.ts";
import type { RadicalDetail, RadicalListItem } from "../lib/types.ts";
import { ErrorNote, KanjiTile, Loading, MASTERY_LABEL, MasteryDot, Page, Section, cx } from "../components/ui.tsx";
import { StudyControls } from "../components/StudyControls.tsx";

export function Radicals() {
  return (
    <Routes>
      <Route index element={<RadicalList />} />
      <Route path=":radical" element={<RadicalPage />} />
    </Routes>
  );
}

const linkBtn = "inline-flex items-center h-8 px-3 rounded-md text-sm font-medium whitespace-nowrap";

function RadicalList() {
  const [data, setData] = useState<{ radicals: RadicalListItem[]; due: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<{ radicals: RadicalListItem[]; due: number }>("/radicals").then(setData, (e: Error) => setError(e.message)); }, []);
  const known = data?.radicals.filter((r) => r.known).length ?? 0;
  const studying = data?.radicals.filter((r) => r.mastery !== "none").length ?? 0;

  return (
    <Page
      title={<>Radicals <span className="jp text-base font-normal text-ink-faint">部首</span></>}
      actions={<>
        <Link to="/review?lesson=radical" className={cx(linkBtn, "bg-accent text-white hover:brightness-110")}>Learn the next 5</Link>
        {data && data.due > 0 && <Link to="/review?kind=radical" className={cx(linkBtn, "border border-line bg-panel hover:bg-paper")}>Review {data.due} due</Link>}
        {studying > 0 && <Link to="/review?mode=known&kind=radical" className={cx(linkBtn, "border border-line bg-panel hover:bg-paper")} title="Go over radicals you've learned. Doesn't change when they're due.">Practise</Link>}
      </>}
    >
      <p className="text-sm text-ink-soft mb-1 max-w-3xl">
        Most kanji carry their meaning in one part: <span className="jp">氵</span> water in <span className="jp">海 池 泳</span>, <span className="jp">言</span> speech
        in <span className="jp">語 話 読</span>. Know the part and you can guess a new kanji&apos;s area of meaning before you&apos;ve met it.
        Listed by how many common kanji use each one.
      </p>
      <p className="text-xs text-ink-faint mb-4 max-w-3xl">
        Radicals are only added when you choose to. The ones you know also steer your word path: among the next words you&apos;d meet soon
        anyway, words whose new kanji are built on radicals you know come first.
        {data && <> You know <b className="text-ink-soft">{known}</b> of {data.radicals.length}{known > studying ? " (counting kanji you study that are radicals themselves)" : ""}.</>}
      </p>
      <ErrorNote error={error} />
      {!data ? (!error && <Loading />) : (
        <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-2">
          {data.radicals.map((r) => (
            <Link key={r.radical} to={`/radicals/${encodeURIComponent(r.radical)}`}
              className={cx("relative flex flex-col items-center gap-0.5 rounded-md border bg-panel px-1 pt-2 pb-1.5 hover:border-ink-faint", r.known ? "border-m-mature/50" : "border-line")}
              title={`${r.name} · in ${r.count} common kanji · ${r.known && r.mastery === "none" ? "known from a kanji you study" : MASTERY_LABEL[r.mastery]}`}>
              <span className="absolute top-1.5 right-1.5"><MasteryDot m={r.mastery} /></span>
              <span className="jp text-[28px] leading-none" lang="ja">{r.form}</span>
              <span className="text-[10.5px] text-ink-soft truncate max-w-full">{r.name.split(/[,(]/)[0]}</span>
              <span className="text-[10px] text-ink-faint tabular-nums">{r.count} kanji{r.form !== r.radical ? <> · <span className="jp">{r.radical}</span></> : null}</span>
            </Link>
          ))}
        </div>
      )}
    </Page>
  );
}

function RadicalPage() {
  const radical = useParams().radical ?? "";
  const [d, setD] = useState<RadicalDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { api<RadicalDetail>(`/radicals/${encodeURIComponent(radical)}`).then(setD, (e: Error) => setError(e.message)); }, [radical]);
  useEffect(load, [load]);
  if (error) return <Page title="Radical"><ErrorNote error={error} /></Page>;
  if (!d) return <Loading />;
  const yours = d.kanji.filter((k) => k.mastery.kanji_meaning && k.mastery.kanji_meaning !== "none").length;

  return (
    <Page title={<><span className="jp text-3xl mr-2" lang="ja">{d.form}</span>{d.name}</>}
      actions={<Link to="/radicals" className="text-sm text-ink-soft hover:text-ink">← All radicals</Link>}>
      <div className="grid md:grid-cols-[320px_1fr] gap-4 items-start">
        <div className="space-y-4">
          <Section title="Your study">
            <StudyControls kind="radical" refId={d.radical} cards={d.cards} notes={d.notes} onChange={load} />
            {d.known && !d.cards.length && <p className="mt-2 text-xs text-ink-faint">Counts as known already: you study <span className="jp">{d.radical}</span> as a kanji.</p>}
          </Section>
          <Section title="About">
            <p className="text-sm">
              Written <span className="jp text-lg" lang="ja">{d.forms.join("・")}</span>{d.forms[0] !== d.radical && <> (the radical <span className="jp">{d.radical}</span>)</>}.
              It carries the meaning in {d.total} common kanji.
            </p>
            <p className="mt-2 text-[11px] text-ink-faint">
              A hint, not a rule: the classical radical (KANJIDIC2) counted as the meaning part when the kanji is a sound + meaning compound
              (Kanjium) or is built from a few parts (KRADFILE). Radical names: Unicode.
            </p>
          </Section>
        </div>
        <Section title={`Kanji built on it${yours ? ` · you study ${yours}` : ""}`}>
          <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-1.5">{d.kanji.map((k) => <KanjiTile key={k.literal} k={k} />)}</div>
          {d.total > d.kanji.length && <p className="mt-2 text-xs text-ink-faint">The {d.kanji.length} most common of {d.total}.</p>}
        </Section>
      </div>
    </Page>
  );
}
