// Japanese text you can read word by word: each word is mapped to its dictionary entry and shows
// what you know about it (dotted underline = not studying, faint tint = being learned). Tap or
// click a word (or use the arrow keys and Enter) for a popover with meaning, reading, pitch and
// actions. Used by the Reader and the Lookup inbox.
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { saidAs } from "../lib/speech.ts";
import { Tags } from "./WordType.tsx";
import { Link } from "react-router-dom";
import { api } from "../lib/api.ts";
import type { WordDetail } from "../lib/types.ts";
import type { Sentence, Token } from "../../server/reader.ts";
import type { Mastery } from "../../shared/model.ts";
import { Button, MASTERY_LABEL, cx } from "./ui.tsx";
import { Pitch, PlayButton } from "./Pitch.tsx";

export type FuriganaMode = "always" | "unknown" | "never";
export type DictionaryProfile = "assisted" | "monolingual" | "immersion";
interface ReaderSettings { dictionaryProfile: DictionaryProfile; furigana: FuriganaMode }
export interface LookupSource { title?: string | null; url?: string | null }

export const KNOWN: Mastery[] = ["young", "mature", "known"];
const LEARNING: Mastery[] = ["new", "learning"];

export function kataToHira(s: string) {
  return [...s].map((c) => { const cp = c.codePointAt(0)!; return cp >= 0x30a1 && cp <= 0x30f6 ? String.fromCodePoint(cp - 0x60) : c; }).join("");
}
const HAS_KANJI = /[㐀-鿿々]/;
const IS_KANA = /[ぁ-ゖァ-ヺー]/;

// ----- Settings (read once per page load; the reader can override them temporarily) -----
let settingsCache: Promise<ReaderSettings> | null = null;
export function useReaderSettings() {
  const [s, setS] = useState<ReaderSettings | null>(null);
  useEffect(() => {
    settingsCache ??= api<ReaderSettings>("/settings").catch(() => { settingsCache = null; return { dictionaryProfile: "assisted", furigana: "unknown" } as ReaderSettings; });
    let live = true;
    void settingsCache.then((v) => live && setS(v));
    return () => { live = false; };
  }, []);
  return s;
}

// 食べ/たべ → 食(た)べ: furigana only over the kanji, not the kana around them.
function rubyParts(surface: string, reading: string): [string, string | null][] {
  const hs = kataToHira(surface);
  let a = 0;
  while (a < surface.length && a < reading.length && IS_KANA.test(surface[a]) && hs[a] === reading[a]) a++;
  let b = 0;
  while (b < surface.length - a && b < reading.length - a && IS_KANA.test(surface[surface.length - 1 - b]) && hs[surface.length - 1 - b] === reading[reading.length - 1 - b]) b++;
  const core = surface.slice(a, surface.length - b);
  const rt = reading.slice(a, reading.length - b);
  return [[surface.slice(0, a), null], [core, rt || null], [surface.slice(surface.length - b), null]].filter(([t]) => t) as [string, string | null][];
}

// small: body-sized text, where half size would be too small to read.
export function Ruby({ text, rt, small }: { text: string; rt: string; small?: boolean }) {
  return <ruby>{text}<rt className={cx(small ? "text-[0.62em]" : "text-[0.5em]", "text-reading font-normal select-none")}>{rt}</rt></ruby>;
}

function Word({ t, furigana }: { t: Token; furigana: FuriganaMode }) {
  const show = t.reading && HAS_KANJI.test(t.surface) && kataToHira(t.surface) !== t.reading &&
    (furigana === "always" || (furigana === "unknown" && !KNOWN.includes(t.readingMastery)));
  if (!show) return <>{t.surface}</>;
  return <>{(t.ruby ?? rubyParts(t.surface, t.reading)).map(([text, rt], i) => rt
    ? <Ruby key={i} text={text} rt={rt} />
    : <span key={i}>{text}</span>)}</>;
}

interface Props {
  sentences?: Sentence[];
  text?: string;                   // tokenized on the server when `sentences` isn't given
  source?: LookupSource;           // stored with mined sentences
  furigana?: FuriganaMode;         // overrides the setting
  hideEnglish?: boolean;           // immersion toggle: English only on request
  className?: string;
  onStudied?: (entryId: number) => void;
  onMined?: () => void;
  afterParagraph?: (index: number) => ReactNode; // shown under each paragraph (a translation, for graded texts)
}

export function LookupText({ sentences: given, text, source, furigana, hideEnglish, className, onStudied, onMined, afterParagraph }: Props) {
  const settings = useReaderSettings();
  const [sentences, setSentences] = useState<Sentence[] | null>(given ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (given) { setSentences(given); return; }
    if (text === undefined) return;
    let live = true;
    api<{ sentences: Sentence[] }>("/reader/tokenize", { body: { text } })
      .then((r) => live && setSentences(r.sentences))
      .catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [given, text]);

  // Flat list of lookup-able words, for keyboard navigation.
  const words = useMemo(() => (sentences ?? []).flatMap((s, si) => s.tokens.flatMap((t, ti) => (t.entryId ? [{ si, ti }] : []))), [sentences]);
  const [sel, setSel] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const els = useRef(new Map<string, HTMLElement>());
  const box = useRef<HTMLDivElement>(null);

  const select = useCallback((i: number, openIt?: boolean) => {
    setSel(i);
    if (openIt !== undefined) setOpen(openIt);
    const w = words[i];
    els.current.get(`${w.si}:${w.ti}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [words]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!words.length) return;
    if (["ArrowRight", "ArrowDown"].includes(e.key)) { e.preventDefault(); select(sel === null ? 0 : Math.min(words.length - 1, sel + 1)); }
    else if (["ArrowLeft", "ArrowUp"].includes(e.key)) { e.preventDefault(); select(sel === null ? 0 : Math.max(0, sel - 1)); }
    else if (e.key === "Enter" && sel !== null) { e.preventDefault(); setOpen(true); }
    else if (e.key === "Escape") { setOpen(false); }
  };

  const markStudied = (entryId: number) => {
    setSentences((ss) => ss && ss.map((s) => ({ ...s, tokens: s.tokens.map((t) => (t.entryId === entryId && t.mastery === "none" ? { ...t, mastery: "new" as Mastery } : t)) })));
    onStudied?.(entryId);
  };

  if (error) return <p className="text-sm text-accent">{error}</p>;
  if (!sentences || !settings) return <p className="text-sm text-ink-faint">Reading…</p>;
  const mode = furigana ?? settings.furigana;
  const current = sel !== null ? words[sel] : null;
  const currentKey = current ? `${current.si}:${current.ti}` : null;

  // Paragraphs: a newline in the source starts a new one.
  const paragraphs: { s: Sentence; si: number }[][] = [[]];
  sentences.forEach((s, si) => { paragraphs[paragraphs.length - 1].push({ s, si }); if (s.breaks) paragraphs.push([]); });
  let wi = -1;

  return (
    <div ref={box} tabIndex={0} onKeyDown={onKey} lang="ja" aria-label="Japanese text. Use the arrow keys to move between words and Enter to look one up."
      className={cx("jp outline-none focus-visible:ring-2 focus-visible:ring-accent/30 rounded-md", className)}>
      {paragraphs.filter((p) => p.length).map((p, pi) => (
        <Fragment key={pi}>
        <p className={cx(afterParagraph ? "mb-[0.2em]" : "mb-[0.9em] last:mb-0")}>
          {p.map(({ s, si }) => (
            <span key={si} data-start={s.start} data-sentence={si}>
              {s.tokens.map((t, ti) => {
                if (!t.entryId) return <Word key={ti} t={t} furigana={mode} />;
                const idx = ++wi;
                const key = `${si}:${ti}`;
                return (
                  <span
                    key={ti}
                    ref={(el) => { if (el) els.current.set(key, el); else els.current.delete(key); }}
                    data-word
                    onClick={() => { setSel(idx); setOpen(true); }}
                    className={cx(
                      "cursor-pointer rounded-[3px] transition-colors hover:bg-accent-soft",
                      t.isContent && t.mastery === "none" && "underline decoration-dotted decoration-ink-faint/80 underline-offset-[0.3em] decoration-[1.5px]",
                      t.isContent && LEARNING.includes(t.mastery) && "bg-m-learning/15",
                      key === currentKey && "bg-accent-soft ring-1 ring-accent/40",
                    )}
                  >
                    <Word t={t} furigana={mode} />
                  </span>
                );
              })}
            </span>
          ))}
        </p>
        {afterParagraph?.(pi)}
        </Fragment>
      ))}
      {open && current && (
        <WordPopover
          key={currentKey}
          token={sentences[current.si].tokens[current.ti]}
          sentence={sentences[current.si]}
          anchor={els.current.get(currentKey!) ?? null}
          source={source}
          profile={settings.dictionaryProfile}
          hideEnglish={!!hideEnglish}
          onClose={() => { setOpen(false); box.current?.focus({ preventScroll: true }); }}
          onStudied={markStudied}
          onMined={onMined}
        />
      )}
    </div>
  );
}

// ----- Popover (bottom sheet on phones) -----

function useIsPhone() {
  const [phone, setPhone] = useState(() => typeof matchMedia !== "undefined" && !matchMedia("(min-width: 768px)").matches);
  useEffect(() => {
    const mq = matchMedia("(min-width: 768px)");
    const on = () => setPhone(!mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

function WordPopover({ token, sentence, anchor, source, profile, hideEnglish, onClose, onStudied, onMined }: {
  token: Token; sentence: Sentence; anchor: HTMLElement | null; source?: LookupSource; profile: DictionaryProfile; hideEnglish: boolean;
  onClose: () => void; onStudied: (id: number) => void; onMined?: () => void;
}) {
  const phone = useIsPhone();
  const [w, setW] = useState<WordDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [studying, setStudying] = useState(token.mastery !== "none");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [, rerender] = useState(0);

  useEffect(() => {
    api<WordDetail>(`/words/${token.entryId}`).then(setW).catch((e) => setError((e as Error).message));
  }, [token.entryId]);

  // Close on Escape or a click outside (a click on another word just moves the popover).
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const down = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (ref.current?.contains(el) || el.closest?.("[data-word]")) return;
      onClose();
    };
    const scroll = () => rerender((n) => n + 1);
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", down);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", scroll);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("mousedown", down);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", scroll);
    };
  }, [onClose]);

  // Desktop: below the word, or above it when there's no room.
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => { if (ref.current) setHeight(ref.current.offsetHeight); });
  let style: React.CSSProperties | undefined;
  if (!phone && anchor) {
    const r = anchor.getBoundingClientRect();
    const width = 360;
    const left = Math.max(8, Math.min(r.left, innerWidth - width - 8));
    const below = r.bottom + 6 + height < innerHeight - 8 || r.top < height + 14;
    style = { left, width, ...(below ? { top: r.bottom + 6 } : { top: r.top - 6 - height }) };
  }

  const study = async () => {
    setBusy(true);
    try {
      const r = await api<{ addedKanji: string[] }>("/items", { body: { kind: "vocab", ref: String(token.entryId) } });
      setStudying(true);
      setNote(r.addedKanji.length ? `Added to your study, with kanji ${r.addedKanji.join(" ")}` : "Added to your study");
      onStudied(token.entryId!);
    } catch (e) { setNote((e as Error).message); } finally { setBusy(false); }
  };
  const mine = async () => {
    setBusy(true);
    try {
      const r = await api<{ duplicate: boolean }>("/reader/mine", {
        body: { text: sentence.text.trim(), source: source?.title ?? null, source_url: source?.url ?? null, entryIds: [token.entryId] },
      });
      setNote(r.duplicate ? "Sentence already saved; this word was added to it" : "Sentence saved to Mined sentences");
      onMined?.();
    } catch (e) { setNote((e as Error).message); } finally { setBusy(false); }
  };

  const reading = w?.word.kana[0]?.text ?? token.reading;
  const body = (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span lang="ja" className="jp text-3xl leading-tight">{w?.headword ?? token.base}</span>
            {reading && reading !== (w?.headword ?? token.base) && <span lang="ja" className="jp text-lg text-reading">{reading}</span>}
          </div>
          {token.surface !== token.base && <div className="text-[11px] text-ink-faint">in the text: <span className="jp">{token.surface}</span></div>}
        </div>
        <button onClick={onClose} aria-label="Close" className="text-ink-faint hover:text-ink px-1">✕</button>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        {w?.pitch.slice(0, 1).map((p) => <Pitch key={p.reading} reading={p.reading} patterns={p.patterns} />)}
        {reading && <PlayButton text={saidAs(reading, w?.word.sense[0]?.partOfSpeech)} />}
      </div>
      <div className="mt-3 max-h-[38vh] md:max-h-56 overflow-y-auto pr-1">
        {error ? <p className="text-sm text-accent">{error}</p> : !w ? <p className="text-sm text-ink-faint">Loading…</p> : <Meanings w={w} profile={profile} hideEnglish={hideEnglish} />}
      </div>
      <div className="mt-3 text-[11px] text-ink-faint">
        {studying ? `Studying · meaning: ${MASTERY_LABEL[token.mastery === "none" ? "new" : token.mastery]}` : "Not studying yet"}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {!studying && <Button variant="primary" onClick={study} disabled={busy}>Study this word</Button>}
        <Button onClick={mine} disabled={busy}>Save sentence</Button>
        <Link to={`/word/${token.entryId}`} className="inline-flex items-center h-8 px-3 rounded-md text-sm text-ink-soft hover:bg-paper border border-transparent hover:border-line">Open</Link>
      </div>
      {note && <p className="mt-2 text-xs text-ink-soft" role="status">{note}</p>}
    </>
  );

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${token.base} — dictionary`}
      lang="en"
      style={style}
      className={cx(
        "font-sans fixed z-40 bg-panel border border-line shadow-lg p-4 text-ink text-base leading-normal tracking-normal",
        phone ? "inset-x-0 bottom-0 rounded-t-xl max-h-[75vh] overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom))]" : "rounded-lg",
        !phone && !anchor && "right-4 bottom-4 w-[360px]",
      )}
    >
      {phone && <div className="mx-auto -mt-1 mb-2 h-1 w-10 rounded-full bg-line" aria-hidden />}
      {body}
    </div>
  );
}

function Meanings({ w, profile, hideEnglish }: { w: WordDetail; profile: DictionaryProfile; hideEnglish: boolean }) {
  const [reveal, setReveal] = useState(false);
  const japanese = w.userDefinitions.filter((d) => !d.language || d.language.startsWith("ja"));
  const english = (
    <ol className="space-y-1">
      {w.word.sense.slice(0, 6).map((s, i) => (
        <li key={i} className="flex gap-2 text-sm">
          <span className="text-ink-faint tabular-nums w-3 shrink-0">{i + 1}</span>
          <div>
            {s.partOfSpeech.length > 0 && <Tags className="text-[10.5px] text-ink-faint mr-1.5" tags={s.partOfSpeech.slice(0, 2)} />}
            {s.gloss.map((g) => g.text).join("; ")}
          </div>
        </li>
      ))}
    </ol>
  );
  const jpDefs: ReactNode = japanese.slice(0, 2).map((d, i) => (
    <div key={i} className="space-y-1">
      <div className="text-[10.5px] text-ink-faint">{d.dictionary}</div>
      {d.definitions.slice(0, 4).map((x, j) => <p key={j} lang="ja" className="jp whitespace-pre-line text-[15px] leading-relaxed">{x}</p>)}
      {d.url && <a href={d.url} target="_blank" rel="noreferrer" className="block text-[10px] text-ink-faint underline">{d.credit}</a>}
    </div>
  ));
  const showEnglishButton = <button onClick={() => setReveal(true)} className="text-xs text-ink-soft underline">Show English</button>;

  if (profile === "assisted" && !hideEnglish) return english;
  if (profile === "assisted") return reveal ? english : showEnglishButton;
  if (profile === "monolingual") {
    if (!japanese.length) {
      return (
        <div className="space-y-2">
          <p className="text-xs text-ink-soft">No Japanese definition for this word — import a dictionary in <Link to="/dictionaries" className="underline">Dictionaries</Link> for more.</p>
          {hideEnglish && !reveal ? showEnglishButton : english}
        </div>
      );
    }
    return (
      <div className="space-y-3">
        {jpDefs}
        <details open={reveal}>
          <summary className="text-xs text-ink-faint cursor-pointer">English (JMdict)</summary>
          <div className="mt-1">{english}</div>
        </details>
      </div>
    );
  }
  // immersion
  return (
    <div className="space-y-3">
      {japanese.length ? jpDefs : <p className="text-xs text-ink-faint">No Japanese definition for this word — <Link to="/dictionaries" className="underline">import a Japanese dictionary</Link> for more.</p>}
      {reveal ? english : showEnglishButton}
    </div>
  );
}
