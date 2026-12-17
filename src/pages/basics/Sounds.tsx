// Sound pairs (聞き分け): hear one of two words that differ only by a long vowel, a small っ, a small
// ゃゅょ or voicing, and pick which it was. Native recording when the word has one, else the device's voice.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api.ts";
import { voicesReady } from "../../lib/speech.ts";
import { ErrorNote, Loading } from "../../components/ui.tsx";
import { WordAudioCredit, speakWord } from "../../components/NativeAudio.tsx";
import type { answerSound, soundQuestion, SoundKind } from "../../../server/basics/sounds.ts";
import { ChoiceGrid, Chips, DrillFrame, NextBar, SyntheticNote, Verdict, useDrillKeys, useListParam, useSession, useTimer } from "./shared.tsx";
import { Key, hasKeyboard } from "../../components/Continue.tsx";

type Question = ReturnType<typeof soundQuestion>;
type Result = ReturnType<typeof answerSound>;

const KINDS = ["long", "sokuon", "yoon", "voicing"] as const satisfies readonly SoundKind[];
const LABEL: Record<SoundKind, string> = { long: "Long vowels (おばさん・おばあさん)", sokuon: "Small っ (きて・きって)", yoon: "Small ゃゅょ (びょういん・びよういん)", voicing: "Voicing ゛ (てんき・でんき)" };
const SHORT: Record<SoundKind, string> = { long: "a long vowel", sokuon: "a small っ", yoon: "a small ゃゅょ", voicing: "the voicing mark ゛" };

export function SoundsDrill() {
  const [kinds, setKinds] = useListParam("kinds", KINDS);
  const [q, setQ] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [voice, setVoice] = useState<boolean | null>(null);
  const session = useSession();
  const timer = useTimer();
  const filter = kinds.join(",");

  const play = (x: Question | null = q) => { if (x) speakWord(x.speak, x.audio); };
  const load = useCallback(async () => {
    setQ(null); setPicked(null); setResult(null);
    try {
      const next = await api<Question>(`/basics/sounds/question${filter ? `?kinds=${filter}` : ""}`);
      setQ(next); setError(null); timer.reset();
      const ok = next.audio ? true : await voicesReady();
      setVoice(next.audio ? null : ok);
      play(next);
    } catch (e) { setError((e as Error).message); }
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const pick = async (reading: string) => {
    if (!q || picked) return;
    setPicked(reading);
    const choice = q.choices.find((c) => c.reading === reading)!;
    const other = q.choices.find((c) => c.id !== q.said)!;
    try {
      const r = await api<Result>("/basics/sounds/answer", { body: { kind: q.kind, said: q.said, other: other.id, choice: choice.id, ms: timer.ms() } });
      setResult(r); session.record(r.correct);
    } catch (e) { setError((e as Error).message); setPicked(null); }
  };
  useDrillKeys({ answered: !!result, next: () => void load(), choose: (i) => { if (q?.choices[i]) void pick(q.choices[i].reading); }, replay: () => play() });

  const said = q?.choices.find((c) => c.id === q.said)?.reading ?? null;
  return (
    <DrillFrame title="Sound pairs" jp="聞き分け" stats={session.stats}
      filters={<Chips label="Differences (none selected = all)" options={KINDS} value={kinds} onChange={setKinds} render={(k) => LABEL[k]} />}>
      <ErrorNote error={error} />
      {!q ? (!error && <Loading />) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel px-4 py-6 text-center space-y-3">
            <p className="text-sm text-ink-soft">Which word did you hear? They differ only by {SHORT[q.kind]}.</p>
            <button type="button" onClick={() => play()} className="inline-flex items-center gap-2 h-12 px-5 rounded-full border border-line text-base hover:bg-paper">
              ▶ Play again <Key>R</Key>
            </button>
            {q.audio ? <WordAudioCredit audio={q.audio} className="justify-center" /> : <SyntheticNote voice={voice} />}
          </div>
          <ChoiceGrid choices={q.choices.map((c) => c.reading)} picked={picked} correct={result ? said : null} disabled={!!picked} onPick={(c) => void pick(c)}
            render={(c) => <span className="jp text-2xl" lang="ja">{c}</span>} />
          {result && (
            <Verdict ok={result.correct}>
              <p className="font-medium">{result.correct ? "Right." : "Not quite."} You heard <span className="jp">{result.said.reading}</span>.</p>
              <ul className="space-y-1">
                {[result.said, result.other].map((w) => (
                  <li key={w.id}>
                    <Link to={`/word/${w.id}`} className="jp text-base hover:text-accent" lang="ja">{w.text}</Link>
                    <span className="jp text-reading ml-1.5">{w.reading}</span>
                    <span className="text-ink-soft"> — {w.gloss}</span>
                  </li>
                ))}
              </ul>
            </Verdict>
          )}
          <NextBar answered={!!result} onNext={() => void load()} />
          {!result && hasKeyboard() && <p className="text-center text-[11px] text-ink-faint">Press <kbd>1</kbd> or <kbd>2</kbd> to answer, <kbd>R</kbd> to hear it again.</p>}
        </div>
      )}
    </DrillFrame>
  );
}
