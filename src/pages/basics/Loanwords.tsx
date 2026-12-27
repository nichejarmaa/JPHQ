// Loanwords (外来語): a common katakana word; pick or type the English it comes from. Easiest first;
// after answering, hear it (native recording where there is one) and see every meaning.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api.ts";
import { ErrorNote, Loading } from "../../components/ui.tsx";
import { WordVoice } from "../../components/NativeAudio.tsx";
import type { answerLoan, loanQuestion } from "../../../server/basics/loanwords.ts";
import { ChoiceGrid, DrillFrame, NextBar, Segmented, Verdict, useDrillKeys, useParam, useSession, useTimer } from "./shared.tsx";

type Question = ReturnType<typeof loanQuestion>;
type Result = ReturnType<typeof answerLoan>;

const LEVELS = ["all", "5", "4", "3", "2", "1"] as const;

export function LoanwordsDrill() {
  const [mode, setMode] = useParam("mode", ["choose", "type"] as const, "choose");
  const [level, setLevel] = useParam("level", LEVELS, "all");
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const session = useSession();
  const timer = useTimer();

  const load = useCallback(async () => {
    setQ(null); setPicked(null); setResult(null); setTyped("");
    try {
      setQ(await api<Question>(`/basics/loanwords/question?mode=${mode}${level !== "all" ? `&level=${level}` : ""}`));
      setError(null); timer.reset();
    } catch (e) { setError((e as Error).message); }
  }, [mode, level]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (q && mode === "type") input.current?.focus(); }, [q, mode]);

  const send = async (body: { choice?: number; typed?: string }) => {
    if (!q || result) return;
    try {
      const r = await api<Result>("/basics/loanwords/answer", { body: { id: q.id, ...body, ms: timer.ms() } });
      setResult(r); session.record(r.correct);
    } catch (e) { setError((e as Error).message); setPicked(null); }
  };
  const pick = (gloss: string) => {
    if (!q || picked) return;
    setPicked(gloss);
    void send({ choice: q.choices.find((c) => c.gloss === gloss)!.id });
  };
  const submit = () => { if (typed.trim()) void send({ typed }); };
  useDrillKeys({ answered: !!result, next: () => void load(), submit: mode === "type" ? submit : undefined, choose: mode === "choose" ? (i) => { if (q?.choices[i]) pick(q.choices[i].gloss); } : undefined });

  const filters = (
    <div className="flex flex-wrap gap-3">
      <Segmented value={mode} onChange={setMode} options={[{ value: "choose", label: "Choose" }, { value: "type", label: "Type the English" }]} />
      <Segmented value={level} onChange={setLevel} options={LEVELS.map((l) => ({ value: l, label: l === "all" ? "All levels" : `N${l}` }))} />
    </div>
  );

  return (
    <DrillFrame title="Loanwords" jp="外来語" stats={session.stats} filters={filters}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-8 text-center">
            <p className="jp text-4xl md:text-5xl" lang="ja">{q.text}</p>
            <p className="mt-3 text-sm text-ink-soft">What English word is this?{q.jlpt || q.note ? <span className="text-ink-faint"> · {q.jlpt ? `N${q.jlpt}` : q.note}</span> : null}</p>
          </div>
          {mode === "choose" ? (
            <ChoiceGrid choices={q.choices.map((c) => c.gloss)} picked={picked} correct={result ? q.choices.find((c) => c.id === q.id)!.gloss : null}
              disabled={!!picked} onPick={pick} render={(c) => <span className="text-base">{c}</span>} />
          ) : (
            <input ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!!result} autoComplete="off" autoCapitalize="off" spellCheck={false}
              placeholder="e.g. computer" className="w-full h-12 rounded-md border border-line bg-panel px-3 text-center text-lg" />
          )}
          {result && (
            <Verdict ok={result.correct}>
              <p className="font-medium">
                {result.correct ? "Right: " : "It's "}<span className="jp" lang="ja">{result.text}</span> — {result.glosses.join("; ")}
              </p>
              {result.chosen && <p className="text-ink-soft">You picked “{result.chosen.gloss}”, which is <span className="jp">{result.chosen.text}</span>.</p>}
              {!result.correct && mode === "type" && typed && <p className="text-ink-soft">You typed “{typed}”.</p>}
              <WordVoice text={result.text} audio={result.audio} autoPlay />
              <p><Link to={`/word/${q.id}`} className="text-xs text-accent hover:underline">Open the word</Link></p>
            </Verdict>
          )}
          <NextBar answered={!!result} onNext={() => void load()} onSubmit={mode === "type" ? submit : undefined} canSubmit={!!typed.trim()} />
        </div>
      )}
    </DrillFrame>
  );
}
