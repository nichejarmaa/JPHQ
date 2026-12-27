// Word choice (コロケーション・類義語) and Sound words (擬音語・擬態語): a sentence with one word blanked; pick
// the one that fits. The answer explains the usage and says what each other option is for.
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api.ts";
import { ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { Ruby, useReaderSettings } from "../../components/LookupText.tsx";
import { hasKeyboard } from "../../components/Continue.tsx";
import type { RubyPiece } from "../../../server/exampleFurigana.ts";
import type { answerUsage, usageQuestion, UsageDrill as Drill } from "../../../server/basics/usage.ts";
import { ChoiceGrid, Chips, DrillFrame, NextBar, Verdict, useDrillKeys, useListParam, useSession, useTimer } from "./shared.tsx";

type Question = Awaited<ReturnType<typeof usageQuestion>>;
type Result = Awaited<ReturnType<typeof answerUsage>>;

const TITLE: Record<Drill, { title: string; jp: string }> = {
  wordchoice: { title: "Word choice", jp: "コロケーション・類義語" },
  soundword: { title: "Sound words", jp: "擬音語・擬態語" },
};
const KIND = { collocation: "Word partners", synonym: "Near-synonyms", sound: "Sound word" } as const;
const LEVELS = ["5", "4", "3", "2"] as const, KINDS = ["collocation", "synonym"] as const;

// Japanese with its readings, by the learner's furigana setting.
function Jp({ pieces }: { pieces: RubyPiece[] }) {
  const mode = useReaderSettings()?.furigana ?? "unknown";
  return <>{pieces.map((p, i) => (p.rt && mode !== "never" && (mode === "always" || !p.known)
    ? <Ruby key={i} text={p.text} rt={p.rt} /> : <span key={i}>{p.text}</span>))}</>;
}
function Source({ source }: { source: { id: number; url: string; reworded: boolean } | null }) {
  return source
    ? <a href={source.url} target="_blank" rel="noreferrer" className="hover:text-ink">Sentence: Tatoeba #{source.id}{source.reworded ? " · English reworded" : ""}</a>
    : <span>AI-written sentence</span>;
}

export function UsageDrill({ drill }: { drill: Drill }) {
  const [params] = useSearchParams();
  const [levels, setLevels] = useListParam("levels", LEVELS);
  const [kinds, setKinds] = useListParam("kinds", KINDS);
  const only = params.get("k") ?? "";
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const session = useSession();
  const timer = useTimer();

  const query = new URLSearchParams({ ...(only ? { k: only } : {}), ...(levels.length ? { levels: levels.join(",") } : {}), ...(drill === "wordchoice" && kinds.length ? { kinds: kinds.join(",") } : {}) }).toString();
  const load = useCallback(async () => {
    setQ(null); setPicked(null); setResult(null);
    try {
      setQ(await api<Question>(`/basics/usage/${drill}/question${query ? `?${query}` : ""}`));
      setError(null); timer.reset();
    } catch (e) { setError((e as Error).message); }
  }, [drill, query]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const pick = async (choice: string) => {
    if (!q || picked) return;
    setPicked(choice);
    try {
      const r = await api<Result>(`/basics/usage/${drill}/answer`, { body: { id: q.id, index: q.index, choice, ms: timer.ms() } });
      setResult(r); session.record(r.correct);
    } catch (e) { setError((e as Error).message); setPicked(null); }
  };
  useDrillKeys({ answered: !!result, next: () => void load(), choose: (i) => { if (q?.choices[i]) void pick(q.choices[i].text); } });

  return (
    <DrillFrame {...TITLE[drill]} stats={session.stats} filters={
      <>
        <Chips label="Level (all when none is picked: your words first, then your level)" options={LEVELS} value={levels} onChange={setLevels} render={(l) => `N${l}`} />
        {drill === "wordchoice" && <Chips label="Kind" options={KINDS} value={kinds} onChange={setKinds} render={(k) => KIND[k]} />}
      </>
    }>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-5 md:py-7">
            <p className="text-center text-[11px] text-ink-faint">{KIND[q.kind]} · N{q.level}</p>
            <p className="jp text-2xl md:text-[28px] leading-[2.2] text-center break-words" lang="ja">
              <Jp pieces={q.before} />
              <span className={cx("inline-block min-w-[3em] mx-0.5 px-1 border-b-2 text-center leading-tight",
                !result ? "border-ink-faint text-transparent" : result.correct ? "border-m-mature text-m-mature" : "border-accent text-accent")}>
                {result ? <Jp pieces={result.answerRuby} /> : "＿"}
              </span>
              <Jp pieces={q.after} />
            </p>
            <p className="mt-2 text-center text-sm text-ink-soft">{q.en}</p>
            <p className="mt-3 text-center text-[11px] text-ink-faint"><Source source={q.source} /></p>
          </div>
          <ChoiceGrid choices={q.choices.map((c) => c.text)} picked={picked} correct={result?.answer ?? null} disabled={!!picked} onPick={(c) => void pick(c)}
            render={(c) => <span className="jp text-xl leading-loose" lang="ja"><Jp pieces={q.choices.find((x) => x.text === c)!.ruby} /></span>} />
          {result && <Explained r={result} kind={q.kind} picked={picked} />}
          <NextBar answered={!!result} onNext={() => void load()} />
          {!result && hasKeyboard() && <p className="text-center text-[11px] text-ink-faint">Press <kbd>1</kbd>–<kbd>{q.choices.length}</kbd> to answer.</p>}
        </div>
      )}
    </DrillFrame>
  );
}

function Explained({ r, kind, picked }: { r: Result; kind: Question["kind"]; picked: string | null }) {
  // Near-synonyms are all explained in the list below, so only the one you picked needs its note.
  const others = kind === "synonym" ? r.others.filter((o) => o.text === picked) : r.others;
  return (
    <Verdict ok={r.correct}>
      <p className="font-medium">{r.correct ? "Right: " : "It's "}<span className="jp text-base" lang="ja"><Jp pieces={r.key} /></span>{r.meaning && <span className="font-normal text-ink-soft"> · {r.meaning}</span>}</p>
      <p className="leading-relaxed"><Jp pieces={r.note} /></p>
      {others.length > 0 && (
        <ul className="space-y-1">
          {others.map((o) => (
            <li key={o.text} className="flex flex-wrap items-baseline gap-x-2">
              <span className={cx("jp text-base", o.text === picked && "text-accent")} lang="ja"><Jp pieces={o.ruby} /></span>
              <span className="text-ink-soft min-w-0"><Jp pieces={o.note} /></span>
            </li>
          ))}
        </ul>
      )}
      {kind === "synonym" && (
        <ul className="grid sm:grid-cols-2 gap-2">
          {r.words.map((w) => (
            <li key={w.text} className="rounded-md border border-line px-3 py-2">
              <p><span className="jp text-base" lang="ja">{w.text}</span>{w.reading !== w.text && <span className="jp text-reading"> {w.reading}</span>}</p>
              <p className="text-ink-soft">{w.en}</p>
              {w.example && (
                <div className="mt-1.5">
                  <p className="jp leading-loose" lang="ja"><Jp pieces={w.example.ruby} /></p>
                  <p className="text-xs text-ink-soft">{w.example.en}</p>
                  <p className="text-[11px] text-ink-faint"><Source source={w.example.source} /></p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-ink-faint">Explanation written with AI.</p>
    </Verdict>
  );
}
