// Keigo drill: turn a verb into 尊敬語 (someone above you does it) or 謙譲語 (you do it, toward
// them). "In a sentence" makes you decide which from who is acting, as in real use.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api.ts";
import { ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { KEIGO_KINDS, KIND_LABEL, type KeigoKind } from "../../../server/basics/keigo.ts";
import type { KeigoQuestion, answerKeigo } from "../../../server/basics/keigo.ts";
import { Chips, DrillFrame, NextBar, RomajiPreview, Segmented, Verdict, useDrillKeys, useListParam, useParam, useSession, useTimer } from "./shared.tsx";

type Result = ReturnType<typeof answerKeigo>;

export function KeigoDrill() {
  const [mode, setMode] = useParam("mode", ["context", "form"] as const, "context");
  const [kinds, setKinds] = useListParam("kinds", KEIGO_KINDS);
  const [q, setQ] = useState<KeigoQuestion | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const session = useSession();
  const timer = useTimer();
  const kindList = kinds.join(",");

  const load = useCallback(async () => {
    setQ(null); setResult(null); setTyped("");
    try {
      const qs = new URLSearchParams({ mode });
      if (kindList) qs.set("kinds", kindList);
      setQ(await api<KeigoQuestion>(`/basics/keigo/question?${qs}`));
      setError(null);
      timer.reset();
    } catch (e) { setError((e as Error).message); }
  }, [mode, kindList]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (q) input.current?.focus(); }, [q]);

  const submit = async () => {
    const v = typed.trim();
    if (!q || result || !v) return;
    try {
      const r = await api<Result>("/basics/keigo/answer", { body: { index: q.index, kind: q.kind, mode: q.mode, answer: v, ms: timer.ms() } });
      setResult(r);
      session.record(r.correct);
    } catch (e) { setError((e as Error).message); }
  };
  useDrillKeys({ answered: !!result, next: () => void load(), submit: () => void submit() });

  const filters = (
    <>
      <Segmented value={mode} onChange={setMode} options={[{ value: "context", label: "In a sentence" }, { value: "form", label: "Name the form" }]} />
      <Chips label="Kinds (none selected = both)" options={KEIGO_KINDS} value={kinds} onChange={setKinds}
        render={(k) => <span className="jp">{KIND_LABEL[k as KeigoKind].ja}</span>} />
      <p className="text-[11px] text-ink-faint">
        尊敬語 raises the person doing it (your teacher, boss, a customer); 謙譲語 lowers you when you do something for or toward them.
        Answer in kana, kanji or romaji, plain or ます form.
      </p>
    </>
  );

  return (
    <DrillFrame title="Keigo" jp="敬語" stats={session.stats} filters={filters}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-6 text-center">
            {q.sentence ? (
              <p lang="ja" className="jp text-2xl leading-relaxed">
                {q.sentence.before}<span className="rounded bg-reading-soft px-1.5 mx-0.5 text-reading">{q.verb.text}</span>{q.sentence.after}
              </p>
            ) : <p lang="ja" className="jp text-3xl">{q.verb.text}</p>}
            <div className="text-xs text-ink-soft mt-2">{q.verb.reading !== q.verb.text && <span className="jp mr-2">{q.verb.reading}</span>}{q.verb.en}</div>
            {q.label ? (
              <div className="mt-4 inline-flex flex-wrap items-baseline justify-center gap-x-2 rounded-full bg-reading-soft px-3 py-1">
                <span className="jp text-base text-reading font-medium">{q.label.ja}</span>
                <span className="text-xs text-reading">{q.label.en}</span>
              </div>
            ) : <p className="mt-4 text-sm text-ink-soft">Say the highlighted verb in keigo. Who is doing it?</p>}
          </div>

          <div>
            <input ref={input} lang="ja" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={!!result}
              placeholder="romaji or kana (IME works too)" aria-label="Your answer"
              className={cx("jp w-full h-12 rounded-md border bg-panel text-center text-xl outline-none",
                result ? (result.correct ? "border-m-mature" : "border-accent") : "border-line focus:border-ink-faint")} />
            <RomajiPreview value={typed} />
          </div>

          {result && (
            <Verdict ok={result.correct}>
              <p className="font-medium">
                {result.correct ? "Correct" : result.wrongKind ? `That's ${result.kind === "sonkei" ? "謙譲語 (humble)" : "尊敬語 (honorific)"}: here it needs ${result.label.ja}` : "Not quite"}
              </p>
              <p>
                <span className="jp text-xl">{result.expected}</span>
                {result.expectedReading !== result.expected && <span className="jp text-reading ml-2">{result.expectedReading}</span>}
                <span className="text-ink-faint text-xs ml-2">{result.label.ja}</span>
              </p>
              {result.alternatives.length > 0 && <p className="text-ink-soft">Also right: <span className="jp">{result.alternatives.join("、")}</span></p>}
              {result.why && <p className="text-ink-soft">{result.why}</p>}
              {result.lighter && <p className="text-ink-soft">The lighter 〜れる/〜られる honorific is accepted too.</p>}
              {result.note && <p className="text-ink-soft">{result.note}</p>}
            </Verdict>
          )}
          <NextBar answered={!!result} onSubmit={() => void submit()} onNext={() => void load()} />
        </div>
      )}
    </DrillFrame>
  );
}
