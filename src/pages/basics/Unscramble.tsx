// Unscramble (並べ替え): tap the pieces of a real sentence in order. Tap a placed piece to take it back.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api.ts";
import { ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { playNative } from "../../components/NativeAudio.tsx";
import { audioUrl } from "../../../server/audio.ts";
import type { answerUnscramble, unscrambleQuestion } from "../../../server/basics/unscramble.ts";
import { DrillFrame, NextBar, Segmented, Verdict, useDrillKeys, useParam, useSession, useTimer } from "./shared.tsx";
import { Key } from "../../components/Continue.tsx";

type Question = Awaited<ReturnType<typeof unscrambleQuestion>>;
type Result = Awaited<ReturnType<typeof answerUnscramble>>;
type Piece = Question["pieces"][number];

function Furi({ p, on }: { p: Piece; on: boolean }) {
  return on && p.reading !== p.text ? <ruby>{p.text}<rt className="text-[10px] text-reading">{p.reading}</rt></ruby> : <>{p.text}</>;
}

export function UnscrambleDrill() {
  const [size, setSize] = useParam("size", ["short", "long"] as const, "short");
  const [furigana, setFurigana] = useState(() => localStorage.getItem("jhq.basics.furigana") !== "0");
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<number[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const session = useSession();
  const timer = useTimer();

  const load = useCallback(async () => {
    setQ(null); setPlaced([]); setResult(null);
    try {
      setQ(await api<Question>(`/basics/unscramble/question?size=${size}`));
      setError(null); timer.reset();
    } catch (e) { setError((e as Error).message); }
  }, [size]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const play = () => { if (q?.audio) void playNative({ audioId: q.audio.id, author: q.audio.author, license: q.audio.license, url: audioUrl(q.audio.id) }); };
  const full = !!q && placed.length === q.pieces.length;
  const submit = async () => {
    if (!q || !full || result) return;
    try {
      const r = await api<Result>("/basics/unscramble/answer", { body: { sentenceId: q.sentenceId, order: placed.map((i) => q.pieces[i].text), ms: timer.ms() } });
      setResult(r); session.record(r.correct);
      if (q.audio) play();
    } catch (e) { setError((e as Error).message); }
  };
  useDrillKeys({ answered: !!result, next: () => void load(), submit: full ? () => void submit() : undefined, replay: result ? play : undefined });

  const filters = (
    <div className="flex flex-wrap items-center gap-3">
      <Segmented value={size} onChange={setSize} options={[{ value: "short", label: "3–5 pieces" }, { value: "long", label: "5–7 pieces" }]} />
      <label className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
        <input type="checkbox" checked={furigana} onChange={(e) => { setFurigana(e.target.checked); localStorage.setItem("jhq.basics.furigana", e.target.checked ? "1" : "0"); }} /> Furigana
      </label>
    </div>
  );

  return (
    <DrillFrame title="Unscramble" jp="並べ替え" stats={session.stats} filters={filters}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-5 space-y-4">
            {q.en && <p className="text-center text-sm text-ink-soft">{q.en}</p>}
            <div className={cx("min-h-16 rounded-md border-2 border-dashed px-2 py-2 flex flex-wrap items-end gap-1.5 justify-center",
              result ? (result.correct ? "border-m-mature/60" : "border-accent/50") : "border-line")}>
              {placed.length === 0 && <span className="self-center text-sm text-ink-faint">Tap the pieces in order</span>}
              {placed.map((i, n) => (
                <button key={n} type="button" disabled={!!result} onClick={() => setPlaced((p) => p.filter((_, k) => k !== n))}
                  className="jp text-xl px-2 py-1 rounded-md bg-paper border border-line hover:border-accent" lang="ja">
                  <Furi p={q.pieces[i]} on={furigana} />
                </button>
              ))}
              {placed.length > 0 && <span className="jp text-xl self-center">{q.end}</span>}
            </div>
            <div className="flex flex-wrap gap-1.5 justify-center">
              {q.pieces.map((p, i) => (
                <button key={i} type="button" disabled={!!result || placed.includes(i)} onClick={() => setPlaced((x) => [...x, i])}
                  className={cx("jp text-xl px-2 py-1 rounded-md border", placed.includes(i) ? "invisible" : "border-line bg-panel hover:bg-paper")} lang="ja">
                  <Furi p={p} on={furigana} />
                </button>
              ))}
            </div>
          </div>
          {result && (
            <Verdict ok={result.correct}>
              <p className="font-medium">{result.correct ? "Right." : "The sentence is:"}</p>
              <p className="jp text-lg" lang="ja">{result.pieces.map((p, i) => <span key={i}><Furi p={p} on={furigana} />{i < result.pieces.length - 1 && <span className="text-ink-faint mx-0.5">·</span>}</span>)}{result.end}</p>
              {q.audio && (
                <p className="flex flex-wrap items-center gap-2 text-[11px] text-ink-faint">
                  <button type="button" onClick={play} className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-line text-xs text-ink-soft hover:bg-paper">▶ Native recording <Key>R</Key></button>
                  Recording by {q.audio.author ?? "a Tatoeba contributor"} (Tatoeba){q.audio.license ? ` · ${q.audio.license}` : ""}
                </p>
              )}
              <a href={q.source.url} target="_blank" rel="noreferrer" className="text-[11px] text-ink-faint hover:text-ink">Sentence: Tatoeba #{q.sentenceId}</a>
            </Verdict>
          )}
          <NextBar answered={!!result} onNext={() => void load()} onSubmit={() => void submit()} canSubmit={full} />
        </div>
      )}
    </DrillFrame>
  );
}
