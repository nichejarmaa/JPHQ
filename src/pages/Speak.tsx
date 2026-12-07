// Speaking practice (shadowing): hear a native recording of a sentence made of words you study,
// record yourself saying it, and compare: both recordings back to back, and both pitch contours
// (the rise and fall of Japanese pitch accent) on one chart. You judge the result; the chart and
// the rough "pitch shape match" help you hear what to fix. Nothing leaves the device.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api.ts";
import { clipAvailable, clipBytes } from "../lib/clip.ts";
import { contour, shapeMatch, type Contour } from "../lib/pitch.ts";
import { credit, playNative, type NativeAudioInfo } from "../components/NativeAudio.tsx";
import { Button, ErrorNote, Loading, Page, Section, cx } from "../components/ui.tsx";
import { useHear } from "../lib/hear.ts";
import { HearingNote, HeardResult, MicButton } from "../components/Voice.tsx";

interface Sentence {
  id: number; jp: string; en: string | null; reading: string;
  audio: NativeAudioInfo | null;
  source: { name: string; url: string };
}
interface Take { url: string; contour: Contour; ms: number }

const ROUND = 10;

export function Speak() {
  const [params] = useSearchParams();
  const word = Number(params.get("word")) || undefined;
  const [list, setList] = useState<Sentence[] | null>(null);
  const [i, setI] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setList(null); setI(0); setError(null);
    try {
      const q = new URLSearchParams({ limit: String(ROUND), recorded: "1", maxLength: "30", ...(word ? { entryId: String(word) } : {}) });
      setList((await api<Sentence[]>(`/reader/listen/sentences?${q}`)).filter((s) => s.audio));
    } catch (e) { setError((e as Error).message); }
  }, [word]);
  useEffect(() => { void load(); }, [load]);

  if (!clipAvailable()) {
    return <Page title="Speaking"><p className="text-sm text-ink-soft">Speaking practice needs the desktop app, the phone app, or the app served by your PC.</p></Page>;
  }
  if (error) return <Page title="Speaking"><ErrorNote error={error} /></Page>;
  if (!list) return <Page title="Speaking"><Loading /></Page>;
  if (!list.length) {
    return (
      <Page title="Speaking">
        <p className="text-sm text-ink-soft">
          No recorded sentences use the words you study yet{word ? " (with this word)" : ""}. Add words from <Link className="underline" to="/dictionary">Words</Link> first;
          sentences with a native Tatoeba recording show up here.
        </p>
      </Page>
    );
  }
  const s = list[i];
  return (
    <Page title="Speaking">
      <p className="text-sm text-ink-soft mb-4 max-w-2xl">
        Listen, then say the sentence the same way: same rhythm, same rise and fall. Record yourself and compare.
        Sentences use words you study, each with a native recording from Tatoeba. Your recordings stay on this device and are discarded when you move on.
      </p>
      {i < list.length
        ? <Attempt key={s.id} s={s} n={i + 1} of={list.length} next={() => setI(i + 1)} />
        : null}
    </Page>
  );
}

function Attempt({ s, n, of, next }: { s: Sentence; n: number; of: number; next: () => void }) {
  const [native, setNative] = useState<Contour | null>(null);
  const [nativeError, setNativeError] = useState<string | null>(null);
  const [take, setTake] = useState<Take | null>(null);
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [showReading, setShowReading] = useState(false);
  const [showEn, setShowEn] = useState(false);
  const [rate, setRate] = useState(1);
  const rec = useRef<{ r: MediaRecorder; stop: () => void } | null>(null);
  const hear = useHear();

  // Native contour, worked out once per sentence.
  useEffect(() => {
    let live = true;
    void clipBytes(s.audio!.audioId).then(decode).then((c) => live && setNative(c)).catch((e) => live && setNativeError((e as Error).message));
    return () => { live = false; };
  }, [s.audio]);
  useEffect(() => () => { rec.current?.stop(); if (take) URL.revokeObjectURL(take.url); }, [take]);

  const playMine = () => take && new Audio(take.url).play();
  const playBoth = async () => {
    const a = await playNative(s.audio!, rate);
    if (a) a.onended = () => void playMine();
  };

  const start = async () => {
    setMicError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      setMicError((e as Error).name === "NotAllowedError"
        ? "Microphone access was refused. Allow it for Japanese HQ (system or app settings) and try again."
        : `No microphone: ${(e as Error).message}`);
      return;
    }
    const r = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const began = performance.now();
    r.ondataavailable = (e) => chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      const blob = new Blob(chunks, { type: r.mimeType });
      try {
        const c = await decode(await blob.arrayBuffer());
        setTake({ url: URL.createObjectURL(blob), contour: c, ms: performance.now() - began });
      } catch (e) { setMicError(`Couldn't read the recording: ${(e as Error).message}`); }
    };
    // Stops by itself after a generous limit, in case you forget.
    const limit = setTimeout(() => r.state === "recording" && r.stop(), Math.min(15_000, 3000 + 3000 * (native?.duration ?? 3)));
    rec.current = { r, stop: () => { clearTimeout(limit); if (r.state === "recording") r.stop(); } };
    r.start();
    setRecording(true);
  };

  const rate_ = async (ok: boolean) => {
    const score = native && take ? shapeMatch(native, take.contour) : null;
    await api("/speaking", { body: { sentenceId: s.id, ok, score } }).catch(() => {});
    next();
  };

  const score = native && take ? shapeMatch(native, take.contour) : null;
  return (
    <div className="space-y-4">
      <Section title={`Sentence ${n} of ${of}`}>
        <p lang="ja" className="jp text-2xl leading-relaxed">{s.jp}</p>
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-ink-soft">
          <button className="underline" onClick={() => setShowReading((v) => !v)}>{showReading ? "Hide" : "Show"} reading</button>
          <button className="underline" onClick={() => setShowEn((v) => !v)}>{showEn ? "Hide" : "Show"} English</button>
          <a className="underline" href={s.source.url} target="_blank" rel="noreferrer">Tatoeba #{s.id}</a>
        </div>
        {showReading && <p lang="ja" className="jp mt-1 text-ink-soft">{s.reading}</p>}
        {showEn && s.en && <p className="mt-1 text-ink-soft">{s.en}</p>}
        <p className="mt-2 text-[11px] text-ink-faint">{credit(s.audio!)}</p>
      </Section>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void playNative(s.audio!, rate)}>▶ Native</Button>
        <select value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Speed" className="h-8 rounded-md border border-line bg-panel px-2 text-sm">
          <option value={1}>Normal speed</option><option value={0.8}>Slower (0.8×)</option><option value={0.65}>Slow (0.65×)</option>
        </select>
        {recording
          ? <Button variant="primary" onClick={() => rec.current?.stop()}>■ Stop recording</Button>
          : <Button variant="primary" onClick={() => void start()}>● {take ? "Record again" : "Record yourself"}</Button>}
        {take && <Button onClick={playMine}>▶ Mine</Button>}
        {take && <Button onClick={() => void playBoth()}>▶ Native, then mine</Button>}
      </div>
      {recording && <p className="text-sm text-accent" aria-live="polite">Recording… say the sentence, then press Stop.</p>}
      {hear.status && hear.status !== "unavailable" && (
        <Section title="Was it understood?">
          <p className="text-xs text-ink-soft mb-2">Say the sentence and see what speech recognition makes of it, compared by reading.</p>
          <MicButton hear={hear} label="Say it" />
          <div className="mt-2"><HearingNote hear={hear} /></div>
          {hear.heard && hear.hearer && <div className="mt-2"><HeardResult heard={hear.heard} expected={s.jp} label={hear.hearer.label} logKey={`sentence:${s.id}`} /></div>}
        </Section>
      )}
      {micError && <p className="text-sm text-accent">{micError}</p>}

      <Section title="Pitch">
        {nativeError
          ? <p className="text-sm text-ink-soft">Couldn't load the native recording for the chart ({nativeError}). You can still listen and compare by ear.</p>
          : <PitchChart native={native} mine={take?.contour ?? null} />}
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-ink-soft">
          {native && <span><Swatch native /> Native · {native.duration.toFixed(1)} s</span>}
          {take && <span><Swatch /> You · {take.contour.duration.toFixed(1)} s{native ? ` (${tempo(native.duration, take.contour.duration)})` : ""}</span>}
          {score !== null && <span>Pitch shape match: <b className="text-ink">{score}%</b> <span className="text-ink-faint">(rough guide)</span></span>}
        </div>
        <p className="mt-2 text-[11px] text-ink-faint">
          Lines show pitch going up and down, in semitones from each speaker's own normal pitch, so a deep and a high voice line up.
          Gaps are silence or sounds without voice (like s, k, t). It shows intonation and timing only; it can't check individual sounds, so listen back too.
        </p>
      </Section>

      {take && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-soft mr-1">How was it?</span>
          <Button variant="primary" onClick={() => void rate_(true)}>Sounded right</Button>
          <Button onClick={() => void rate_(false)}>Needs work</Button>
        </div>
      )}
      {!take && <button className="text-xs text-ink-soft underline" onClick={next}>Skip this sentence</button>}
    </div>
  );
}

async function decode(buf: ArrayBuffer): Promise<Contour> {
  const ctx = new AudioContext();
  try {
    const audio = await ctx.decodeAudioData(buf);
    return contour(audio.getChannelData(0), audio.sampleRate);
  } finally { void ctx.close(); }
}

const tempo = (native: number, mine: number) => {
  const r = mine / native;
  return Math.abs(r - 1) < 0.15 ? "about the same pace" : r > 1 ? `${Math.round((r - 1) * 100)}% slower` : `${Math.round((1 - r) * 100)}% faster`;
};

const Swatch = ({ native = false }: { native?: boolean }) =>
  <span className={cx("inline-block w-3 h-0.5 align-middle mr-1", native ? "bg-m-mature" : "bg-accent")} />;

// Both contours on one chart, each stretched to the full width so timing differences don't hide the shape.
function PitchChart({ native, mine }: { native: Contour | null; mine: Contour | null }) {
  const W = 600, H = 160, R = 6; // ±6 semitones
  const path = (c: Contour) => {
    let d = "";
    let pen = false;
    for (const f of c.frames) {
      if (f.st === null) { pen = false; continue; }
      const x = (f.t / c.duration) * W, y = H / 2 - (Math.max(-R, Math.min(R, f.st)) / R) * (H / 2 - 6);
      d += `${pen ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  if (!native) return <Loading />;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40 rounded-md bg-paper" role="img"
      aria-label={mine ? "Pitch contours of the native recording and yours" : "Pitch contour of the native recording"}>
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-line" strokeDasharray="4 4" />
      <path d={path(native)} fill="none" className="stroke-m-mature" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
      {mine && <path d={path(mine)} fill="none" className="stroke-accent" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
