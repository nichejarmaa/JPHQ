// Settings → Speech input: set up (PC: download Whisper) and try speaking into the app.
import { useEffect, useState } from "react";
import { hearerLoadError, useHear } from "../lib/hear.ts";
import { micProblem } from "../lib/mic.ts";
import { Button, Section } from "./ui.tsx";
import { HearingNote, HeardResult, MicButton } from "./Voice.tsx";
import { MicPicker } from "./MicPicker.tsx";

type W = typeof import("../lib/whisper.ts");

export function SpeechInputPanel() {
  const hear = useHear();
  const [w, setW] = useState<W | null>(null);
  const [size, setSize] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ loaded: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (import.meta.env.VITE_TARGET !== "mobile") void micProblem().then(setProblem); }, []);

  useEffect(() => {
    if (import.meta.env.VITE_TARGET === "mobile") return;
    void import("../lib/whisper.ts").then(async (m) => { setW(m); setSize(await m.whisperDownloadSize()); });
  }, []);

  const download = async () => {
    if (!w) return;
    setBusy(true); setErr(null); setProgress(null);
    try { await w.downloadWhisper((loaded) => setProgress({ loaded })); await hear.refresh(); }
    catch (e) { setErr(`Download failed: ${(e as Error).message}`); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!w || !confirm("Delete the speech model from this PC? You can download it again any time.")) return;
    await w.removeWhisper(); hear.reset(); await hear.refresh();
  };

  return (
    <div>
      <Section id="speech" title="Speech input">
        <div className="space-y-3 text-sm">
          {hear.hearer?.engine === "android" && (
            <p className="text-ink-soft">
              Speak instead of typing: in conversation cards, Speaking practice, and when writing an answer. The phone app
              uses Android's own speech recognition. It works offline if your phone has offline Japanese speech recognition
              (Android settings → speech recognition / Google voice typing → offline languages); otherwise your
              phone's speech service may send the audio to Google to recognise it.
            </p>
          )}
          {hear.hearer?.engine === "whisper" && (
            <>
              <p className="text-ink-soft">
                Speak instead of typing: in conversation cards, Speaking practice, and when writing an answer. On the PC this
                uses <a className="underline" href={w?.WHISPER.source} target="_blank" rel="noreferrer">{w?.WHISPER.name}</a>, a
                speech-recognition model that runs on this computer (on the graphics card when it can). It is downloaded once
                from Hugging Face, then works offline. Nothing you say leaves the PC.
              </p>
              {hear.status === "needs-download" && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" disabled={busy} onClick={() => void download()}>
                    {busy ? "Downloading…" : `Download speech model${size ? ` (about ${size} MB)` : ""}`}
                  </Button>
                  {busy && progress && (
                    <span className="text-xs text-ink-soft tabular-nums" aria-live="polite">{Math.round(progress.loaded / 1e6)} MB so far</span>
                  )}
                </div>
              )}
              {hear.status === "ready" && (
                <p className="text-xs text-ink-soft">
                  Downloaded{w?.whisperDevice() ? ` · runs on the ${w.whisperDevice() === "webgpu" ? "graphics card" : "processor"}` : ""}.{" "}
                  <button className="underline" onClick={() => void remove()}>Delete it</button>
                </p>
              )}
            </>
          )}
          {hear.status === "unavailable" && (
            <p className="text-ink-soft">
              Speech input isn't available here.{" "}
              {hearerLoadError()
                ? <>Its files didn't load ({hearerLoadError()}). Reload the page, or close and reopen the app.{" "}
                    <button className="underline" onClick={() => location.reload()}>Reload</button></>
                : problem ?? "This device or browser has no microphone access."}
            </p>
          )}
          {hear.status !== "unavailable" && problem && <p className="text-sm text-accent">{problem}</p>}
          {err && <p className="text-sm text-accent">{err}</p>}

          {/* The microphone for every recording on the PC (Whisper, speaking drills, conversation cards). */}
          {import.meta.env.VITE_TARGET !== "mobile" && hear.status && hear.status !== "unavailable" && (
            <div className="rounded-md border border-line p-3"><MicPicker /></div>
          )}

          {hear.status === "ready" && (
            <div className="space-y-2 rounded-md border border-line p-3">
              <p className="text-xs text-ink-soft">Try it: say something in Japanese, like こんにちは、元気ですか。</p>
              <MicButton hear={hear} label="Try it" />
              <HearingNote hear={hear} />
              {hear.heard && hear.hearer && <HeardResult heard={hear.heard} label={hear.hearer.label} />}
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}
