// Conjugation drill: type the form (romaji → kana, or IME kana/kanji), or listen and name the form.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api.ts";
import { speak, voicesReady } from "../../lib/speech.ts";
import { ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { FORMS, FORM_INFO, GROUP_LABEL, type Form, type Group } from "../../../server/basics/conjugate.ts";
import type { conjugationQuestion, answerConjugation } from "../../../server/basics/conjugation.ts";
import { ChoiceGrid, Chips, RomajiPreview, DrillFrame, NextBar, Segmented, SyntheticNote, Verdict, useDrillKeys, useListParam, useParam, useSession, useTimer } from "./shared.tsx";
import { hasKeyboard } from "../../components/Continue.tsx";

type Question = ReturnType<typeof conjugationQuestion> & { speak?: string; choices?: { form: Form; ja: string; en: string }[] };
type Result = ReturnType<typeof answerConjugation>;

const GROUPS = Object.keys(GROUP_LABEL) as Group[];
const TYPE_FORMS = FORMS.filter((f) => f !== "dict");
const N5_FORMS = TYPE_FORMS.filter((f) => FORM_INFO[f].level === 5);

export function ConjugationDrill() {
  const [mode, setMode] = useParam("mode", ["type", "listen"] as const, "type");
  const [forms, setForms] = useListParam("forms", FORMS);
  const [groups, setGroups] = useListParam("groups", GROUPS);
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [picked, setPicked] = useState<Form | null>(null);
  const [voice, setVoice] = useState<boolean | null>(null);
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const session = useSession();
  const timer = useTimer();
  // Default: the N5 forms (typing) — every form for listening.
  const formList = (forms.length ? forms : mode === "type" ? N5_FORMS : []).join(",");
  const groupList = groups.join(",");

  const load = useCallback(async () => {
    setQ(null); setResult(null); setPicked(null); setTyped("");
    try {
      const qs = new URLSearchParams({ mode });
      if (formList) qs.set("forms", formList);
      if (groupList) qs.set("groups", groupList);
      const next = await api<Question>(`/basics/conjugation/question?${qs}`);
      setQ(next);
      setError(null);
      timer.reset();
      if (next.speak) void voicesReady().then((ok) => { setVoice(ok); if (ok) speak(next.speak!); });
    } catch (e) { setError((e as Error).message); }
  }, [mode, formList, groupList]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const el = input.current;
    if (el && q && mode === "type") el.focus();
  }, [q, mode]);

  const send = async (answer: string) => {
    if (!q || result) return;
    try {
      const r = await api<Result>("/basics/conjugation/answer", { body: { wordId: q.wordId, form: q.form, mode, answer, ms: timer.ms() } });
      setResult(r);
      session.record(r.correct);
    } catch (e) { setError((e as Error).message); }
  };
  const submit = () => { const v = typed.trim(); if (v) void send(v); };
  const choose = (f: Form) => { if (!picked) { setPicked(f); void send(f); } };
  const replay = () => { if (q?.speak) speak(q.speak); };
  useDrillKeys({
    answered: !!result, next: () => void load(), submit: mode === "type" ? submit : undefined,
    choose: mode === "listen" ? (i) => { const c = q?.choices?.[i]; if (c) choose(c.form); } : undefined, replay,
  });

  const filters = (
    <>
      <Segmented value={mode} onChange={(m) => { setMode(m); }} options={[{ value: "type", label: "Type the form" }, { value: "listen", label: "Listen: which form?" }]} />
      <Chips label={`Forms (none selected = ${mode === "type" ? "N5 forms" : "all"})`} options={mode === "type" ? TYPE_FORMS : FORMS} value={forms} onChange={setForms}
        render={(f) => <><span className="jp">{FORM_INFO[f].ja}</span> <span className="opacity-60">N{FORM_INFO[f].level}</span></>} />
      <Chips label="Word types (none selected = all)" options={GROUPS} value={groups} onChange={setGroups} render={(g) => GROUP_LABEL[g]} />
      <p className="text-[11px] text-ink-faint">Words come from your own word list first, then the N5/N4 path. Classes come from JMdict's part-of-speech tags.</p>
    </>
  );

  return (
    <DrillFrame title="Conjugation" jp="活用" stats={session.stats} filters={filters}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-6 text-center">
            <Link to={`/word/${q.wordId}`} className="jp text-3xl hover:text-accent" lang="ja">{q.word.text}</Link>
            {q.word.reading !== q.word.text && <div className="jp text-sm text-reading mt-1">{q.word.reading}</div>}
            <div className="text-xs text-ink-soft mt-1 line-clamp-2">{q.word.gloss}</div>
            {mode === "type" ? (
              <div className="mt-4 inline-flex flex-wrap items-baseline justify-center gap-x-2 rounded-full bg-reading-soft px-3 py-1">
                <span className="jp text-base text-reading font-medium">{q.label.ja}</span>
                <span className="text-xs text-reading">{q.label.en}</span>
              </div>
            ) : (
              <div className="mt-4 flex flex-col items-center gap-2">
                <button type="button" onClick={replay} aria-label="Play the conjugated form again (synthetic voice)"
                  className="size-16 rounded-full border border-line text-2xl text-ink-soft hover:bg-paper">▶</button>
                <p className="text-sm text-ink-soft">Which form of this word did you hear?{hasKeyboard() && <> <kbd>R</kbd> replays.</>}</p>
                <SyntheticNote voice={voice} />
              </div>
            )}
          </div>

          {mode === "type" ? (
            <div>
            <input ref={input} lang="ja" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={!!result}
              placeholder="romaji or kana (IME works too)" aria-label="Your answer"
              className={cx("jp w-full h-12 rounded-md border bg-panel text-center text-xl outline-none",
                result ? (result.correct ? "border-m-mature" : "border-accent") : "border-line focus:border-ink-faint")} />
            <RomajiPreview value={typed} />
            </div>
          ) : q.choices && (
            <ChoiceGrid choices={q.choices.map((c) => c.form)} picked={picked} correct={result ? q.form : null} disabled={!!picked} onPick={choose}
              render={(f) => { const c = q.choices!.find((x) => x.form === f)!; return <span><span className="jp block text-base">{c.ja}</span><span className="text-xs text-ink-soft">{c.en}</span></span>; }} />
          )}

          {result && (
            <Verdict ok={result.correct}>
              <p className="font-medium">{result.correct ? "Correct" : mode === "listen" ? `It was the ${result.label.ja} (${result.label.en})` : "Not quite"}</p>
              <p><span className="jp text-xl">{result.expected}</span>{result.expected !== result.expectedReading && <span className="jp text-reading ml-2">{result.expectedReading}</span>}
                <span className="text-ink-faint text-xs ml-2">{result.label.ja} · {result.groupLabel}</span></p>
              <p className="text-ink-soft">{result.explanation}</p>
            </Verdict>
          )}
          <NextBar answered={!!result} onSubmit={mode === "type" ? submit : undefined} onNext={() => void load()} />
        </div>
      )}
    </DrillFrame>
  );
}
