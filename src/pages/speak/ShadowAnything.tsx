// Shadow anything: words you study and short sentences made of them, with or without a native
// recording. The model is the native recording when there is one, else VOICEVOX (on the PC, when
// it runs), else the device's voice. The target pitch comes from the pitch accent dictionary
// (Kanjium, words) and from VOICEVOX's accent data (a computer's guess at standard Tokyo pitch).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { shapeMatch } from "../../lib/pitch.ts";
import { voicevoxAccent, voicevoxReady, type AccentPhrase } from "../../lib/speech.ts";
import type { ShadowItem } from "../../../server/speaking.ts";
import { Button, ErrorNote, Loading, Page, Section } from "../../components/ui.tsx";
import { Pitch, accentKana, readsAs } from "../../components/Pitch.tsx";
import { MoraPitch, PitchChart, Swatch, tempo } from "../../components/PitchChart.tsx";
import { ModelCredit, NoMic, SpeakTabs, modelFor, playModel, recordingPossible, useModelContour, useTake } from "./shared.tsx";

export function ShadowAnything() {
  const { data: items, error, reload } = useApi<ShadowItem[]>("/speakdrills/shadow?limit=10");
  const [i, setI] = useState(0);
  const page = (body: React.ReactNode) => (
    <Page title="Speaking">
      <SpeakTabs />
      <p className="text-sm text-ink-soft mb-4 max-w-2xl">
        Listen, then say it the same way, with the same rise and fall. Words you study and short sentences made of them,
        recorded by a native speaker where possible, otherwise read by a synthetic voice. Your recordings stay on this device.
      </p>
      {body}
    </Page>
  );
  if (!recordingPossible()) return page(<NoMic />);
  if (error) return page(<ErrorNote error={error} />);
  if (!items) return page(<Loading />);
  if (!items.length) return page(<p className="text-sm text-ink-soft">You aren't studying any words yet. Add some from <Link className="underline" to="/">Today</Link> first.</p>);
  if (i >= items.length) {
    return page(<Button variant="primary" onClick={() => { setI(0); void reload(); }}>Another round</Button>);
  }
  const it = items[i];
  return page(<Attempt key={`${it.kind}${it.id}`} it={it} n={i + 1} of={items.length} next={() => setI(i + 1)} />);
}

function Attempt({ it, n, of, next }: { it: ShadowItem; n: number; of: number; next: () => void }) {
  // A word with a dictionary pattern is said with it (and its reading); otherwise as VOICEVOX guesses.
  const model = modelFor(it.text, it.audio, it.kind === "word" ? accentKana(it.reading, it.patterns[0]) : null);
  const modelC = useModelContour(model, `${it.kind}${it.id}`);
  const rec = useTake(it.kind === "word" ? 6000 : 15_000);
  const [rate, setRate] = useState(1);
  const [showReading, setShowReading] = useState(it.kind === "word");
  const [showGloss, setShowGloss] = useState(false);
  const [accent, setAccent] = useState<AccentPhrase[] | null>(null);
  // VOICEVOX's guess, only where there's no dictionary pattern, and for a word only when it read
  // it as the word's reading.
  useEffect(() => {
    let live = true;
    if (voicevoxReady() && !it.patterns.length) {
      void voicevoxAccent(it.text).then((a) => live && setAccent(
        a && (it.kind !== "word" || readsAs(it.reading, a.flatMap((p) => p.moras.map((m) => m.text)))) ? a : null));
    }
    return () => { live = false; };
  }, [it.text]); // eslint-disable-line react-hooks/exhaustive-deps

  const score = modelC && rec.take ? shapeMatch(modelC, rec.take.contour) : null;
  const rate_ = async (ok: boolean) => {
    await api("/speakdrills/shadow", { body: { kind: it.kind, id: it.id, ok, score } }).catch(() => {});
    next();
  };
  const playBoth = () => {
    playModel(model, rate);
    if (!rec.take) return;
    // The mine plays after a pause long enough for the model (its length when known).
    setTimeout(rec.playMine, ((modelC?.duration ?? 2) / rate) * 1000 + 600);
  };

  return (
    <div className="space-y-4">
      <Section title={`${it.kind === "word" ? "Word" : "Sentence"} ${n} of ${of}`}>
        <p lang="ja" className="jp text-3xl leading-relaxed">{it.text}</p>
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-ink-soft">
          {it.reading !== it.text && <button className="underline" onClick={() => setShowReading((v) => !v)}>{showReading ? "Hide" : "Show"} reading</button>}
          {it.gloss && <button className="underline" onClick={() => setShowGloss((v) => !v)}>{showGloss ? "Hide" : "Show"} English</button>}
          {it.kind === "word"
            ? <Link className="underline" to={`/word/${it.id}`}>Word page</Link>
            : <a className="underline" href={`https://tatoeba.org/en/sentences/show/${it.id}`} target="_blank" rel="noreferrer">Tatoeba #{it.id}</a>}
        </div>
        {showReading && it.reading !== it.text && <p lang="ja" className="jp mt-1 text-reading">{it.reading}</p>}
        {showGloss && it.gloss && <p className="mt-1 text-ink-soft">{it.gloss}</p>}
        <div className="mt-2"><ModelCredit m={model} /></div>
      </Section>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => playModel(model, rate)}>▶ {model.kind === "synthetic" ? "Listen" : "Native"}</Button>
        <select value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Speed" className="h-8 rounded-md border border-line bg-panel px-2 text-sm">
          <option value={1}>Normal speed</option><option value={0.8}>Slower (0.8×)</option><option value={0.65}>Slow (0.65×)</option>
        </select>
        {rec.recording
          ? <Button variant="primary" onClick={rec.stop}>■ Stop recording</Button>
          : <Button variant="primary" onClick={() => void rec.start()}>● {rec.take ? "Record again" : "Record yourself"}</Button>}
        {rec.take && <Button onClick={rec.playMine}>▶ Mine</Button>}
        {rec.take && <Button onClick={playBoth}>▶ Model, then mine</Button>}
      </div>
      {rec.recording && <p className="text-sm text-accent" aria-live="polite">Recording… say it, then press Stop.</p>}
      {rec.error && <p className="text-sm text-accent">{rec.error}</p>}

      <Section title="Pitch">
        {(it.patterns.length > 0 || accent) && (
          <div className="mb-3 space-y-2">
            {it.patterns.length > 0 && (
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-faint mb-1">Pitch accent dictionary</p>
                <Pitch reading={it.reading} patterns={it.patterns} />
              </div>
            )}
            {accent && (
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-faint mb-1">Target pitch per mora (VOICEVOX)</p>
                <MoraPitch phrases={accent} />
                <p className="text-[11px] text-ink-faint">A computer's guess at standard Tokyo pitch, not a recording or a dictionary: usually right for common words, less sure in long sentences.</p>
              </div>
            )}
          </div>
        )}
        <PitchChart native={modelC} mine={rec.take?.contour ?? null} />
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-ink-soft">
          {modelC && <span><Swatch model /> Model · {modelC.duration.toFixed(1)} s</span>}
          {rec.take && <span><Swatch /> You · {rec.take.contour.duration.toFixed(1)} s{modelC ? ` (${tempo(modelC.duration, rec.take.contour.duration)})` : ""}</span>}
          {score !== null && <span>Pitch shape match: <b className="text-ink">{score}%</b> <span className="text-ink-faint">(rough guide)</span></span>}
        </div>
        <p className="mt-2 text-[11px] text-ink-faint">
          Lines show pitch going up and down, in semitones from each voice's own normal pitch, so a deep and a high voice line up.
          Gaps are silence or sounds without voice (s, k, t). It shows intonation and timing only, so listen back too.
        </p>
      </Section>

      {rec.take ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-soft mr-1">How was it?</span>
          <Button variant="primary" onClick={() => void rate_(true)}>Sounded right</Button>
          <Button onClick={() => void rate_(false)}>Needs work</Button>
        </div>
      ) : <button className="text-xs text-ink-soft underline" onClick={next}>Skip</button>}
    </div>
  );
}
