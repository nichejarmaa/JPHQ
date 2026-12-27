// Convert it: a standard form, you give the Osaka one, typed or spoken. The server makes and checks
// the forms by rule (server/kansai/convert.ts). Practice only: it doesn't schedule anything.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { useHear } from "../../lib/hear.ts";
import type { check, ConvertQuestion, KForm } from "../../../server/kansai/convert.ts";
import { ErrorNote, Loading, Section } from "../../components/ui.tsx";
import { HearingNote, MicButton } from "../../components/Voice.tsx";
import { ContinueButton, hasKeyboard } from "../../components/Continue.tsx";
import { Chips, useListParam, Verdict } from "../basics/shared.tsx";
import { KansaiFrame, KansaiVoiceNote, Play } from "./shared.tsx";

type Result = Awaited<ReturnType<typeof check>>;
type FormInfo = { id: KForm; from: string; to: string; en: string };

export function KansaiConvert() {
  const { data: forms, error } = useApi<FormInfo[]>("/kansai/convert/forms");
  if (!forms) return <KansaiFrame title="Convert it">{error ? <ErrorNote error={error} /> : <Loading />}</KansaiFrame>;
  return <Drill forms={forms} />;
}

function Drill({ forms }: { forms: FormInfo[] }) {
  const [chosen, setChosen] = useListParam<KForm>("forms", forms.map((f) => f.id));
  const [q, setQ] = useState<ConvertQuestion | null>(null);
  const [text, setText] = useState("");
  const [result, setResult] = useState<(Result & { said: string }) | null>(null);
  const [tally, setTally] = useState({ right: 0, done: 0 });
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const t0 = useRef(Date.now()), lastWord = useRef("");
  const hear = useHear();
  const picked = chosen.join(",");

  const next = useCallback(async () => {
    setResult(null); setText(""); setError(null); hear.reset();
    try {
      const nq = await api<ConvertQuestion>(`/kansai/convert?${new URLSearchParams({ forms: picked, last: lastWord.current })}`);
      lastWord.current = nq.word;
      setQ(nq); t0.current = Date.now();
    } catch (e) { setError((e as Error).message); }
  }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void next(); }, [next]);
  // Ready to type. On a phone the first question doesn't pop the keyboard up; later ones keep it open.
  useEffect(() => { if (q && (hasKeyboard() || tally.done > 0)) input.current?.focus(); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (answers: string[]) => {
    if (!q || result || !answers.some((a) => a.trim())) return;
    try {
      const r = await api<Result>("/kansai/convert", { body: { word: q.word, form: q.form, answers, ms: Date.now() - t0.current } });
      setResult({ ...r, said: answers[0] });
      setTally((t) => ({ right: t.right + (r.correct ? 1 : 0), done: t.done + 1 }));
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { if (hear.heard) void submit(hear.heard.texts); }, [hear.heard]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <KansaiFrame title="Convert it" right={tally.done > 0 && `${tally.right} of ${tally.done} right`}>
      <details className="mb-4 rounded-lg border border-line bg-panel px-3 py-2 text-sm">
        <summary className="cursor-pointer text-ink-soft select-none">{chosen.length ? `${chosen.length} form${chosen.length === 1 ? "" : "s"} chosen` : "All forms"}</summary>
        <div className="pt-3"><Chips label="Practise only" options={forms.map((f) => f.id)} value={chosen} onChange={setChosen}
          render={(id) => { const f = forms.find((x) => x.id === id)!; return <span lang="ja" className="jp" title={f.en}>{f.to}</span>; }} /></div>
      </details>
      <ErrorNote error={error} />
      {!q ? !error && <Loading /> : (
        <div className="space-y-3">
          <Section title="Say this the Osaka way" right={<span className="text-xs text-ink-faint">{q.text}: {q.en}</span>}>
            <div className="text-center py-2">
              <p lang="ja" className="jp text-3xl">{q.standard}</p>
              <p lang="ja" className="jp text-sm text-reading mt-1">{q.standardReading !== q.standard ? q.standardReading : " "}</p>
              <p className="text-sm text-ink-soft mt-1">{q.label}</p>
            </div>
            <form className="mt-2 flex flex-col items-center gap-3" onSubmit={(e) => { e.preventDefault(); if (result) void next(); else void submit([text]); }}>
              <input ref={input} value={text} onChange={(e) => !result && setText(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} lang="ja" enterKeyHint={result ? "next" : "done"}
                aria-label="Kansai form" placeholder="かな or romaji" className="jp w-full max-w-sm h-12 rounded-md border border-line bg-paper px-3 text-center text-xl outline-none focus:border-ink-faint" />
              {result && (
                <div className="w-full max-w-sm">
                  <Verdict ok={result.correct}>
                    <p className="font-medium">{result.correct ? "Right" : "Not quite"}</p>
                    <div className="flex items-center gap-3"><Play text={result.kansai} />
                      <div><p lang="ja" className="jp text-xl">{result.kansai}</p>{result.reading !== result.kansai && <p lang="ja" className="jp text-sm text-reading">{result.reading}</p>}</div></div>
                    {hear.heard && <p className="text-xs text-ink-soft">Heard: <span lang="ja" className="jp">{result.said}</span></p>}
                    {result.others.length > 0 && <p className="text-xs text-ink-soft">Also: <span lang="ja" className="jp">{result.others.join("、")}</span></p>}
                    <p className="text-xs"><span lang="ja" className="jp">{q.from} → {q.to}</span> · <Link className="underline" to={`/kansai/unit/${result.unit}`}>how it works</Link></p>
                  </Verdict>
                </div>
              )}
              <ContinueButton key={result ? "n" : "c"} quiet={!result} label={result ? "Next" : "Check"} disabled={!result && !text.trim()} onClick={() => { if (result) void next(); else void submit([text]); }} />
              {!result && hear.status !== "unavailable" && <MicButton hear={hear} label="Say it instead" />}
              <HearingNote hear={hear} />
            </form>
          </Section>
          {result && <KansaiVoiceNote />}
        </div>
      )}
    </KansaiFrame>
  );
}
