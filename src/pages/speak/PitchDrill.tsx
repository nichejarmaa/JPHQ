// Pitch accent drill: say a word with が after it and see whether your pitch drops where it should:
// heiban (no drop), atamadaka (after the first mora), nakadaka (inside the word) or odaka (onto the
// particle). The pattern comes from the pitch accent dictionary (Kanjium), else from VOICEVOX's
// accent data (a computer's guess). The check (src/lib/pitch.ts judgeAccent) is approximate: it cuts
// the recording into equal morae and looks for the biggest fall.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api.ts";
import { ACCENT_LABEL, accentKind, judgeAccent, type AccentCheck } from "../../lib/pitch.ts";
import { refreshVoicevox, voicevoxAccent, voicevoxReady } from "../../lib/speech.ts";
import type { SpeakWord } from "../../../server/speaking.ts";
import { Button, ErrorNote, Loading, Page, Section, cx } from "../../components/ui.tsx";
import { accentKana, morae, readsAs } from "../../components/Pitch.tsx";
import { AccentCompare } from "../../components/PitchChart.tsx";
import { ModelCredit, NoMic, SpeakTabs, modelFor, playModel, recordingPossible, useTake } from "./shared.tsx";

const PARTICLE = "が";
type Target = { patterns: number[]; source: "dictionary" | "voicevox" } | null;

// VOICEVOX's accent for word + が as a pattern: one accent phrase whose morae match the reading
// (it can misread: 山が as さんが); accent = mora count (or 0) means no drop.
async function voicevoxPattern(w: SpeakWord): Promise<number | null> {
  const phrases = await voicevoxAccent(w.text + PARTICLE);
  if (!phrases || phrases.length !== 1) return null;
  if (!readsAs(w.reading + PARTICLE, phrases[0].moras.map((m) => m.text))) return null;
  const n = phrases[0].moras.length;
  const a = phrases[0].accent;
  return a <= 0 || a >= n ? 0 : a;
}

export function PitchDrill() {
  const [words, setWords] = useState<SpeakWord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [quiz, setQuiz] = useState(false);
  const [tally, setTally] = useState({ right: 0, done: 0 });
  const load = async () => {
    setWords(null); setI(0); setError(null);
    try {
      await refreshVoicevox();
      setWords(await api<SpeakWord[]>(`/speakdrills/pitch?limit=15${voicevoxReady() ? "&withoutPitch=1" : ""}`));
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { void load(); }, []);

  const page = (body: React.ReactNode) => (
    <Page title="Speaking" actions={tally.done > 0 && <span className="text-sm text-ink-soft tabular-nums">{tally.right} / {tally.done} matched first time</span>}>
      <SpeakTabs />
      <p className="text-sm text-ink-soft mb-4 max-w-2xl">
        Say the word with <span className="jp">{PARTICLE}</span> after it and see whether your pitch drops where it should. The particle is what tells a
        flat word (heiban) from one that drops at its very end (odaka). Words you study first, then common N5 words.
      </p>
      <label className="mb-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={quiz} onChange={(e) => setQuiz(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
        Quiz me: hide the pattern until I've said it
      </label>
      {body}
    </Page>
  );
  if (!recordingPossible()) return page(<NoMic />);
  if (error) return page(<ErrorNote error={error} />);
  if (!words) return page(<Loading />);
  if (!words.length) return page(<p className="text-sm text-ink-soft">No words with pitch data yet. Add words from <Link className="underline" to="/">Today</Link>.</p>);
  if (i >= words.length) {
    return page(
      <Section title="Round done">
        <p className="text-sm">{tally.right} of {tally.done} matched first time.</p>
        <Button className="mt-3" variant="primary" onClick={() => { setTally({ right: 0, done: 0 }); void load(); }}>Another round</Button>
      </Section>,
    );
  }
  const w = words[i];
  return page(
    <Attempt key={w.id} w={w} n={i + 1} of={words.length} quiz={quiz} next={() => setI(i + 1)}
      counted={(ok) => setTally((t) => ({ right: t.right + (ok ? 1 : 0), done: t.done + 1 }))} />,
  );
}

function Attempt({ w, n, of, quiz, next, counted }: { w: SpeakWord; n: number; of: number; quiz: boolean; next: () => void; counted: (ok: boolean) => void }) {
  const [target, setTarget] = useState<Target | undefined>(w.patterns.length ? { patterns: w.patterns, source: "dictionary" } : undefined);
  const rec = useTake(5000);
  const [check, setCheck] = useState<AccentCheck | null>(null);
  const logged = useRef(false);
  const mor = morae(w.reading);

  useEffect(() => {
    if (target !== undefined) return;
    let live = true;
    void voicevoxPattern(w).then((p) => live && setTarget(p === null ? null : { patterns: [p], source: "voicevox" }));
    return () => { live = false; };
  }, [w]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!rec.take || !target) return;
    const c = judgeAccent(rec.take.contour, mor.length, target.patterns);
    setCheck(c);
    if (!logged.current && c.verdict !== "unclear") {
      logged.current = true;
      counted(c.verdict === "match");
      void api("/speakdrills/pitch", { body: { wordId: w.id, expected: target.patterns, heardDrop: c.drop, verdict: c.verdict } }).catch(() => {});
    }
  }, [rec.take]); // eslint-disable-line react-hooks/exhaustive-deps

  if (target === undefined) return <Loading />;
  if (target === null) {
    return (
      <Section title={`Word ${n} of ${of}`}>
        <p lang="ja" className="jp text-3xl">{w.text}</p>
        <p className="mt-2 text-sm text-ink-soft">No pitch data for this word (VOICEVOX read it differently from the dictionary), so it's skipped.</p>
        <Button className="mt-3" onClick={next}>Next</Button>
      </Section>
    );
  }
  const pattern = check && check.verdict !== "unclear" ? check.expected : target.patterns[0];
  // The synthetic model says the pattern shown, with the dictionary's reading.
  const model = modelFor(w.audio ? w.text : w.text + PARTICLE, w.audio, accentKana(w.reading, pattern, PARTICLE));
  const kind = accentKind(pattern, mor.length);
  const hide = quiz && !check;
  const describe = (drop: number) => (drop === 0 ? "no drop" : `a drop after 「${[...mor, PARTICLE][drop - 1]}」`);

  return (
    <div className="max-w-2xl space-y-4">
      <Section title={`Word ${n} of ${of}${w.studied ? "" : " · from the N5 list"}`}>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <Link to={`/word/${w.id}`} lang="ja" className="jp text-4xl hover:text-accent">{w.text}</Link>
          {w.text !== w.reading && <span lang="ja" className="jp text-xl text-reading">{w.reading}</span>}
          <span className="text-sm text-ink-soft">{w.gloss}</span>
        </div>
        <div className="mt-4">
          {hide
            ? <p className="text-sm text-ink-faint">Pattern hidden. Say 「<span className="jp">{w.reading}{PARTICLE}</span>」 the way you think it goes.</p>
            : <>
                <AccentCompare reading={w.reading} particle={PARTICLE} pattern={pattern} check={check} />
                <p className="mt-1 text-sm"><b>{kind[0].toUpperCase() + kind.slice(1)}</b> <span className="text-ink-soft">· {ACCENT_LABEL[kind].split(": ")[1] ?? ACCENT_LABEL[kind]}</span></p>
                {target.patterns.length > 1 && <p className="text-xs text-ink-faint">Also said: {target.patterns.filter((p) => p !== pattern).map((p) => accentKind(p, mor.length)).join(", ")} (any counts).</p>}
                <p className="text-[11px] text-ink-faint mt-1">
                  {target.source === "dictionary" ? "Pattern: Kanjium pitch accent data (CC BY-SA 4.0)." : "Pattern: VOICEVOX's accent data, a computer's guess at standard Tokyo pitch (no dictionary entry for this word)."}
                  {" "}Green: the pattern{check ? "; red: you." : "."}
                </p>
              </>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button onClick={() => playModel(model)}>▶ Hear it</Button>
          {rec.recording
            ? <Button variant="primary" onClick={rec.stop}>■ Stop</Button>
            : <Button variant="primary" onClick={() => { setCheck(null); void rec.start(); }}>● Say 「<span className="jp">{w.reading}{PARTICLE}</span>」{check ? " again" : ""}</Button>}
          {rec.take && <Button onClick={rec.playMine}>▶ Mine</Button>}
        </div>
        <div className="mt-2"><ModelCredit m={model} chart={false} /></div>
        {rec.recording && <p className="mt-2 text-sm text-accent" aria-live="polite">Recording… say it once, then press Stop.</p>}
        {rec.error && <p className="mt-2 text-sm text-accent">{rec.error}</p>}
      </Section>

      {check && (
        <Section title={check.verdict === "match" ? "Matches" : check.verdict === "close" ? "Nearly" : check.verdict === "unclear" ? "Couldn't tell" : "Different"}>
          <p className={cx("text-sm", check.verdict === "match" ? "text-m-mature" : check.verdict === "unclear" ? "text-ink-soft" : "text-accent")}>
            {check.verdict === "unclear"
              ? "There wasn't enough voice in the recording to follow the pitch. Say it a little louder and slower, closer to the microphone."
              : check.verdict === "match"
                ? `Heard ${describe(check.drop)}, as ${kind} should have.`
                : check.verdict === "close"
                  ? `Heard ${describe(check.drop)}; ${kind} drops one mora ${check.drop < pattern ? "later" : "earlier"}. The split into morae is approximate, so listen back.`
                  : `Heard ${describe(check.drop)} (like ${accentKind(check.drop, mor.length)}); ${kind} has ${describe(pattern)}.`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" onClick={next}>Next</Button>
          </div>
        </Section>
      )}

      <p className="text-[11px] text-ink-faint leading-relaxed">
        How the check works: your recording is cut into equal parts, one per mora (Japanese morae are roughly even in length), and the biggest fall in
        pitch from one to the next counts as your drop, if it's more than about two semitones. How far to trust it: tried on 119 native speakers'
        recordings of single words, it agreed with the dictionary about 4 times in 5. Flat words and drops after the first mora: almost always. A
        drop inside the word: right to the exact mora only about 2 times in 5 (often heard one mora late, which shows as "Nearly"). Odaka couldn't
        be tried that way (the recordings have no particle). Uneven speed, background noise, a creaky or breathy voice and voiceless vowels (the す
        in です) can fool it too. Only the first try at each word counts toward accuracy. Trust your ears and the model too.
      </p>
    </div>
  );
}
