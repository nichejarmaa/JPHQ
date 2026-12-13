// Review card for kind 'convo': someone asks you a question (played aloud on arrival), you answer
// out loud (record yourself if you like) or type it, then compare with the answer you saved.
// Nothing checks the answer: you grade how easily it came.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { RATINGS } from "../../shared/model.ts";
import type { ReviewCard } from "../lib/types.ts";
import { interval } from "../lib/format.ts";
import { speak, voicesReady } from "../lib/speech.ts";
import { micAvailable, useRecorder } from "../lib/recorder.ts";
import { Button, cx } from "./ui.tsx";
import { credit, playNative } from "./NativeAudio.tsx";
import { listeningOff } from "../lib/listening.ts";
import { PlayButton } from "./Pitch.tsx";
import { useHear } from "../lib/hear.ts";
import { HearingNote, HeardResult, MicButton } from "./Voice.tsx";
import { ConvoCheckNote } from "./ConvoCheck.tsx";

const MAX_COUNTED_MS = 90_000;

export function ConvoReviewCard({ card, practice, onGrade }: { card: ReviewCard; practice: boolean; onGrade: (r: 1 | 2 | 3 | 4, ms: number) => void }) {
  const q = card.convo!;
  const [revealed, setRevealed] = useState(false);
  const [showEn, setShowEn] = useState(false);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const started = useRef(Date.now());
  const mic = useRecorder();
  const hear = useHear();
  const [checkGone, setCheckGone] = useState(false);
  // Whisper keeps your recording, so a separate recorder is only offered without it.
  const voice = hear.status === "ready";
  const recordToo = micAvailable() && !(voice && hear.hearer?.engine === "whisper");

  const ask = () => {
    if (q.audio) { void playNative(q.audio); return true; }
    return false;
  };
  // The question is asked aloud when the card arrives: its native recording, else the device voice.
  useEffect(() => {
    if (listeningOff()) return;
    if (ask()) return;
    let live = true;
    void voicesReady().then((ok) => { if (live && ok) speak(q.jp); });
    return () => { live = false; };
  }, [card.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const reveal = () => { mic.stop(); hear.stop(); setRevealed(true); };
  // Answering by voice shows your saved answer next to what was heard.
  useEffect(() => { if (hear.heard) setRevealed(true); }, [hear.heard]);
  const submit = (r: 1 | 2 | 3 | 4) => onGrade(r, Math.min(Date.now() - started.current, MAX_COUNTED_MS));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === "r" || e.key === "R") { e.preventDefault(); if (!ask()) speak(q.jp); return; }
      if (!revealed && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); reveal(); return; }
      if (revealed) {
        const r = RATINGS.find((x) => x.key === e.key);
        if (r) { e.preventDefault(); submit(r.value); }
        else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); submit(3); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-2xl mx-auto px-4 py-6 md:py-10">
          <div className="flex items-center justify-center gap-2 mb-6 text-xs">
            <span className="px-2 py-0.5 rounded-full bg-line/60 text-ink-soft">Conversation · Answer</span>
            {card.state === 0 && <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent">New</span>}
            {practice && <span className="px-2 py-0.5 rounded-full bg-line/60 text-ink-soft">Practice — schedule unchanged</span>}
          </div>

          <div className="text-center">
            <p lang="ja" className="jp text-3xl md:text-4xl leading-snug">{q.jp}</p>
            <div className="mt-3 flex items-center justify-center gap-3 text-xs text-ink-soft">
              {q.audio
                ? <button className="h-7 px-2 rounded-md border border-line hover:bg-paper" onClick={() => void playNative(q.audio!)}>▶ Ask again <kbd className="ml-1">R</kbd></button>
                : <PlayButton text={q.jp} />}
              {q.en && <button className="underline" onClick={() => setShowEn((v) => !v)}>{showEn ? "Hide" : "Show"} English</button>}
            </div>
            {(showEn || revealed) && q.en && <p className="mt-2 text-ink-soft">{q.en}</p>}
          </div>

          {!revealed && (
            <div className="mt-8 flex flex-col items-center gap-3">
              <p className="text-sm text-ink-soft">Answer out loud, as if they'd just asked you.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <MicButton hear={hear} label="Answer by voice" />
                {recordToo && (mic.recording
                  ? <Button variant="primary" onClick={mic.stop}>■ Stop</Button>
                  : <Button onClick={() => void mic.start()}>● {mic.url ? "Record again" : "Record my answer"}</Button>)}
                {mic.url && !mic.recording && <Button onClick={mic.play}>▶ Mine</Button>}
                {!typing && <Button variant="ghost" onClick={() => setTyping(true)}>Type it instead</Button>}
              </div>
              <HearingNote hear={hear} />
              {mic.recording && <p className="text-sm text-accent" aria-live="polite">Recording… answer, then press Stop.</p>}
              {mic.error && <p className="text-sm text-accent">{mic.error}</p>}
              {typing && (
                <textarea autoFocus lang="ja" rows={2} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Your answer"
                  placeholder="Type your answer in Japanese"
                  className="jp w-full max-w-md rounded-md border border-line bg-panel px-3 py-2 text-lg outline-none focus:border-ink-faint" />
              )}
            </div>
          )}

          {revealed && (
            <div className="mt-8 rounded-lg border border-line bg-panel p-4 space-y-3">
              {hear.heard && hear.hearer && <HeardResult heard={hear.heard} expected={q.answer} label={hear.hearer.label} logKey={`convo:${q.ref}`} />}
              {typed.trim() && (
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-ink-faint">You typed</p>
                  <p lang="ja" className="jp text-lg">{typed.trim()}</p>
                </div>
              )}
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-faint">Your saved answer</p>
                {q.answer
                  ? <p lang="ja" className="jp text-xl leading-relaxed">{q.answer}</p>
                  : <p className="text-sm text-ink-soft">No answer saved yet.</p>}
              </div>
              {q.check && !q.check.stale && !checkGone && <ConvoCheckNote q={q} onChange={() => setCheckGone(true)} />}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {mic.url && <Button className="h-7 text-xs" onClick={mic.play}>▶ What I said</Button>}
                <Link to={`/convo?q=${encodeURIComponent(q.ref)}`} className="text-accent hover:underline">Edit my answer</Link>
              </div>
              <p className="text-[11px] text-ink-faint">
                Grade how easily you answered: it doesn't have to match word for word. Your answer is your own and nothing has checked it.
                {q.audio && <> Question audio: {credit(q.audio)}.</>}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-line bg-panel px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto">
          {!revealed ? (
            <Button variant="primary" className="w-full h-12 text-base" onClick={reveal}>
              Show my answer <kbd className="!text-white/70 !border-white/30 ml-2">Space</kbd>
            </Button>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {RATINGS.map((r) => (
                <button key={r.value} onClick={() => submit(r.value)}
                  className={cx("h-14 rounded-md border flex flex-col items-center justify-center text-sm font-medium",
                    r.value === 3 ? "border-ink bg-ink text-paper" : "border-line hover:bg-paper")}>
                  {r.label}
                  <span className="text-[11px] font-normal opacity-70">
                    {card.intervals?.[r.value] != null && !practice ? interval(card.intervals[r.value]) : <kbd>{r.key}</kbd>}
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
