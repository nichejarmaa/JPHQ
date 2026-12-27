// Reading real words (not SRS): common JMdict words written entirely in katakana (or hiragana N5/N4
// words), easiest first by Waller JLPT level then Wikipedia frequency. Type the reading in romaji,
// then see the meaning and hear it — a native recording of the word (Tofugu / WaniKani or Wikimedia Commons) or of a
// sentence with the word when one exists, else the synthetic voice. Every answer goes to practice_log ('kana_word', key = JMdict id).
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { speak } from "../../lib/speech.ts";
import { VoiceCredit } from "../../components/VoiceNote.tsx";
import { Button, ErrorNote, Loading, Section, cx } from "../../components/ui.tsx";
import { SaveDrill } from "../../components/SaveDrill.tsx";
import { NativeAudio, WordVoice, credit, playNative } from "../../components/NativeAudio.tsx";
import { wordAnswerOk, wordRomaji } from "../../components/kana/logic.ts";
import type { KanaWord } from "../../components/kana/KanaExamples.tsx";
import { ContinueButton, Key, hasKeyboard } from "../../components/Continue.tsx";

interface Result { id: number; text: string; typed: string; correct: boolean; ms: number }

export function WordDrill() {
  const [params, setParams] = useSearchParams();
  const script = params.get("script") === "hiragana" ? "hiragana" : "katakana";
  const level = Number(params.get("level")) || 0;
  const [round, setRound] = useState(0);
  const { data: words, error } = useApi<KanaWord[]>(`/kana/words?script=${script}&limit=20${level ? `&level=${level}` : ""}`, [round]);
  const [i, setI] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  useEffect(() => { setI(0); setResults([]); }, [words]);

  const set = (p: { script?: string; level?: string }) => {
    const s = p.script ?? script;
    const l = p.level ?? (level ? String(level) : "");
    setParams({ ...(s === "hiragana" ? { script: s } : {}), ...(l ? { level: l } : {}) });
  };

  const controls = (
    <div className="flex flex-wrap items-center gap-2 mb-4">
      <div className="flex rounded-md border border-line bg-panel p-0.5">
        {(["katakana", "hiragana"] as const).map((s) => (
          <button key={s} onClick={() => set({ script: s, level: "" })}
            className={cx("px-3 h-8 rounded text-sm", script === s ? "bg-ink text-paper font-medium" : "text-ink-soft hover:bg-paper")}>
            {s === "katakana" ? "Katakana words" : "Hiragana words"}
          </button>
        ))}
      </div>
      <select value={level} onChange={(e) => set({ level: e.target.value === "0" ? "" : e.target.value })} aria-label="JLPT level"
        className="h-8 rounded-md border border-line bg-panel px-2 text-sm">
        <option value={0}>{script === "katakana" ? "All levels" : "N5 + N4"}</option>
        {(script === "katakana" ? [5, 4, 3, 2, 1] : [5, 4]).map((l) => <option key={l} value={l}>N{l} (Waller list)</option>)}
      </select>
      <span className="text-xs text-ink-faint">Easiest first; words you've already read right move to the back.</span>
      <SaveDrill key={`${script}${level}`} className="ml-auto" name={`${script === "katakana" ? "Katakana" : "Hiragana"} words${level ? ` N${level}` : ""}`}
        desc={`Read real ${script} words${level ? `, N${level} (Waller list)` : ""}, 20 at a time`} />
    </div>
  );

  if (error) return <>{controls}<ErrorNote error={error} /></>;
  if (!words) return <>{controls}<Loading /></>;
  if (!words.length) return <>{controls}<p className="text-sm text-ink-faint">No words for this choice.</p></>;
  if (i >= words.length) {
    const right = results.filter((r) => r.correct).length;
    const missed = results.filter((r) => !r.correct);
    return (
      <>
        {controls}
        <div className="max-w-lg space-y-4">
          <Section title="Round done">
            <p className="text-2xl font-semibold tabular-nums">{right}/{results.length} read right
              <span className="text-sm font-normal text-ink-faint ml-2">{(results.reduce((s, r) => s + r.ms, 0) / results.length / 1000).toFixed(1)} s per word</span></p>
            {missed.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">
                {missed.map((m) => (
                  <li key={m.id}><span lang="ja" className="jp text-lg mr-2">{m.text}</span><b className="font-medium">{wordRomaji(m.text)}</b>
                    {m.typed && <span className="text-ink-faint"> — you typed {m.typed}</span>}</li>
                ))}
              </ul>
            )}
          </Section>
          <Button variant="primary" onClick={() => setRound((r) => r + 1)}>Next 20 words</Button>
        </div>
      </>
    );
  }
  return (
    <>
      {controls}
      <WordCard key={words[i].id} word={words[i]} pos={i} total={words.length}
        onNext={(r) => { setResults((x) => [...x, r]); setI((n) => n + 1); }} />
    </>
  );
}

function WordCard({ word, pos, total, onNext }: { word: KanaWord; pos: number; total: number; onNext: (r: Result) => void }) {
  const [result, setResult] = useState<Result | null>(null);
  const shownAt = useRef(Date.now());
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const expected = wordRomaji(word.text);
  const s = word.sentence;

  // The word itself first; a sentence with it when only that is recorded.
  const play = () => { if (word.audio) void playNative(word.audio); else if (s) void playNative(s.audio); else speak(word.text); };
  const check = () => {
    if (result) return onNext(result);
    const typed = input.current?.value.trim() ?? "";
    const r = { id: word.id, text: word.text, typed, correct: wordAnswerOk(word.text, typed), ms: Date.now() - shownAt.current };
    setResult(r);
    void api("/kana/log", { body: { drill: "kana_word", key: String(word.id), correct: r.correct, answer: typed.slice(0, 64), expected, ms: r.ms } }).catch(() => {});
    play();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") { e.preventDefault(); check(); }
      else if ((e.key === "r" || e.key === "R") && result) { e.preventDefault(); play(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="max-w-xl mx-auto text-center space-y-5 py-2">
      <p className="text-xs text-ink-faint tabular-nums">{pos + 1} / {total}{word.jlpt ? ` · N${word.jlpt}` : word.note ? ` · ${word.note}` : ""}</p>
      <div lang="ja" className={cx("jp leading-tight break-all", [...word.text].length > 6 ? "text-5xl md:text-6xl" : "text-6xl md:text-7xl")}>{word.text}</div>
      <input
        ref={input}
        disabled={!!result}
        enterKeyHint="go"
        autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
        aria-label="Reading in romaji"
        placeholder="type the reading in romaji"
        className={cx("w-full max-w-xs h-12 rounded-md border bg-panel text-center text-xl outline-none",
          result ? (result.correct ? "border-m-mature" : "border-accent") : "border-line focus:border-ink-faint")}
      />
      {result ? (
        <div className="space-y-3 border-t border-line pt-4">
          <p className={cx("text-sm", result.correct ? "text-m-mature" : "text-accent")}>
            {result.correct ? "Correct" : result.typed ? `Not quite — you typed “${result.typed}”` : "Shown"}
          </p>
          <p className="text-2xl font-semibold">{expected}</p>
          <p className="text-lg">{word.gloss}</p>
          {/* Straight under the answer, so it's on screen on a phone without scrolling. */}
          <ContinueButton label="Next" onClick={check} />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <WordVoice text={word.text} audio={word.audio} />
            <Link to={`/word/${word.id}`} target="_blank" className="text-xs text-ink-faint hover:text-ink">Word page ↗</Link>
          </div>
          {s && (
            <div className="rounded-md bg-panel border border-line p-3 space-y-1">
              <p lang="ja" className="jp text-lg">{mark(s.jp, s.form)}</p>
              {s.en && <p className="text-sm text-ink-soft">{s.en}</p>}
              <div className="flex items-center justify-center gap-2">
                <NativeAudio audio={s.audio} />
                <a className="text-[11px] text-ink-faint hover:text-ink" href={`https://tatoeba.org/en/sentences/show/${s.id}`} target="_blank" rel="noreferrer" title={credit(s.audio)}>Tatoeba #{s.id}</a>
              </div>
            </div>
          )}
          {!s && !word.audio && <p className="text-[11px] text-ink-faint">No native recording with this word yet; the play button uses a synthetic voice<VoiceCredit className="ml-1" />.</p>}
        </div>
      ) : (
        <div className="space-y-2">
          <Button variant="primary" className="h-10 px-6" onClick={check}>Check <Key className="!text-white/70 !border-white/30 ml-1">Enter</Key></Button>
          <p className="text-xs text-ink-faint">Long vowels: koohii, kōhī or ko-hi- all work. Empty + {hasKeyboard() ? "Enter" : "Check"} shows the answer.</p>
        </div>
      )}
    </div>
  );
}

function mark(text: string, form: string) {
  const i = text.indexOf(form);
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark className="bg-accent-soft text-ink rounded-sm px-0.5">{form}</mark>{text.slice(i + form.length)}</>;
}
