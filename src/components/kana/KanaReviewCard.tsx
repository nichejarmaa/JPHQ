// Review card for kind 'kana' (ref = the kana). Rendered entirely from shared/kana.ts:
//   kana_reading   — big kana → type its romaji (plain input, not converted to kana).
//   kana_listening — a native recording of a word plays (R replays) → pick the kana it starts with
//                    from 4 of the same script, look-alikes and sound-alikes preferred (keys 1–4).
//                    No recording, or it doesn't start in time: the synthetic voice says the kana.
//                    を is asked as the particle in a recorded phrase, and never by the synthetic
//                    voice (it would only say "o"): without the recording it waits for another try.
// The answer decides the suggested grade (Good / Again); any grade can still be chosen.
import { useEffect, useMemo, useRef, useState } from "react";
import { KANA, kanaAnswerOk, kanaInfo } from "../../../shared/kana.ts";
import { DIMENSIONS, RATINGS } from "../../../shared/model.ts";
import type { ReviewCard } from "../../lib/types.ts";
import { interval } from "../../lib/format.ts";
import { speak, voicesReady } from "../../lib/speech.ts";
import { Button, cx } from "../ui.tsx";
import { PlayButton } from "../Pitch.tsx";
import { VoiceNote } from "../VoiceNote.tsx";
import { KanaExamples } from "./KanaExamples.tsx";
import { HearInWord, HeardWordLine } from "./HeardWord.tsx";
import { firstHearing, noteFailed, rememberHeard, startWithin, takeHeard, type Heard } from "./heard.ts";
import { takeOver } from "../NativeAudio.tsx";
import { listeningOptions, looksAlike } from "./logic.ts";
import { Key, hasKeyboard } from "../Continue.tsx";

const MAX_COUNTED_MS = 90_000;

export function KanaReviewCard({ card, practice, onGrade, onCantListen }: { card: ReviewCard; practice: boolean; onGrade: (r: 1 | 2 | 3 | 4, ms: number) => void; onCantListen?: () => void }) {
  const kana = card.ref;
  const info = kanaInfo(kana);
  const listening = card.dimension === "kana_listening", particle = listening && kana === "を";
  const [revealed, setRevealed] = useState(false);
  const [verdict, setVerdict] = useState<boolean | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [voice, setVoice] = useState(true);
  const [heard, setHeard] = useState<Heard | null | undefined>(undefined); // undefined: loading; null: synthetic voice (を: no sound)
  const started = useRef(Date.now());
  const [attempt, setAttempt] = useState(0);
  const silent = particle && heard === null;
  const input = useRef<HTMLInputElement>(null);
  const options = useMemo(() => (listening ? listeningOptions(kana) : []), [kana, listening]);

  useEffect(() => {
    if (!listening) { input.current?.focus(); return; }
    let live = true, el: HTMLAudioElement | null = null;
    void firstHearing(() => takeHeard(kana), (h) => { if (!live) return false; el = h.el; takeOver(h.el); return true; }, noteFailed).then(async (r) => {
      if (!live) return;
      setHeard(r.heard);
      if (r.heard) { rememberHeard(kana, r.heard.word.audio.key); return; }
      if (particle) return;
      const ok = await voicesReady();
      if (!live) return;
      setVoice(ok);
      if (ok) speak(kana);
    });
    return () => { live = false; el?.pause(); };
  }, [card.id, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = () => { setHeard(undefined); setAttempt((n) => n + 1); };
  const replay = async () => {
    if (silent) { retry(); return; }
    if (!listening || heard === null) { speak(kana); return; }
    if (!heard) return; // still loading: it plays by itself
    takeOver(heard.el);
    if (await startWithin(heard.el) === "failed" && !revealed) { setHeard(null); if (!particle) speak(kana); }
  };

  const reveal = () => {
    if (revealed) return;
    if (silent) { retry(); return; } // nothing was heard, so there is nothing to answer
    if (listening) setVerdict(false); // revealed without choosing: didn't recognise it
    else {
      const v = input.current?.value.trim() ?? "";
      if (v) setVerdict(kanaAnswerOk(kana, v));
    }
    setRevealed(true);
  };
  const choose = (k: string) => {
    if (revealed || silent) return;
    setChoice(k);
    setVerdict(k === kana);
    setRevealed(true);
  };
  const submit = (r: 1 | 2 | 3 | 4) => onGrade(r, Math.min(Date.now() - started.current, MAX_COUNTED_MS));
  const suggested = verdict === false ? 1 : 3;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if ((e.key === "r" || e.key === "R") && !inInput) { e.preventDefault(); void replay(); return; }
      if (!revealed) {
        if (listening && /^[1-4]$/.test(e.key) && !inInput) { e.preventDefault(); const o = options[Number(e.key) - 1]; if (o) choose(o); return; }
        if (e.key === "Enter" || (e.key === " " && !inInput)) { e.preventDefault(); reveal(); }
        return;
      }
      const r = RATINGS.find((x) => x.key === e.key);
      if (r) { e.preventDefault(); submit(r.value); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); submit(suggested); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!info) return <p className="p-6 text-sm text-accent">Unknown kana “{kana}”.</p>;
  const similar = KANA.filter((k) => k.script === info.script && looksAlike(k.kana, kana)).slice(0, 4);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-2xl mx-auto px-4 py-6 md:py-10">
          <div className="flex items-center justify-center gap-2 mb-6 text-xs">
            <span className={cx("px-2 py-0.5 rounded-full", listening ? "bg-line/60 text-ink-soft" : "bg-reading-soft text-reading")}>
              {info.script === "hiragana" ? "Hiragana" : "Katakana"} · {DIMENSIONS[card.dimension].label}
            </span>
            {card.state === 0 && <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent">New</span>}
            {practice && <span className="px-2 py-0.5 rounded-full bg-line/60 text-ink-soft">Practice — schedule unchanged</span>}
          </div>

          {listening ? (
            <div className="flex flex-col items-center gap-3">
              {heard === null && !particle ? <PlayButton big text={kana} /> : (
                <button type="button" onClick={() => void replay()} disabled={heard === undefined} aria-label={silent ? "Try the recording again" : `Play the ${particle ? "phrase" : "word"} again (native recording)`} title="Native recording"
                  className="h-20 w-20 text-3xl rounded-full border border-m-mature/40 text-m-mature hover:bg-m-mature/10 disabled:opacity-50">{heard ? "▶" : silent ? "↻" : "…"}</button>
              )}
              <p className="text-sm text-ink-faint text-center">
                {particle ? <>Which <b className="text-ink">particle</b> do you hear in the phrase?</>
                  : heard === null ? <>Which {info.script} did you hear?</>
                  : <>Which {info.script} do you hear at the <b className="text-ink">{info.romaji === "n" ? "end" : "start"}</b> of the word?</>}{hasKeyboard() && <> <kbd>1</kbd>–<kbd>4</kbd> · <kbd>R</kbd> replays</>}</p>
              {silent ? <p role="status" className="text-sm text-accent text-center">The recording couldn&apos;t play. Try again, or press &quot;Can&apos;t listen now&quot;.</p>
                : heard === null ? <VoiceNote /> : <p className="text-[11px] text-ink-faint">{heard ? `Native recording of a ${particle ? "phrase" : "word"}` : "Loading a native recording…"}</p>}
              {!voice && <p className="text-sm text-accent text-center">No Japanese voice is installed on this device. Add one in your system's speech settings; you can still reveal the answer.</p>}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full max-w-md mt-2">
                {options.map((o, i) => (
                  <button
                    key={o}
                    onClick={() => choose(o)}
                    disabled={revealed || silent}
                    className={cx(
                      "relative disabled:cursor-default h-20 rounded-lg border text-4xl jp",
                      !revealed && (silent ? "border-line opacity-50" : "border-line bg-panel hover:border-ink-faint"),
                      revealed && o === kana && "border-m-mature bg-m-mature/10",
                      revealed && o === choice && o !== kana && "border-accent bg-accent-soft",
                      revealed && o !== kana && o !== choice && "border-line opacity-50",
                    )}
                  >
                    <span lang="ja">{o}</span>
                    <Key className="absolute left-1.5 top-1.5">{i + 1}</Key>
                    {revealed && <span className="absolute right-1.5 bottom-1 text-[11px] text-ink-faint font-sans">{kanaInfo(o)?.romaji}</span>}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div lang="ja" className="jp text-center leading-none text-8xl md:text-9xl">{kana}</div>
              <div className="mt-6 max-w-xs mx-auto">
                <input
                  ref={input}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={revealed}
                  placeholder="type its reading in romaji"
                  aria-label="Reading in romaji"
                  className={cx(
                    "w-full h-11 rounded-md border bg-panel text-center text-lg outline-none",
                    verdict === true && "border-m-mature", verdict === false && "border-accent", verdict === null && "border-line focus:border-ink-faint",
                  )}
                />
                {verdict !== null && (
                  <p className={cx("mt-1 text-center text-sm", verdict ? "text-m-mature" : "text-accent")}>{verdict ? "Correct" : "Not quite"}</p>
                )}
              </div>
            </>
          )}

          {revealed && (
            <div className="mt-8 border-t border-line pt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-center gap-3">
                {listening && <span lang="ja" className="jp text-5xl">{kana}</span>}
                <span className="text-3xl font-semibold">{info.romaji === "-" ? "long vowel mark" : info.romaji}</span>
                {info.alt.length > 0 && <span className="text-sm text-ink-faint">also {info.alt.filter((a) => /^[a-z']+$/.test(a)).join(", ")}</span>}
                {!heard && !particle && <PlayButton text={kana} />}
              </div>
              {listening && heard && <HeardWordLine kana={kana} word={heard.word} at={heard.at} />}
              {listening && choice && choice !== kana && (
                <p className="text-center text-sm text-ink-soft">
                  You picked <span lang="ja" className="jp text-lg">{choice}</span> ({kanaInfo(choice)?.romaji})
                </p>
              )}
              {similar.length > 0 && (
                <p className="text-center text-xs text-ink-faint">
                  Don&apos;t confuse with{" "}
                  {similar.map((s) => <span key={s.kana} className="mx-1"><span lang="ja" className="jp text-base text-ink-soft">{s.kana}</span> {s.romaji}</span>)}
                </p>
              )}
              {!listening && <HearInWord kana={kana} className="text-center" />}
              <KanaExamples kana={kana} limit={2} className="max-w-sm mx-auto" />
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-line bg-panel px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto">
          {!revealed ? (
            <div className="flex gap-2">
              {listening && onCantListen && <Button className="h-12 shrink-0" onClick={onCantListen} title="Set listening cards aside for an hour; they stay due">Can't listen now</Button>}
              <Button variant="primary" className="flex-1 h-12 text-base" onClick={reveal}>
                {silent ? "Try again" : listening ? "Don't know — show" : "Check"} <Key className="!text-white/70 !border-white/30 ml-2">{listening ? "Space" : "Enter"}</Key>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {RATINGS.map((r) => (
                <button
                  key={r.value}
                  onClick={() => submit(r.value)}
                  className={cx(
                    "h-14 rounded-md border flex flex-col items-center justify-center text-sm font-medium",
                    r.value === suggested ? "border-ink bg-ink text-paper" : "border-line hover:bg-paper",
                  )}
                >
                  {r.label}
                  <span className="text-[11px] font-normal opacity-70">
                    {card.intervals?.[r.value] != null && !practice ? interval(card.intervals[r.value]) : <Key>{r.key}</Key>}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
