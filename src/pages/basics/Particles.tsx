// Particle drill: a real Tatoeba sentence with one particle blanked; choose from four.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api.ts";
import { ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { PARTICLES, type Particle } from "../../../server/basics/particle-list.ts";
import type { particleQuestion, answerParticle } from "../../../server/basics/particles.ts";
import { playNative } from "../../components/NativeAudio.tsx";
import { audioUrl } from "../../../server/audio.ts";
import { ChoiceGrid, Chips, DrillFrame, NextBar, Segmented, Verdict, useDrillKeys, useListParam, useParam, useSession, useTimer } from "./shared.tsx";
import { Key, hasKeyboard } from "../../components/Continue.tsx";

type Question = Awaited<ReturnType<typeof particleQuestion>>;
type Result = Awaited<ReturnType<typeof answerParticle>>;

function useFurigana(): [boolean, (v: boolean) => void] {
  const [on, set] = useState(() => { try { return localStorage.getItem("jhq.basics.furigana") !== "0"; } catch { return true; } });
  return [on, (v) => { set(v); try { localStorage.setItem("jhq.basics.furigana", v ? "1" : "0"); } catch { /* private mode */ } }];
}

export function ParticleDrill() {
  const [only, setOnly] = useListParam("p", PARTICLES);
  const [prefer, setPrefer] = useParam("prefer", ["audio", "translation"] as const, "audio");
  const [furigana, setFurigana] = useFurigana();
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Particle | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const session = useSession();
  const timer = useTimer();
  const filter = only.join(",");

  const load = useCallback(async () => {
    setQ(null); setPicked(null); setResult(null);
    try {
      setQ(await api<Question>(`/basics/particles/question?prefer=${prefer}${filter ? `&p=${encodeURIComponent(filter)}` : ""}`));
      setError(null);
      timer.reset();
    } catch (e) { setError((e as Error).message); }
  }, [filter, prefer]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const pick = async (c: Particle) => {
    if (!q || picked) return;
    setPicked(c);
    try {
      const r = await api<Result>("/basics/particles/answer", { body: { sentenceId: q.sentenceId, index: q.index, choice: c, ms: timer.ms() } });
      setResult(r);
      session.record(r.correct);
    } catch (e) { setError((e as Error).message); setPicked(null); }
  };
  const play = () => { if (q?.audio) void playNative({ audioId: q.audio.id, author: q.audio.author, license: q.audio.license, url: audioUrl(q.audio.id) }); };
  useDrillKeys({ answered: !!result, next: () => void load(), choose: (i) => { if (q?.choices[i]) void pick(q.choices[i]); }, replay: play });

  const filters = (
    <>
      <Chips label="Particles (none selected = all)" options={PARTICLES} value={only} onChange={setOnly} render={(p) => <span className="jp">{p}</span>} />
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={prefer} onChange={setPrefer} options={[{ value: "audio", label: "Prefer native audio" }, { value: "translation", label: "Prefer English translation" }]} />
        <label className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
          <input type="checkbox" checked={furigana} onChange={(e) => setFurigana(e.target.checked)} /> Furigana
        </label>
      </div>
      <p className="text-[11px] text-ink-faint">Most recorded sentences have no English translation in the data; switch to “Prefer English translation” to see more translated ones.</p>
    </>
  );

  return (
    <DrillFrame title="Particles" jp="助詞" stats={session.stats} filters={filters}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-6 md:py-8">
            <p className="jp text-2xl md:text-[28px] leading-[2.4] text-center break-words" lang="ja">
              {q.tokens.map((t, i) => "blank" in t ? (
                <span key={i} className={cx("inline-block min-w-[2.2em] mx-0.5 px-1 border-b-2 text-center leading-tight",
                  !result ? "border-ink-faint text-transparent" : result.correct ? "border-m-mature text-m-mature" : "border-accent text-accent")}>
                  {result ? result.original : "＿"}
                </span>
              ) : t.r && furigana ? (
                <ruby key={i}>{t.s}<rt className="text-[11px] text-reading">{t.r}</rt></ruby>
              ) : <span key={i}>{t.s}</span>)}
            </p>
            {q.en && <p className="mt-2 text-center text-sm text-ink-soft">{q.en}</p>}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-ink-faint">
              {q.audio && (
                <>
                  <button type="button" onClick={play} className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-line text-xs text-ink-soft hover:bg-paper">
                    ▶ Native recording <Key>R</Key>
                  </button>
                  <span>Recording by {q.audio.author ?? "a Tatoeba contributor"} (Tatoeba){q.audio.license ? ` · ${q.audio.license}` : ""}</span>
                </>
              )}
              <a href={q.source.url} target="_blank" rel="noreferrer" className="hover:text-ink">Sentence: Tatoeba #{q.sentenceId}</a>
            </div>
          </div>

          <ChoiceGrid choices={q.choices} picked={picked} correct={result?.original ?? null} disabled={!!picked} onPick={(c) => void pick(c)}
            render={(c) => <span className="jp text-2xl">{c}</span>} />

          {result && (
            <Verdict ok={result.correct ? true : result.note ? "partly" : false}>
              <p className="font-medium">
                {result.correct ? <>Matches the original: <span className="jp">{result.original}</span></>
                  : result.note ? <>Not the original, but not simply wrong either</>
                  : <>The original sentence uses <span className="jp">{result.original}</span>.</>}
              </p>
              {result.note && <p>{result.note}</p>}
              <p className="jp text-base">{result.before}<b className="text-m-mature">{result.original}</b>{result.after}</p>
              {result.grammar && (
                <p>
                  <Link to={`/grammar/${result.grammar.id}`} className="text-accent hover:underline">{result.grammar.pattern}</Link>
                  <span className="text-ink-soft"> — {result.grammar.meaning}</span>
                </p>
              )}
              {!result.correct && !result.note && (
                <p className="text-[11px] text-ink-faint">Graded against the real sentence. Another particle can sometimes fit with a different meaning; this drill checks which one the writer used.</p>
              )}
            </Verdict>
          )}
          <NextBar answered={!!result} onNext={() => void load()} />
          {!result && hasKeyboard() && <p className="text-center text-[11px] text-ink-faint">Press <kbd>1</kbd>–<kbd>4</kbd> to answer{q.audio ? <>, <kbd>R</kbd> to play the recording</> : null}.</p>}
        </div>
      )}
    </DrillFrame>
  );
}
