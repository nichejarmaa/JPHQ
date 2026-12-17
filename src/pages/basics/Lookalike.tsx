// Look-alike kanji, taught through their parts: pick the right kanji for a word from its family, or
// guess what a kanji means from its meaning part and sound part. Every answer breaks each choice
// into its parts, so the radicals become how you tell them apart.
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api.ts";
import { ErrorNote, Loading, cx } from "../../components/ui.tsx";
import type { answerLookalike, lookalikeQuestion, Parts } from "../../../server/basics/lookalike.ts";
import { ChoiceGrid, DrillFrame, NextBar, Segmented, Verdict, useDrillKeys, useParam, useSession, useTimer } from "./shared.tsx";
import { hasKeyboard } from "../../components/Continue.tsx";

type Question = ReturnType<typeof lookalikeQuestion>;
type Result = ReturnType<typeof answerLookalike>;

export function PartsLine({ p, highlight = false }: { p: Parts; highlight?: boolean }) {
  return (
    <div className={cx("rounded-md border px-3 py-2 flex gap-3 items-start", highlight ? "border-m-mature/60 bg-m-mature/5" : "border-line")}>
      <Link to={`/kanji/${encodeURIComponent(p.literal)}`} className="jp text-3xl leading-none hover:text-accent" lang="ja">{p.literal}</Link>
      <div className="min-w-0 text-sm">
        <p>{p.meanings.slice(0, 3).join(", ")}</p>
        <p className="text-xs text-ink-soft">
          {p.meaningPart && <>meaning part <span className="jp text-base text-ink">{p.meaningPart}</span> {p.meaningName}</>}
          {p.meaningPart && p.soundPart && " + "}
          {p.soundPart && <>sound part <span className="jp text-base text-ink">{p.soundPart}</span>{p.soundReadings.length ? <span className="jp text-reading"> {p.soundReadings.join("・")}</span> : null}</>}
          {!p.meaningPart && !p.soundPart && p.radical && <>radical <span className="jp text-base text-ink">{p.radical}</span> {p.meaningName}</>}
        </p>
        {p.on.length > 0 && <p className="jp text-xs text-reading">{p.on.join("・")}</p>}
      </div>
    </div>
  );
}

export function LookalikeDrill() {
  const [mode, setMode] = useParam("mode", ["word", "guess"] as const, "word");
  const [params] = useSearchParams();
  const only = params.get("k") ?? "";
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const session = useSession();
  const timer = useTimer();

  const load = useCallback(async () => {
    setQ(null); setPicked(null); setResult(null);
    try {
      setQ(await api<Question>(`/basics/lookalike/question?mode=${mode}${only ? `&k=${encodeURIComponent(only)}` : ""}`));
      setError(null); timer.reset();
    } catch (e) { setError((e as Error).message); }
  }, [mode, only]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const options = q ? (q.mode === "word" ? q.choices : q.choices.map((c) => c.literal)) : [];
  const pick = async (literal: string) => {
    if (!q || picked) return;
    setPicked(literal);
    try {
      const r = await api<Result>("/basics/lookalike/answer", {
        body: { mode: q.mode, target: q.target, choice: literal, options, ...(q.mode === "word" ? { entryId: q.entryId } : {}), ms: timer.ms() },
      });
      setResult(r); session.record(r.correct);
    } catch (e) { setError((e as Error).message); setPicked(null); }
  };
  useDrillKeys({ answered: !!result, next: () => void load(), choose: (i) => { if (options[i]) void pick(options[i]); } });

  return (
    <DrillFrame title="Look-alike kanji" jp="似ている漢字" stats={session.stats}
      filters={<Segmented value={mode} onChange={setMode} options={[{ value: "word", label: "Pick the kanji for a word" }, { value: "guess", label: "Guess the meaning from its parts" }]} />}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          {q.mode === "word" ? (
            <div className="rounded-lg border border-line bg-panel px-4 py-6 text-center">
              <p className="jp text-sm text-reading" lang="ja">{q.reading}</p>
              <p className="jp text-5xl mt-1" lang="ja">
                {q.before}
                <span className={cx("inline-block min-w-[1.1em] border-b-2", !result ? "border-ink-faint text-transparent" : result.correct ? "border-m-mature text-m-mature" : "border-accent text-accent")}>
                  {result ? q.target : "＿"}
                </span>
                {q.after}
              </p>
              <p className="mt-3 text-sm text-ink-soft">{q.gloss}</p>
            </div>
          ) : (
            <div className="rounded-lg border border-line bg-panel px-4 py-6 text-center space-y-2">
              <p className="jp text-6xl" lang="ja">{q.target}</p>
              <p className="text-sm">
                {q.parts.meaningPart && <><span className="jp text-xl">{q.parts.meaningPart}</span> <span className="text-ink-soft">{q.parts.meaningName}</span></>}
                {q.parts.soundPart && <> + <span className="jp text-xl">{q.parts.soundPart}</span> <span className="text-ink-soft">sound</span>{q.parts.soundReadings.length ? <span className="jp text-reading"> {q.parts.soundReadings.join("・")}</span> : null}</>}
              </p>
              <p className="text-sm text-ink-soft">What does it mean? The other choices share its sound part, so the meaning part decides.</p>
            </div>
          )}
          <ChoiceGrid choices={options} picked={picked} correct={result ? q.target : null} disabled={!!picked} onPick={(c) => void pick(c)}
            render={(c) => q.mode === "word"
              ? <span className="jp text-3xl" lang="ja">{c}</span>
              : <span className="text-base">{q.choices.find((x) => x.literal === c)!.meaning}{result && <span className="jp text-ink-faint ml-1.5">{c}</span>}</span>} />
          {result && (
            <Verdict ok={result.correct}>
              <p className="font-medium">
                {result.correct ? "Right." : <>It's <span className="jp">{result.target}</span>.</>}
                {result.word && <> <span className="jp">{result.word.text}</span> <span className="jp text-reading">{result.word.reading}</span></>}
              </p>
              <div className="space-y-1.5">{result.parts.map((p) => <PartsLine key={p.literal} p={p} highlight={p.literal === result.target} />)}</div>
              <p className="text-[11px] text-ink-faint">Meaning and sound parts are a strong hint, not a rule: worked out from KANJIDIC2 radicals, KRADFILE parts and Kanjium's sound components.</p>
            </Verdict>
          )}
          <NextBar answered={!!result} onNext={() => void load()} />
          {!result && hasKeyboard() && <p className="text-center text-[11px] text-ink-faint">Press <kbd>1</kbd>–<kbd>{options.length}</kbd> to answer.</p>}
        </div>
      )}
    </DrillFrame>
  );
}
