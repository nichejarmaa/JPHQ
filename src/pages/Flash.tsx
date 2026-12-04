// Flash reading: a kana string, a kanji or a word appears for a moment and disappears; type how it
// reads (romaji or kana), or the characters themselves with your IME. "Adaptive" shortens the flash
// after each right answer and lengthens it after a miss. Not SRS: answers go to practice_log ('flash').
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api.ts";
import { Button, ErrorNote, Page, Section, cx } from "../components/ui.tsx";
import { wordAnswerOk, wordRomaji } from "../components/kana/logic.ts";
import { RomajiPreview } from "./basics/shared.tsx";
import type { FlashItem, FlashType } from "../../server/flash.ts";

interface Settings {
  types: FlashType[];
  pool: "studied" | "level";
  level: number;
  script: "hiragana" | "katakana" | "both";
  length: number;
  speed: number;   // 0 = adaptive, else fixed ms per flash
  count: number;
  base: number;    // adaptive flash time carried between rounds (ms, for one character)
}
const DEFAULTS: Settings = { types: ["kana"], pool: "studied", level: 5, script: "hiragana", length: 3, speed: 0, count: 20, base: 900 };
const KEY = "jhq.flash";
const load = (): Settings => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULTS; } };

const TYPE_LABEL: Record<FlashType, string> = { kana: "Kana", kanji: "Kanji", word: "Words" };
const MIN_MS = 150, MAX_MS = 4000;

// A longer string gets a little longer on screen: +35% per extra character.
const flashMs = (base: number, text: string) => Math.round(base * (1 + 0.35 * ([...text].length - 1)));

export function answerOk(item: FlashItem, typed: string): boolean {
  const t = typed.trim();
  if (!t) return false;
  if (t === item.text) return true;
  return item.readings.some((r) => wordAnswerOk(r, t));
}

interface Answer { item: FlashItem; typed: string; correct: boolean; ms: number; shown: number }

export function Flash() {
  const [s, setS] = useState<Settings>(load);
  const [deck, setDeck] = useState<{ items: FlashItem[]; fellBack: FlashType[] } | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const update = (p: Partial<Settings>) => setS((x) => { const n = { ...x, ...p }; localStorage.setItem(KEY, JSON.stringify(n)); return n; });

  const start = async () => {
    try {
      const qs = new URLSearchParams({ types: s.types.join(","), pool: s.pool, level: String(s.level), script: s.script, length: String(s.length), count: String(s.count) });
      const d = await api<{ items: FlashItem[]; fellBack: FlashType[] }>(`/flash/deck?${qs}`);
      setError(null); setAnswers([]); setDeck(d);
    } catch (e) { setError((e as Error).message); }
  };
  const restart = (items: FlashItem[]) => { setAnswers([]); setDeck({ items, fellBack: [] }); };

  let body;
  if (deck && deck.items.length && answers.length < deck.items.length) {
    body = <Run items={deck.items} answers={answers} settings={s} fellBack={deck.fellBack}
      onAnswer={(a) => {
        setAnswers((x) => [...x, a]);
        if (!s.speed) update({ base: Math.min(MAX_MS, Math.max(MIN_MS, Math.round(s.base * (a.correct ? 0.88 : 1.3)))) });
      }}
      onStop={() => setDeck({ ...deck, items: deck.items.slice(0, answers.length) })} />;
  } else if (deck && answers.length) {
    body = <Summary answers={answers} adaptive={!s.speed} base={s.base}
      onMisses={(list) => restart(list)} onAgain={() => void start()} onDone={() => setDeck(null)} />;
  } else {
    body = <Setup s={s} update={update} start={() => void start()} empty={!!deck && !deck.items.length} />;
  }
  return (
    <Page title={<>Flash reading <span className="jp text-ink-faint font-normal text-base">瞬読</span></>}>
      <ErrorNote error={error} />
      {body}
    </Page>
  );
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cx("h-8 px-3 rounded-md border text-sm", on ? "border-ink bg-ink text-paper font-medium" : "border-line bg-panel text-ink-soft hover:text-ink")}>
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-ink-soft w-24 shrink-0">{label}</span>
      {children}
    </div>
  );
}

function Setup({ s, update, start, empty }: { s: Settings; update: (p: Partial<Settings>) => void; start: () => void; empty: boolean }) {
  const toggle = (t: FlashType) => update({ types: s.types.includes(t) ? s.types.filter((x) => x !== t) : [...s.types, t] });
  const needsPool = s.types.some((t) => t !== "kana");
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
      <Section title="New round">
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">
            A few characters flash up and vanish. Type how they read, in romaji or kana (or the characters themselves with your IME).
            Trains reading at a glance instead of decoding character by character. Not part of your review schedule.
          </p>
          <Row label="Show">
            {(Object.keys(TYPE_LABEL) as FlashType[]).map((t) => <Pill key={t} on={s.types.includes(t)} onClick={() => toggle(t)}>{TYPE_LABEL[t]}</Pill>)}
          </Row>
          {s.types.includes("kana") && (
            <>
              <Row label="Kana">
                {(["hiragana", "katakana", "both"] as const).map((x) => <Pill key={x} on={s.script === x} onClick={() => update({ script: x })}>{x === "both" ? "Both" : x === "hiragana" ? "Hiragana" : "Katakana"}</Pill>)}
              </Row>
              <Row label="Kana per flash">
                {[2, 3, 4, 5, 6].map((n) => <Pill key={n} on={s.length === n} onClick={() => update({ length: n })}>{n}</Pill>)}
              </Row>
            </>
          )}
          {needsPool && (
            <Row label="Kanji & words">
              <Pill on={s.pool === "studied"} onClick={() => update({ pool: "studied" })}>What I've studied</Pill>
              {[5, 4, 3, 2, 1].map((l) => <Pill key={l} on={s.pool === "level" && s.level === l} onClick={() => update({ pool: "level", level: l })}>N{l}</Pill>)}
            </Row>
          )}
          <Row label="Flash time">
            <Pill on={!s.speed} onClick={() => update({ speed: 0 })}>Adaptive</Pill>
            {[250, 500, 1000, 2000].map((ms) => <Pill key={ms} on={s.speed === ms} onClick={() => update({ speed: ms })}>{ms / 1000}s</Pill>)}
          </Row>
          <Row label="Length">
            {[20, 50].map((n) => <Pill key={n} on={s.count === n} onClick={() => update({ count: n })}>{n}</Pill>)}
          </Row>
          {empty && <p className="text-sm text-accent">Nothing to show for this choice.</p>}
          <Button variant="primary" className="h-10 px-5" disabled={!s.types.length} onClick={start}>Start</Button>
        </div>
      </Section>
      <Section title="How it works">
        <ul className="text-sm text-ink-soft space-y-2 list-disc pl-4">
          <li><b>Adaptive</b> starts where you left off ({(s.base / 1000).toFixed(2)}s a character now): each right answer makes the next flash shorter, each miss longer.</li>
          <li>Longer strings stay up a little longer (+35% per extra character).</li>
          <li>Kanji take any of their readings (on'yomi or kun'yomi). Words take their dictionary readings.</li>
          <li>Pool “N5”–“N1” uses the Waller JLPT word lists; kanji are the jōyō kanji used in that level's common words. “What I've studied” uses words and kanji you've reviewed at least once.</li>
          <li>Keys: Enter checks, Enter again moves on.</li>
        </ul>
      </Section>
    </div>
  );
}

function Run({ items, answers, settings, fellBack, onAnswer, onStop }: {
  items: FlashItem[]; answers: Answer[]; settings: Settings; fellBack: FlashType[]; onAnswer: (a: Answer) => void; onStop: () => void;
}) {
  const i = answers.length;
  const item = items[i];
  const shown = settings.speed || flashMs(settings.base, item.text);
  const [phase, setPhase] = useState<"ready" | "flash" | "hidden">("ready");
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<Answer | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const hiddenAt = useRef(0);
  const sent = useRef(false);
  const next = (a: Answer) => { if (sent.current) return; sent.current = true; onAnswer(a); };

  useEffect(() => {
    setPhase("ready"); setTyped(""); setResult(null); sent.current = false; hiddenAt.current = 0;
    input.current?.focus();
    // A short "get ready" mark, then the flash.
    const a = setTimeout(() => setPhase("flash"), 450);
    const b = setTimeout(() => { setPhase("hidden"); hiddenAt.current = Date.now(); }, 450 + shown);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () => {
    if (result) { next(result); return; }
    if (phase === "ready" || !typed.trim()) return;
    const correct = answerOk(item, typed);
    const ms = hiddenAt.current ? Date.now() - hiddenAt.current : 0;
    const a = { item, typed: typed.trim(), correct, ms, shown };
    void api("/flash/log", { body: { key: item.key.slice(0, 40), correct, answer: a.typed.slice(0, 64), expected: item.readings[0]?.slice(0, 64), ms: Math.min(ms, 600_000) } }).catch(() => {});
    setResult(a);
    setPhase("hidden");
    if (correct) setTimeout(() => next(a), 650);
  };

  const right = answers.filter((a) => a.correct).length;
  const big = item.type === "kana" ? "text-6xl md:text-7xl" : "text-7xl md:text-8xl";
  return (
    <div className="max-w-md mx-auto text-center space-y-5 py-2">
      <div className="flex items-center justify-between text-xs text-ink-faint tabular-nums">
        <span>{i + 1} / {items.length}</span>
        <span>{right} right · {(shown / 1000).toFixed(2)}s flash</span>
        <button onClick={onStop} className="hover:text-ink">Stop</button>
      </div>
      <div className="h-1 rounded bg-line overflow-hidden"><div className="h-full bg-accent transition-all" style={{ width: `${(i / items.length) * 100}%` }} /></div>
      {i === 0 && fellBack.length > 0 && (
        <p className="text-xs text-ink-faint">Not enough studied {fellBack.map((t) => TYPE_LABEL[t].toLowerCase()).join(" or ")} yet: filled in from N{settings.level}.</p>
      )}
      <div className="h-40 flex flex-col items-center justify-center rounded-lg border border-line bg-panel" aria-live="polite">
        {phase === "ready" && <span className="text-3xl text-ink-faint">+</span>}
        {phase === "flash" && <span lang="ja" className={cx("jp leading-none", big)}>{item.text}</span>}
        {phase === "hidden" && !result && <span className="text-sm text-ink-faint">{TYPE_LABEL[item.type].replace(/s$/, "").toLowerCase()} · {[...item.text].length} character{[...item.text].length > 1 ? "s" : ""}</span>}
        {result && (
          <>
            <span lang="ja" className={cx("jp leading-none", big, result.correct ? "text-m-mature" : "text-accent")}>{item.text}</span>
            <span lang="ja" className="jp text-base text-reading mt-2">{item.readings.slice(0, 6).join("・")}</span>
          </>
        )}
      </div>
      <div>
        <input ref={input} lang="ja" value={typed} onChange={(e) => !result && setTyped(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
          readOnly={!!result} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          aria-label="What it reads" placeholder="romaji or kana"
          className={cx("jp w-full max-w-xs h-12 rounded-md border bg-panel text-center text-xl outline-none",
            result ? (result.correct ? "border-m-mature" : "border-accent") : "border-line focus:border-ink-faint")} />
        {!result && <RomajiPreview value={typed} />}
      </div>
      <div className="min-h-12 text-sm">
        {result && !result.correct && (
          <p>
            <span className="text-accent">{result.typed ? `“${result.typed}” — ` : ""}it reads </span>
            <span className="font-semibold">{item.readings[0]}</span>
            {item.type === "kana" && <span className="text-ink-faint"> ({wordRomaji(item.text)})</span>}
            {item.gloss && <span className="block text-ink-soft">{item.gloss}</span>}
            <span className="block text-xs text-ink-faint mt-1">Enter to continue</span>
          </p>
        )}
        {result?.correct && item.gloss && <p className="text-ink-soft">{item.gloss}</p>}
      </div>
    </div>
  );
}

function Summary({ answers, adaptive, base, onMisses, onAgain, onDone }: {
  answers: Answer[]; adaptive: boolean; base: number; onMisses: (items: FlashItem[]) => void; onAgain: () => void; onDone: () => void;
}) {
  const right = answers.filter((a) => a.correct).length;
  const missed = answers.filter((a) => !a.correct);
  const avg = answers.reduce((n, a) => n + a.ms, 0) / answers.length;
  return (
    <div className="max-w-lg mx-auto space-y-4">
      <Section title="Round done">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div><p className="text-3xl font-semibold tabular-nums">{Math.round((right / answers.length) * 100)}%</p><p className="text-xs text-ink-faint">right ({right}/{answers.length})</p></div>
          <div><p className="text-3xl font-semibold tabular-nums">{adaptive ? `${(base / 1000).toFixed(2)}s` : `${(answers[0].shown / 1000).toFixed(2)}s`}</p><p className="text-xs text-ink-faint">{adaptive ? "flash per character now" : "flash time"}</p></div>
          <div><p className="text-3xl font-semibold tabular-nums">{(avg / 1000).toFixed(1)}s</p><p className="text-xs text-ink-faint">average to answer</p></div>
        </div>
      </Section>
      {missed.length > 0 && (
        <Section title="Missed">
          <ul className="divide-y divide-line">
            {missed.map((a, i) => (
              <li key={i} className="flex items-baseline gap-3 py-1.5 text-sm">
                <span lang="ja" className="jp text-2xl min-w-16">{a.item.text}</span>
                <span lang="ja" className="jp text-reading">{a.item.readings.slice(0, 3).join("・")}</span>
                <span className="text-ink-faint flex-1 truncate">{a.typed ? `you: ${a.typed}` : ""}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="flex flex-wrap gap-2">
        {missed.length > 0 && <Button variant="primary" onClick={() => onMisses(missed.map((a) => a.item))}>Flash the misses again</Button>}
        <Button onClick={onAgain}>New round, same settings</Button>
        <Button variant="ghost" onClick={onDone}>Change settings</Button>
      </div>
    </div>
  );
}
