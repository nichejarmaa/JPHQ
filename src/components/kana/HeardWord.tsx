// The recorded word behind a kana's sound: shown after a listening card is answered, and by the
// "Hear it in a word" button.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../../lib/api.ts";
import type { HeardWord, HeardWords } from "../../../server/kanaListen.ts";
import { NativeAudio, WordAudioCredit, takeOver } from "../NativeAudio.tsx";
import { Button } from "../ui.tsx";
import { firstHearing, noteFailed, rememberHeard, takeHeard, type Heard } from "./heard.ts";

export function HeardWordLine({ kana, word, at, className = "" }: { kana: string; word: HeardWord; at: HeardWords["at"]; className?: string }) {
  const mark = <mark className="bg-accent-soft text-accent rounded px-0.5">{word.part}</mark>;
  const from = at === "end" ? word.reading.length - word.part.length : word.reading.indexOf(word.part);
  return (
    <div className={`space-y-1 text-center ${className}`}>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <Link to={`/word/${word.id}`} lang="ja" className="jp text-3xl hover:text-accent">{word.reading.slice(0, from)}{mark}{word.reading.slice(from + word.part.length)}</Link>
        {word.text !== word.reading && <span lang="ja" className="jp text-sm text-ink-faint">{word.text}</span>}
        <NativeAudio audio={word.audio} />
      </div>
      <p className="text-sm text-ink-soft">{word.gloss}</p>
      {word.part !== kana && (
        <p className="text-xs text-ink-faint">
          <span lang="ja" className="jp">{word.part}</span> and <span lang="ja" className="jp">{kana}</span> are the same sound in hiragana and katakana.
        </p>
      )}
      <WordAudioCredit audio={word.audio} />
    </div>
  );
}

/** Plays a recorded word (for を, a phrase) with this kana and shows it; another each time. Nothing for kana without one. */
export function HearInWord({ kana, className = "" }: { kana: string; className?: string }) {
  const { data } = useApi<HeardWords>(`/kana/heard?kana=${encodeURIComponent(kana)}`);
  const [heard, setHeard] = useState<Heard | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const el = useRef<HTMLAudioElement | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    setHeard(null); setState("idle");
    return () => { live.current = false; el.current?.pause(); };
  }, [kana]);
  if (!data?.words.length) return null;
  const what = data.at === "particle" ? "phrase" : "word";
  const play = async () => {
    setState("loading");
    const r = await firstHearing(() => takeHeard(kana), (h) => { if (!live.current) return false; el.current = h.el; takeOver(h.el); return true; }, noteFailed);
    if (!live.current) return;
    setState(r.heard ? "idle" : "failed");
    if (r.heard) { setHeard(r.heard); rememberHeard(kana, r.heard.word.audio.key); }
  };
  return (
    <div className={className}>
      <Button className="h-8 text-xs" disabled={state === "loading"} onClick={() => void play()}>▶ {state === "loading" ? "Loading…" : heard ? `Another ${what}` : `Hear it in a ${what}`}</Button>
      {state === "failed" && <p className="mt-1 text-xs text-ink-faint">The recording couldn&apos;t be loaded.</p>}
      {heard && <HeardWordLine kana={kana} word={heard.word} at={heard.at} className="mt-2" />}
    </div>
  );
}
