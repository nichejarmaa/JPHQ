// Listening practice: words you study, or real Tatoeba sentences that contain them, with native
// recordings where they exist (Tofugu / WaniKani or Wikimedia Commons for words, Tatoeba for sentences) and your
// device's synthetic voice otherwise. "Audio → meaning" (listen, then reveal) or dictation (type what
// you hear; checked by reading, so kana vs kanji and punctuation don't matter). Nothing here
// changes your SRS schedule; listening cards are opt-in per word.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { bind, unbind, toHiragana, toRomaji } from "wanakana";
import { api } from "../lib/api.ts";
import { isSpeaking, speak, stopSpeech, useVoice, voicesReady } from "../lib/speech.ts";
import { playNative, credit, type Recording, type WordAudio } from "../components/NativeAudio.tsx";
import type { listeningSentences } from "../../server/reader.ts";
import type { WordSummary } from "../../shared/model.ts";
import { Button, ErrorNote, Loading, Page, cx } from "../components/ui.tsx";
import { kataToHira } from "../components/LookupText.tsx";

type ListenSentence = Awaited<ReturnType<typeof listeningSentences>>[number];
type SourceKind = "words" | "sentences";
type Mode = "meaning" | "dictation";
interface Item {
  key: string; say: string; text: string; reading: string; meaning: string | null; words: WordSummary[];
  link?: { label: string; url: string };
  audio?: Recording | null; // native recording (Tofugu / Commons for words, Tatoeba for sentences); otherwise the device voice
}

const ROUND = 20;
const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

export function Listen() {
  const [source, setSource] = useState<SourceKind>("words");
  const [mode, setMode] = useState<Mode>("meaning");
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [voice, setVoice] = useState<boolean | null>(null);
  const [rate, setRate] = useState(0.9);
  const { label: voiceLabel } = useVoice();
  const [loop, setLoop] = useState(false);

  useEffect(() => { void voicesReady().then(setVoice); }, []);

  const load = useCallback(async () => {
    setItems(null);
    setI(0);
    try {
      if (source === "words") {
        const words = await api<(WordSummary & { audio: WordAudio | null })[]>("/vocab");
        setItems(shuffle(words).slice(0, ROUND).map((w) => ({
          key: `w${w.id}`, say: w.reading || w.text, text: w.text, reading: w.reading || w.text, meaning: w.gloss, words: [w], audio: w.audio,
        })));
      } else {
        const ss = await api<ListenSentence[]>(`/reader/listen/sentences?limit=${ROUND}`);
        setItems(ss.map((s) => ({
          key: `s${s.id}`, say: s.jp, text: s.jp, reading: s.reading, meaning: s.en, words: s.words, audio: s.audio,
          link: { label: `Tatoeba #${s.id}`, url: s.source.url },
        })));
      }
      setError(null);
    } catch (e) { setError((e as Error).message); setItems([]); }
  }, [source]);
  useEffect(() => { void load(); }, [load]);

  const item = items?.[i] ?? null;
  const play = useCallback(() => {
    if (!item) return;
    if (item.audio) void playNative(item.audio, rate).then((a) => { if (a) a.loop = loop; });
    else speak(item.say, { rate });
  }, [item, rate, loop]);

  // Play each new item once; with loop on, play again shortly after the voice stops.
  useEffect(() => { if ((voice || item?.audio) && item) { const t = setTimeout(play, 250); return () => clearTimeout(t); } }, [item?.key, voice]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loop || !voice || !item || item.audio) return; // native recordings loop by themselves
    let quietSince = 0;
    const t = setInterval(() => {
      if (isSpeaking()) { quietSince = 0; return; }
      quietSince ||= Date.now();
      if (Date.now() - quietSince > 900) { quietSince = 0; play(); }
    }, 200);
    return () => clearInterval(t);
  }, [loop, voice, item, play]);
  useEffect(() => () => stopSpeech(), []);

  const next = () => { stopSpeech(); setI((n) => n + 1); };

  return (
    <Page title="Listening" actions={
      <div className="flex flex-wrap gap-2">
        <Toggle value={source} onChange={setSource} options={[["words", "Your words"], ["sentences", "Sentences"]]} label="Material" />
        <Toggle value={mode} onChange={setMode} options={[["meaning", "Audio → meaning"], ["dictation", "Dictation"]]} label="Mode" />
      </div>
    }>
      <p className="mb-4 text-xs text-ink-faint" role="note">
        {item?.audio
          ? <span className="text-m-mature">🔈 {"page" in item.audio ? <a href={item.audio.page} target="_blank" rel="noreferrer" className="hover:underline">{credit(item.audio)}</a> : credit(item.audio)}</span>
          : <>🔈 {voiceLabel}. Pitch and rhythm can be wrong.</>}
        {source === "words" && " Words use a native recording where one exists (Tofugu / WaniKani, Lingua Libre and other Wikimedia Commons files), otherwise the synthetic voice."}
      </p>
      {voice === false && <NoVoice />}
      {error && <ErrorNote error={error} />}
      {!items ? <Loading /> : !items.length ? (
        <Empty source={source} />
      ) : !item ? (
        <div className="rounded-lg border border-line bg-panel p-6 text-center space-y-3">
          <p>Round finished: {items.length} {source === "words" ? "words" : "sentences"}.</p>
          <Button variant="primary" onClick={() => void load()}>New round</Button>
        </div>
      ) : (
        <div className="mx-auto max-w-2xl space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel px-4 py-3">
            <Button variant="primary" onClick={play} disabled={!voice && !item.audio} aria-label="Play again">▶ Replay</Button>
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              Speed
              <input type="range" min={0.6} max={1.2} step={0.05} value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Playback speed" />
              <span className="tabular-nums w-10 text-xs">{rate.toFixed(2)}×</span>
            </label>
            <label className="flex items-center gap-1.5 text-sm text-ink-soft cursor-pointer">
              <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop
            </label>
            <span className="ml-auto text-xs text-ink-faint tabular-nums">{i + 1} / {items.length}</span>
          </div>
          {mode === "meaning"
            ? <MeaningCard key={item.key} item={item} onNext={next} />
            : <DictationCard key={item.key} item={item} onNext={next} />}
        </div>
      )}
    </Page>
  );
}

function Toggle<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-md border border-line bg-panel p-0.5">
      {options.map(([v, l]) => (
        <button key={v} onClick={() => onChange(v)} aria-pressed={value === v}
          className={cx("px-2.5 h-7 rounded text-sm", value === v ? "bg-paper font-medium" : "text-ink-soft hover:bg-paper")}>{l}</button>
      ))}
    </div>
  );
}

function NoVoice() {
  return (
    <div className="mb-4 rounded-lg border border-m-learning/50 bg-m-learning/10 p-4 text-sm space-y-2">
      <p className="font-medium">No Japanese voice found on this device.</p>
      <ul className="list-disc pl-5 space-y-1 text-ink-soft">
        <li>Windows: Settings → Time &amp; language → Speech → Manage voices → Add voices → Japanese. Then restart the browser. For a far more natural voice, install the free VOICEVOX and pick it in Settings → Voice.</li>
        <li>Android: install a Japanese voice for any of your phone's speech engines (Samsung's or Google's; search Settings for “text-to-speech”). The app finds it when you come back to it.</li>
        <li>iOS / iPadOS: Settings → Accessibility → Spoken Content → Voices → Japanese.</li>
        <li>macOS: System Settings → Accessibility → Spoken Content → System voice → Manage voices → Japanese.</li>
      </ul>
    </div>
  );
}

function Empty({ source }: { source: SourceKind }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-6 text-sm text-ink-soft space-y-2">
      {source === "words"
        ? <p>You aren't studying any words yet. Add some from <Link className="underline" to="/">Today</Link> or the <Link className="underline" to="/dictionary">dictionary</Link>.</p>
        : <p>No example sentences contain the words you study yet. Study more words, or practise with “Your words”.</p>}
    </div>
  );
}

function ListeningCards({ words }: { words: WordSummary[] }) {
  const [added, setAdded] = useState<Set<number>>(new Set());
  const add = async (w: WordSummary) => {
    await api(`/items/vocab/${w.id}/cards`, { body: { dimension: "vocab_listening" } });
    setAdded((s) => new Set(s).add(w.id));
  };
  if (!words.length) return null;
  return (
    <ul className="mt-3 border-t border-line pt-3 space-y-1.5">
      {words.map((w) => {
        const has = added.has(w.id) || !!w.mastery?.vocab_listening;
        return (
          <li key={w.id} className="flex items-baseline gap-2 text-sm">
            <Link to={`/word/${w.id}`} lang="ja" className="jp hover:text-accent">{w.text}</Link>
            {w.reading !== w.text && <span lang="ja" className="jp text-xs text-reading">{w.reading}</span>}
            <span className="text-xs text-ink-soft truncate flex-1">{w.gloss}</span>
            {has
              ? <span className="text-[11px] text-m-young">Listening card ✓</span>
              : <Button type="button" className="h-6 px-2 text-xs" onClick={() => add(w)} title="Adds an FSRS card that plays this word and asks for its meaning">Add Listening card</Button>}
          </li>
        );
      })}
    </ul>
  );
}

function Answer({ item }: { item: Item }) {
  return (
    <>
      <p lang="ja" className="jp text-3xl leading-snug">{item.text}</p>
      {item.reading !== item.text && <p lang="ja" className="jp text-reading mt-1">{item.reading}</p>}
      {item.meaning && <p className="mt-2 text-ink-soft">{item.meaning}</p>}
      {item.link && (
        <a href={item.link.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[11px] text-ink-faint hover:text-ink">
          {item.link.label} · CC BY 2.0 FR
        </a>
      )}
    </>
  );
}

function MeaningCard({ item, onNext }: { item: Item; onNext: () => void }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if ((e.target as HTMLElement).closest("button,input,select,textarea,a")) return;
      e.preventDefault();
      if (shown) onNext(); else setShown(true);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [shown, onNext]);
  return (
    <div className="rounded-lg border border-line bg-panel p-6">
      {!shown ? (
        <div className="text-center space-y-4 py-6">
          <p className="text-ink-soft">Listen. What does it mean?</p>
          <p className="text-[11px] text-ink-faint">Space reveals · Enter goes to the next one</p>
          <Button variant="primary" onClick={() => setShown(true)}>Reveal</Button>
        </div>
      ) : (
        <>
          <Answer item={item} />
          <ListeningCards words={item.words} />
          <div className="mt-4 flex justify-end"><Button variant="primary" onClick={onNext}>Next</Button></div>
        </>
      )}
    </div>
  );
}

// ----- Dictation check -----

const VOWEL_KANA: Record<string, string> = { a: "あ", i: "い", u: "う", e: "え", o: "お" };
const PUNCT = /[\s、。，．,.!?！？「」『』（）()［］[\]・…〜~"'”“’‘:：;；]/g;
// Kana that sound the same (particles は/へ/を, ぢ/じ, づ/ず) count as equal.
const SAME: Record<string, string> = { は: "わ", へ: "え", を: "お", ぢ: "じ", づ: "ず" };

export function normalizeKana(s: string) {
  const h = [...kataToHira(s.replace(PUNCT, ""))];
  // ー → the vowel it lengthens (こーひー = こおひい), so either spelling matches.
  for (let k = 1; k < h.length; k++) if (h[k] === "ー") h[k] = VOWEL_KANA[toRomaji(h[k - 1]).slice(-1)] ?? "ー";
  return h;
}

type Op = { t: "same" | "missing" | "extra"; c: string };
export function kanaDiff(expected: string[], typed: string[]): Op[] {
  const eq = (a: string, b: string) => a === b || (SAME[a] ?? a) === (SAME[b] ?? b);
  const n = expected.length, m = typed.length;
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) {
    L[x][y] = eq(expected[x], typed[y]) ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
  }
  const out: Op[] = [];
  let x = 0, y = 0;
  while (x < n || y < m) {
    if (x < n && y < m && eq(expected[x], typed[y])) { out.push({ t: "same", c: expected[x] }); x++; y++; }
    else if (y < m && (x >= n || L[x][y + 1] >= L[x + 1][y])) { out.push({ t: "extra", c: typed[y] }); y++; }
    else { out.push({ t: "missing", c: expected[x] }); x++; }
  }
  return out;
}

function DictationCard({ item, onNext }: { item: Item; onNext: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ ops: Op[]; score: number } | null>(null);
  const [checking, setChecking] = useState(false);

  // Typing romaji converts to hiragana as you go (a Japanese IME works too).
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    bind(el, { IMEMode: true });
    el.focus();
    return () => unbind(el);
  }, []);

  const expected = useMemo(() => normalizeKana(item.reading), [item.reading]);
  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    if (result) { onNext(); return; }
    const raw = toHiragana(input.current?.value.trim() ?? "", { passRomaji: false });
    if (!raw) return;
    setChecking(true);
    try {
      // Kanji in the answer: compare by its reading.
      const reading = /[㐀-鿿々]/.test(raw) ? (await api<{ reading: string }>("/reader/reading", { body: { text: raw } })).reading : raw;
      const ops = kanaDiff(expected, normalizeKana(reading));
      const same = ops.filter((o) => o.t === "same").length;
      const extra = ops.filter((o) => o.t === "extra").length;
      setResult({ ops, score: Math.round((same / Math.max(1, expected.length, same + extra)) * 100) });
    } finally { setChecking(false); }
  };

  return (
    <form onSubmit={check} className="rounded-lg border border-line bg-panel p-6 space-y-4">
      <label className="block text-sm text-ink-soft">
        Type what you hear (romaji, kana or kanji) · Enter checks
        <input ref={input} readOnly={!!result} lang="ja" autoComplete="off" autoCapitalize="off" spellCheck={false}
          className="jp mt-1 w-full h-12 rounded-md border border-line bg-panel px-3 text-xl outline-none focus:border-ink-faint" />
      </label>
      {result && (
        <div className="space-y-3">
          <div>
            <div className="text-[11px] text-ink-faint mb-1">
              Reading check · {result.score}% · <span className="text-m-mature">match</span> · <span className="text-accent underline">missed</span> · <span className="line-through">extra</span>
            </div>
            <p lang="ja" className="jp text-2xl tracking-wide break-all">
              {result.ops.map((o, k) => (
                <span key={k} className={cx(o.t === "same" && "text-m-mature", o.t === "missing" && "text-accent underline decoration-2 underline-offset-4", o.t === "extra" && "text-ink-faint line-through")}>{o.c}</span>
              ))}
            </p>
          </div>
          <div className="border-t border-line pt-3"><Answer item={item} /></div>
          <ListeningCards words={item.words} />
        </div>
      )}
      <div className="flex justify-end gap-2">
        {!result && <Button type="button" variant="ghost" onClick={onNext}>Skip</Button>}
        <Button variant="primary" type="submit" disabled={checking}>{result ? "Next" : "Check"}</Button>
      </div>
    </form>
  );
}
