// Numbers, dates, time and counters: read → type the reading; listen → type the number; kana → number.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api.ts";
import { speak, voicesReady } from "../../lib/speech.ts";
import { ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { CATEGORY_LABEL, NUMBER_CATEGORIES, type NumberCategory } from "../../../server/basics/numbers.ts";
import type { numbersQuestion, answerNumbers, NumbersMode } from "../../../server/basics/numbers-drill.ts";
import { Chips, DrillFrame, RomajiPreview, NextBar, Segmented, SyntheticNote, Verdict, useDrillKeys, useListParam, useParam, useSession, useTimer } from "./shared.tsx";
import { hasKeyboard } from "../../components/Continue.tsx";

type Question = ReturnType<typeof numbersQuestion>;
type Result = ReturnType<typeof answerNumbers>;

const GROUPS: { label: string; cats: NumberCategory[] }[] = [
  { label: "Numbers", cats: NUMBER_CATEGORIES.filter((c) => c.startsWith("number:")) },
  { label: "Dates", cats: NUMBER_CATEGORIES.filter((c) => c.startsWith("date:")) },
  { label: "Time", cats: NUMBER_CATEGORIES.filter((c) => c.startsWith("time:")) },
  { label: "Counters", cats: NUMBER_CATEGORIES.filter((c) => c.startsWith("counter:")) },
];
const MODES = ["read", "listen", "kana"] as const;

export function NumbersDrill() {
  const [mode, setMode] = useParam<NumbersMode>("mode", MODES, "listen");
  const [cats, setCats] = useListParam("cats", NUMBER_CATEGORIES);
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [voice, setVoice] = useState<boolean | null>(null);
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const session = useSession();
  const timer = useTimer();
  const catList = cats.join(",");

  const load = useCallback(async () => {
    setQ(null); setResult(null); setTyped("");
    try {
      const next = await api<Question>(`/basics/numbers/question?mode=${mode}${catList ? `&cats=${encodeURIComponent(catList)}` : ""}`);
      setQ(next);
      setError(null);
      timer.reset();
      if (next.speak) void voicesReady().then((ok) => { setVoice(ok); if (ok) speak(next.speak!); });
    } catch (e) { setError((e as Error).message); }
  }, [mode, catList]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const el = input.current;
    if (el && q) el.focus();
  }, [q]);

  const submit = async () => {
    const v = typed.trim();
    if (!q || result || !v) return;
    try {
      const r = await api<Result>("/basics/numbers/answer", { body: { item: q.item, mode: q.mode, answer: v, ms: timer.ms() } });
      setResult(r);
      session.record(r.correct);
    } catch (e) { setError((e as Error).message); }
  };
  const replay = () => { if (q?.speak) speak(q.speak); };
  useDrillKeys({ answered: !!result, next: () => void load(), submit: () => void submit(), replay });

  const filters = (
    <>
      <Segmented value={mode} onChange={setMode} options={[
        { value: "listen", label: "Listen → number" }, { value: "read", label: "Read → kana" }, { value: "kana", label: "Kana → number" },
      ]} />
      {GROUPS.map((g) => (
        <Chips key={g.label} label={g.label} options={g.cats} value={cats} onChange={setCats}
          render={(c) => <span className={cx(c.startsWith("counter:") && "jp")}>{c.startsWith("counter:") ? c.slice(8) : CATEGORY_LABEL[c]}</span>} />
      ))}
      <p className="text-[11px] text-ink-faint">None selected = everything. Days of the week are only asked in “Read → kana”.</p>
    </>
  );
  const clock = q?.item.category === "time:clock";

  return (
    <DrillFrame title="Numbers & time" jp="数・日付・時間" stats={session.stats} filters={filters}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-6 text-center">
            <div className="text-[11px] uppercase tracking-wide text-ink-faint">{q.label}</div>
            {q.written && <div className="jp text-5xl my-3" lang="ja">{q.written}</div>}
            {q.kana && <div className="jp text-4xl my-3 text-reading" lang="ja">{q.kana}</div>}
            {q.speak && (
              <div className="my-3 flex flex-col items-center gap-2">
                <button type="button" onClick={replay} aria-label="Play again (synthetic voice)" className="size-16 rounded-full border border-line text-2xl text-ink-soft hover:bg-paper">▶</button>
                <SyntheticNote voice={voice} />
              </div>
            )}
            {q.hint && <div className="jp text-lg text-ink-soft">{q.hint}</div>}
            {q.counterUse && <div className="text-xs text-ink-faint mt-1">Counts {q.counterUse}</div>}
            <p className="mt-3 text-sm text-ink-soft">
              {q.mode === "read" ? "How is this read? Type it in romaji or kana." : q.mode === "listen" ? <>Type the number you hear{clock ? " (e.g. 4:15)" : ""}.{hasKeyboard() && <> <kbd>R</kbd> replays.</>}</> : `Type the number${clock ? " (e.g. 4:15)" : ""}.`}
            </p>
          </div>

          <div>
          <input ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} lang={q.answerType === "kana" ? "ja" : undefined} inputMode={q.answerType === "digits" && !clock ? "numeric" : "text"}
            autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={!!result} aria-label="Your answer"
            placeholder={q.answerType === "kana" ? "romaji → ひらがな" : clock ? "4:15" : "digits"}
            className={cx("jp w-full h-12 rounded-md border bg-panel text-center text-xl outline-none",
              result ? (result.correct ? "border-m-mature" : "border-accent") : "border-line focus:border-ink-faint")} />
          {q.answerType === "kana" && <RomajiPreview value={typed} />}
          </div>

          {result && (
            <Verdict ok={result.correct}>
              <p className="font-medium">{result.correct ? "Correct" : "Not quite"}</p>
              <p><span className="jp text-2xl mr-3">{result.written}</span><span className="jp text-xl text-reading">{result.reading}</span>
                <button type="button" onClick={() => speak(result.reading)} className="ml-2 text-xs text-ink-faint hover:text-ink" title="Synthetic voice">▶</button></p>
              {result.accepted.length > 1 && <p className="text-ink-soft">Also accepted: <span className="jp">{result.accepted.slice(1).join("、")}</span></p>}
              {result.notes.length > 0 && <ul className="list-disc pl-5 text-ink-soft">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            </Verdict>
          )}
          <NextBar answered={!!result} onSubmit={() => void submit()} onNext={() => void load()} />
        </div>
      )}
    </DrillFrame>
  );
}
