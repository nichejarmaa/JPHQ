// Verb pairs (自動詞・他動詞): a real sentence with the verb blanked; pick which of the pair fits,
// in the sentence's own form. The answer explains both: what happens by itself (が) and what
// someone does to something (を).
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api.ts";
import { ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { playNative } from "../../components/NativeAudio.tsx";
import { audioUrl } from "../../../server/audio.ts";
import type { answerVerbPair, verbPairQuestion } from "../../../server/basics/verbpairs.ts";
import { ChoiceGrid, DrillFrame, NextBar, Verdict, useDrillKeys, useSession, useTimer } from "./shared.tsx";
import { useSearchParams } from "react-router-dom";
import { Key, hasKeyboard } from "../../components/Continue.tsx";

type Question = Awaited<ReturnType<typeof verbPairQuestion>>;
type Result = ReturnType<typeof answerVerbPair>;

export function VerbPairsDrill() {
  const [params] = useSearchParams();
  const pairs = params.get("pairs") ?? "";
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const session = useSession();
  const timer = useTimer();

  const load = useCallback(async () => {
    setQ(null); setPicked(null); setResult(null);
    try {
      setQ(await api<Question>(`/basics/verbpairs/question${pairs ? `?pairs=${encodeURIComponent(pairs)}` : ""}`));
      setError(null); timer.reset();
    } catch (e) { setError((e as Error).message); }
  }, [pairs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const pick = async (c: string) => {
    if (!q || picked) return;
    setPicked(c);
    try {
      const r = await api<Result>("/basics/verbpairs/answer", { body: { sentenceId: q.sentenceId, pair: q.pair, choice: c, ms: timer.ms() } });
      setResult(r); session.record(r.correct);
    } catch (e) { setError((e as Error).message); setPicked(null); }
  };
  const play = () => { if (q?.audio) void playNative({ audioId: q.audio.id, author: q.audio.author, license: q.audio.license, url: audioUrl(q.audio.id) }); };
  useDrillKeys({ answered: !!result, next: () => void load(), choose: (i) => { if (q?.choices[i]) void pick(q.choices[i]); }, replay: play });

  return (
    <DrillFrame title="Verb pairs" jp="自動詞・他動詞" stats={session.stats}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-6 md:py-8">
            <p className="jp text-2xl md:text-[28px] leading-[2.2] text-center break-words" lang="ja">
              {q.before}
              <span className={cx("inline-block min-w-[3em] mx-0.5 px-1 border-b-2 text-center leading-tight",
                !result ? "border-ink-faint text-transparent" : result.correct ? "border-m-mature text-m-mature" : "border-accent text-accent")}>
                {result ? result.original : "＿"}
              </span>
              {q.after}
            </p>
            {q.en && <p className="mt-2 text-center text-sm text-ink-soft">{q.en}</p>}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-ink-faint">
              {q.audio && (
                <>
                  <button type="button" onClick={play} className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-line text-xs text-ink-soft hover:bg-paper">▶ Native recording <Key>R</Key></button>
                  <span>Recording by {q.audio.author ?? "a Tatoeba contributor"} (Tatoeba){q.audio.license ? ` · ${q.audio.license}` : ""}</span>
                </>
              )}
              <a href={q.source.url} target="_blank" rel="noreferrer" className="hover:text-ink">Sentence: Tatoeba #{q.sentenceId}</a>
            </div>
          </div>
          <ChoiceGrid choices={q.choices} picked={picked} correct={result?.original ?? null} disabled={!!picked} onPick={(c) => void pick(c)}
            render={(c) => <span className="jp text-xl" lang="ja">{c}</span>} />
          {result && (
            <Verdict ok={result.correct}>
              <p className="font-medium">{result.correct ? "Right." : <>The sentence uses <span className="jp">{result.original}</span>.</>}</p>
              <div className="grid sm:grid-cols-2 gap-2">
                <div className={cx("rounded-md border px-3 py-2", !result.usedTransitive ? "border-m-mature/60" : "border-line")}>
                  <p className="text-[11px] uppercase tracking-wide text-ink-faint">Happens by itself · 自動詞</p>
                  <p><span className="jp text-base">{result.vi.text}</span> <span className="jp text-reading">{result.vi.reading}</span></p>
                  <p className="text-ink-soft">{result.vi.gloss}</p>
                  <p className="jp text-xs text-ink-soft mt-1">〜<b>が</b>{result.vi.text}</p>
                </div>
                <div className={cx("rounded-md border px-3 py-2", result.usedTransitive ? "border-m-mature/60" : "border-line")}>
                  <p className="text-[11px] uppercase tracking-wide text-ink-faint">Someone does it · 他動詞</p>
                  <p><span className="jp text-base">{result.vt.text}</span> <span className="jp text-reading">{result.vt.reading}</span></p>
                  <p className="text-ink-soft">{result.vt.gloss}</p>
                  <p className="jp text-xs text-ink-soft mt-1">〜<b>を</b>{result.vt.text}</p>
                </div>
              </div>
              <p className="text-[11px] text-ink-faint">Look at the particle before the verb: が usually goes with the one that happens by itself, を with the one someone does. (Not always: を also marks the place you move through, as in 角を曲がる.)</p>
            </Verdict>
          )}
          <NextBar answered={!!result} onNext={() => void load()} />
          {!result && hasKeyboard() && <p className="text-center text-[11px] text-ink-faint">Press <kbd>1</kbd> or <kbd>2</kbd> to answer{q.audio ? <>, <kbd>R</kbd> to play the recording</> : null}.</p>}
        </div>
      )}
    </DrillFrame>
  );
}
