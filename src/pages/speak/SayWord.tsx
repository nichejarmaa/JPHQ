// Say the word: a word you study, shown in Japanese (say its reading) or in English (say the
// Japanese), alternating. Speech recognition hears it and the server checks it by reading
// (server/speaking.ts). Only the first try of each word counts in practice_log; retries are free.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { useHear } from "../../lib/hear.ts";
import type { SpokenCheck } from "../../../server/speech.ts";
import type { SpeakWord } from "../../../server/speaking.ts";
import { Button, ErrorNote, Loading, Page, Section, cx } from "../../components/ui.tsx";
import { HearingNote, MicButton } from "../../components/Voice.tsx";
import { WordVoice, speakWord } from "../../components/NativeAudio.tsx";
import { Pitch } from "../../components/Pitch.tsx";
import { SpeakTabs } from "./shared.tsx";
import { hasKeyboard } from "../../components/Continue.tsx";

type Result = SpokenCheck & { correct: boolean; reading: string };

export function SayWord() {
  const { data: words, error, reload } = useApi<SpeakWord[]>("/speakdrills/words?limit=20");
  const hear = useHear();
  const [i, setI] = useState(0);
  const [tries, setTries] = useState(0);
  const [shown, setShown] = useState(false); // answer shown without saying it: that word doesn't count
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tally, setTally] = useState({ right: 0, done: 0 });
  const t0 = useRef(Date.now());
  const w = words?.[i];
  const mode: "ja" | "en" = i % 2 ? "en" : "ja";

  useEffect(() => {
    if (!hear.heard || !w) return;
    const counts = tries === 0 && !shown;
    setErr(null);
    api<Result>("/speakdrills/say", { body: { wordId: w.id, heard: hear.heard.texts, mode, log: counts, ms: Date.now() - t0.current } })
      .then((r) => {
        setResult(r);
        setTries((n) => n + 1);
        if (counts) setTally((t) => ({ right: t.right + (r.correct ? 1 : 0), done: t.done + 1 }));
      })
      .catch((e) => setErr((e as Error).message));
  }, [hear.heard]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = () => {
    hear.reset();
    setResult(null); setTries(0); setShown(false); setErr(null);
    t0.current = Date.now();
    setI((n) => n + 1);
  };
  const again = () => { hear.reset(); setResult(null); };

  // Space: speak / done speaking. Enter: next word once answered. R: hear the word.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || !w) return;
      if (e.key === " " && hear.status === "ready") {
        e.preventDefault();
        if (hear.state === "listening") hear.stop(); else if (hear.state === "idle" && !result) hear.start();
      } else if (e.key === "Enter" && (result || shown)) { e.preventDefault(); next(); }
      else if ((e.key === "r" || e.key === "R") && (result || shown)) speakWord(w.reading, w.audio, w.patterns[0]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const page = (body: React.ReactNode) => (
    <Page title="Speaking" actions={tally.done > 0 && <span className="text-sm text-ink-soft tabular-nums">{tally.right} / {tally.done} right first time</span>}>
      <SpeakTabs />
      <p className="text-sm text-ink-soft mb-4 max-w-2xl">
        Say words you study out loud: a Japanese word (say how it's read) or its English meaning (say the Japanese), weak and due words first.
        Speech recognition checks it by reading. A drill: your review schedule doesn't change.
      </p>
      {body}
    </Page>
  );

  if (error) return page(<ErrorNote error={error} />);
  if (!words || hear.status === null) return page(<Loading />);
  if (hear.status !== "ready") return page(<NeedsHearing status={hear.status} />);
  if (!words.length) return page(<p className="text-sm text-ink-soft">You aren't studying any words yet. Add some from <Link className="underline" to="/">Today</Link> or <Link className="underline" to="/dictionary">Words</Link>.</p>);
  if (!w) {
    return page(
      <Section title="Round done">
        <p className="text-sm">{tally.right} of {tally.done} right first time.</p>
        <Button className="mt-3" variant="primary" onClick={() => { setTally({ right: 0, done: 0 }); setI(0); void reload(); }}>Another round</Button>
      </Section>,
    );
  }

  const answered = result || shown;
  return page(
    <div className="max-w-2xl space-y-4">
      <Section title={`Word ${i + 1} of ${words.length} · ${mode === "ja" ? "say how it's read" : "say it in Japanese"}`}>
        <div className="py-4 text-center">
          {mode === "ja"
            ? <p lang="ja" className="jp text-5xl">{w.text}</p>
            : <p className="text-2xl">{w.gloss}</p>}
          {!w.studied && <p className="text-xs text-ink-faint mt-2">From the N5 list</p>}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {!result && <MicButton hear={hear} label="Say it" />}
          {!answered && hear.state === "idle" && <Button variant="ghost" onClick={() => setShown(true)}>Show the answer</Button>}
        </div>
        <div className="mt-2 text-center"><HearingNote hear={hear} /></div>
        {!answered && hasKeyboard() && <p className="mt-2 text-center text-xs text-ink-faint"><kbd>Space</kbd> speak / done</p>}
      </Section>

      {err && <ErrorNote error={err} />}
      {answered && (
        <Section title={result ? (result.correct ? "Right" : result.score >= 75 ? "Close" : "Not quite") : "Answer"}>
          {result && (
            <div className="mb-3">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[11px] uppercase tracking-wide text-ink-faint">Heard</span>
                <span lang="ja" className="jp text-lg">{result.heard || "(nothing)"}</span>
                {hear.heard?.audioUrl && <button className="text-xs text-ink-soft underline" onClick={() => void new Audio(hear.heard!.audioUrl).play()}>▶ yours</button>}
              </div>
              {!result.correct && (
                <p lang="ja" className="jp text-base" aria-label="Reading comparison">
                  {result.diff.map((p, k) => (
                    <span key={k} className={cx(p.t === "missing" && "text-accent underline decoration-dotted", p.t === "extra" && "text-reading line-through")}>{p.text}</span>
                  ))}
                  <span className="ml-2 text-xs text-ink-soft font-sans">{result.score}% of the reading. <span className="text-accent">Underlined</span>: not heard; <span className="text-reading line-through">struck</span>: heard instead.</span>
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link to={`/word/${w.id}`} lang="ja" className="jp text-3xl hover:text-accent">{w.text}</Link>
            {w.text !== w.reading && <span lang="ja" className="jp text-xl text-reading">{w.reading}</span>}
            <WordVoice text={w.reading} audio={w.audio} accent={w.patterns[0]} />
          </div>
          <p className="mt-1 text-sm text-ink-soft">{w.gloss}</p>
          {w.patterns.length > 0 && <div className="mt-3"><Pitch reading={w.reading} patterns={w.patterns} /></div>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={next}>Next</Button>
            {result && !result.correct && <Button onClick={again}>Try again</Button>}
          </div>
          {hasKeyboard() && <p className="mt-2 text-xs text-ink-faint"><kbd>Enter</kbd> next · <kbd>R</kbd> hear it</p>}
          {result && hear.hearer && (
            <p className="mt-3 text-[11px] text-ink-faint">
              {hear.hearer.label}. Checked by reading, so a word that sounds the same counts (橋 for 箸), and pitch accent isn't judged here; the Pitch accent tab does that.
              Recognisers guess the likeliest Japanese, so this tells you you'd be understood more than how perfect it sounded.
              {tries > 1 && " Only your first try counts toward accuracy."}
            </p>
          )}
        </Section>
      )}
    </div>,
  );
}

// Why speaking can't start here, and what would fix it.
export function NeedsHearing({ status }: { status: "needs-download" | "unavailable" }) {
  if (status === "needs-download") {
    return (
      <Section title="Set up speech input first">
        <p className="text-sm text-ink-soft">
          On the PC, speech recognition runs on this computer with Whisper, which is downloaded once (250–600 MB, depending on your graphics card).
          Nothing you say leaves the PC.
        </p>
        <Link to="/settings#speech" className="mt-3 inline-flex items-center h-8 px-3 rounded-md bg-accent text-white text-sm font-medium hover:brightness-110">Set up speech input</Link>
      </Section>
    );
  }
  return (
    <Section title="Speech recognition isn't available here">
      <p className="text-sm text-ink-soft">
        {import.meta.env.VITE_TARGET === "mobile"
          ? "This phone has no speech recogniser the app can use. Install or turn on Google's or Samsung's voice input (search Settings for “voice input”), then come back."
          : "This browser can't run the speech model. Use the desktop app, or a recent Chrome or Edge."}
        {" "}The Shadow and Pitch accent tabs only need a microphone.
      </p>
    </Section>
  );
}
