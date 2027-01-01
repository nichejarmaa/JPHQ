import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tags } from "../components/WordType.tsx";
import { Link, useSearchParams } from "react-router-dom";
import { toHiragana, toKatakana } from "wanakana";
import { api, sendReview, undoAnswer, useApi } from "../lib/api.ts";
import { cardKey, cardMeanings, keysAreText, suggested } from "../lib/cardKeys.ts";
import { hasKeyboard } from "../components/Continue.tsx";
import { matchMeaning } from "../../shared/meanings.ts";
import { interval } from "../lib/format.ts";
import type { NoteCard, Queue, ReviewCard } from "../lib/types.ts";
import { Button, ErrorNote, Loading, cx } from "../components/ui.tsx";
import { DIMENSIONS, RATINGS } from "../../shared/model.ts";
import { ExampleText, Furigana, markOf, useExampleFurigana } from "../components/Furigana.tsx";
import { NativeAudio, WordVoice, playNative, speakWord, type NativeAudioInfo } from "../components/NativeAudio.tsx";
import { saidAs, speak, voicesReady } from "../lib/speech.ts";
import { VoiceNote } from "../components/VoiceNote.tsx";
import { Pitch, accentKana, formatKanjiReading, readingInWord } from "../components/Pitch.tsx";
import { KanaReviewCard } from "../components/kana/KanaReviewCard.tsx";
import { prepareHeard } from "../components/kana/heard.ts";
import { ConvoReviewCard } from "../components/ConvoReviewCard.tsx";
import { listeningOff, needsListening, setListeningOff, useListeningOff } from "../lib/listening.ts";

const LEARN_AHEAD_MS = 20 * 60_000;   // short learning steps come back within the session
const MAX_COUNTED_MS = 90_000;        // cap per-card time so a pause doesn't inflate study time

type Pending = ReviewCard & { showAt: number };
// The box a key was pressed in, if any (see keysAreText).
const boxOf = (t: EventTarget | null) => (t instanceof HTMLInputElement ? { meaning: "meaning" in t.dataset, value: t.value } : null);
const LESSON_NAMES: Record<string, string> = {
  all: "Everything", kana: "Kana", hiragana: "Hiragana", katakana: "Katakana", vocab: "Words", kanji: "Kanji", grammar: "Grammar", radical: "Radicals", convo: "Conversation", note: "My cards",
};
// Review's filter chips: one section at a time, with what's due in each.
const CHIPS = [["", "All"], ["vocab", "Words"], ["kanji", "Kanji"], ["kana", "Kana"], ["hiragana", "Hiragana"], ["katakana", "Katakana"],
  ["grammar", "Grammar"], ["radical", "Radicals"], ["convo", "Conversation"], ["note", "My cards"]] as const;

export function Review() {
  const [params, setParams] = useSearchParams();
  const kind = params.get("kind") ?? "";
  const mode = params.get("mode");
  const known = mode === "known"; // Practise: go over cards you've already learned (all, or ?kind=)
  const practice = mode === "weak" || known; // never changes the schedule
  const lesson = params.get("lesson"); // quick study (Today, Kana): all | kana | vocab | kanji | grammar
  const [cards, setCards] = useState<Pending[] | null>(null);
  const [meta, setMeta] = useState<Omit<Queue, "cards"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState({ count: 0, again: 0 });
  const [aside, setAside] = useState(0); // listening cards set aside by "Can't listen now"
  const listenOffUntil = useListeningOff();
  const [dueIn, setDueIn] = useState<Record<string, number> | null>(null);
  // Answers given this session, newest last, so they can be undone in turn.
  const [answered, setAnswered] = useState<{ card: Pending; reviewId: string; rating: number; dueCounted: boolean }[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const settings = useApi<{ typeMeanings?: boolean }>("/settings");
  const typeMeanings = settings.data ? settings.data.typeMeanings !== false : settings.error !== null;

  const load = useCallback(async () => {
    setCards(null);
    // While listening is off, listening cards stay out of the session (still due, not answered).
    const keep = (all: ReviewCard[]) => {
      const off = listeningOff();
      setAside(off ? all.filter(needsListening).length : 0);
      return all.filter((c) => !off || !needsListening(c)).map((c) => ({ ...c, showAt: 0 }));
    };
    try {
      if (practice) {
        const r = await api<{ cards: ReviewCard[] }>(known ? `/review/known?limit=30${kind ? `&kind=${kind}` : ""}` : "/review/weak?limit=40");
        setCards(keep(r.cards));
        setMeta(null);
      } else if (lesson) {
        const q = await api<Queue>(`/lesson/${lesson}`, { method: "POST" });
        setCards(keep(q.cards));
        setMeta(q);
      } else {
        const [q, d] = await Promise.all([api<Queue>(`/review/queue?limit=100${kind ? `&kind=${kind}` : ""}`), api<Record<string, number>>("/review/due")]);
        setCards(keep(q.cards));
        setMeta(q);
        setDueIn(d);
      }
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      setCards([]);
    }
  }, [kind, practice, known, lesson]);
  useEffect(() => { void load(); }, [load]);

  // Next card: anything ready now, else (learn-ahead) the soonest learning card.
  const now = Date.now();
  const current = useMemo(() => {
    if (!cards?.length) return null;
    return cards.find((c) => c.showAt <= now) ?? [...cards].sort((a, b) => a.showAt - b.showAt)[0];
  }, [cards, now]);

  // The next card's recording loads while this one is answered.
  const next = cards?.find((c) => c !== current && c.showAt <= now);
  useEffect(() => { if (next?.dimension === "kana_listening") prepareHeard(next.ref); }, [next?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A due card answered (or un-answered): one less (more) due in its sections.
  const countDue = (card: Pending, by: number) => {
    const script = card.kind === "kana" ? (card.ref < "゠" ? "hiragana" : "katakana") : null;
    setDueIn((d) => d && Object.fromEntries(Object.entries(d).map(([k, n]) => [k, [card.kind, script, "all"].includes(k) ? Math.max(0, n + by) : n])));
  };

  const grade = async (card: Pending, rating: 1 | 2 | 3 | 4, ms: number) => {
    const rest = cards!.filter((c) => c !== card);
    const reviewId = crypto.randomUUID();
    const dueCounted = !practice && card.state !== 0 && card.showAt === 0;
    setDone((d) => ({ count: d.count + 1, again: d.again + (rating === 1 ? 1 : 0) }));
    setAnswered((a) => [...a.slice(-49), { card, reviewId, rating, dueCounted }]);
    setNotice(null);
    if (practice) {
      // Practice: failed cards come back later in this drill; nothing changes the FSRS schedule.
      setCards(rating === 1 ? [...rest, { ...card, showAt: Date.now() + 60_000 }] : rest);
      void sendReview({ id: reviewId, cardId: card.id, rating, reviewedAt: Date.now(), durationMs: ms, mode: "practice" });
      return;
    }
    setCards(rest);
    if (dueCounted) countDue(card, -1);
    const result = await sendReview({ id: reviewId, cardId: card.id, rating, reviewedAt: Date.now(), durationMs: ms });
    if (result?.ok && result.dueAt && result.dueAt - Date.now() < LEARN_AHEAD_MS) {
      setCards((cs) => [...(cs ?? []), { ...card, state: result.state ?? card.state, showAt: result.dueAt!, intervals: undefined }]);
    }
  };

  // Undo the last answer: the card comes back first, as it was.
  const undo = async () => {
    const last = answered[answered.length - 1];
    if (!last) return;
    try {
      await undoAnswer(last.reviewId);
    } catch (e) {
      setNotice((e as Error).message);
      return;
    }
    setAnswered((a) => a.slice(0, -1));
    setDone((d) => ({ count: Math.max(0, d.count - 1), again: Math.max(0, d.again - (last.rating === 1 ? 1 : 0)) }));
    setCards((cs) => [{ ...last.card, showAt: 0 }, ...(cs ?? []).filter((c) => c.id !== last.card.id)]);
    if (last.dueCounted) countDue(last.card, 1);
    setNotice("Answer undone");
  };

  // Bury: out of Review until tomorrow (this device only).
  const bury = async (card: Pending) => {
    try {
      await api("/cards/bury", { body: { ids: [card.id] } });
    } catch (e) {
      setNotice((e as Error).message);
      return;
    }
    setCards((cs) => (cs ?? []).filter((c) => c.id !== card.id));
    if (card.state !== 0 && card.showAt === 0 && !practice) countDue(card, -1);
    setNotice("Buried until tomorrow");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || keysAreText(boxOf(e.target))) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); void undo(); }
      else if (e.key === "-" && current && !practice) { e.preventDefault(); void bury(current); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const cantListen = () => {
    setListeningOff(true);
    setAside((n) => n + (cards ?? []).filter(needsListening).length);
    setCards((cs) => (cs ?? []).filter((c) => !needsListening(c)));
  };

  const listenBar = listenOffUntil > 0 && (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[13px] bg-paper border-b border-line">
      <span className="text-ink-soft">
        Listening is off until {new Date(listenOffUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
        {aside > 0 && ` · ${aside} listening card${aside > 1 ? "s" : ""} set aside, still due`}
      </span>
      <button className="text-accent hover:underline" onClick={() => { setListeningOff(false); void load(); }}>Turn listening back on</button>
    </div>
  );

  const noticeBar = notice && (
    <div className="flex items-center gap-3 px-4 py-1.5 text-[13px] bg-paper border-b border-line">
      <span className="text-ink-soft">{notice}</span>
      <button className="ml-auto text-ink-faint hover:text-ink" onClick={() => setNotice(null)} aria-label="Dismiss">✕</button>
    </div>
  );

  const header = (
    <div className="flex items-center gap-3 px-4 h-12 border-b border-line bg-panel">
      <Link to="/" className="text-sm text-ink-soft hover:text-ink" aria-label="End session">✕</Link>
      {lesson || known ? <span className="text-sm font-medium">{lesson ? `Quick study · ${LESSON_NAMES[lesson] ?? lesson}` : `Practise · ${LESSON_NAMES[kind] ?? "everything you know"}`}</span> : <div className="flex gap-1 text-xs min-w-0 overflow-x-auto whitespace-nowrap [scrollbar-width:none]">
        {CHIPS.map(([k, label]) => {
          const n = dueIn?.[k || "all"];
          return (
            <button key={k} onClick={() => setParams(k ? { kind: k } : {})} title={n ? `${n} due` : "Nothing due"}
              className={cx("px-2 h-7 rounded-md", !practice && kind === k ? "bg-paper font-medium" : n || k === "" ? "text-ink-soft hover:bg-paper" : "text-ink-faint hover:bg-paper")}>
              {label}{n ? <span className="ml-1 text-accent tabular-nums">{n}</span> : null}
            </button>
          );
        })}
        <button onClick={() => setParams({ mode: "known" })} title="Go over cards you've already learned, from every area. Does not change their schedule."
          className="px-2 h-7 rounded-md text-ink-soft hover:bg-paper">Practise</button>
        <button onClick={() => setParams({ mode: "weak" })} title="Drill cards you often fail. Does not change their schedule."
          className={cx("px-2 h-7 rounded-md", practice ? "bg-paper font-medium" : "text-ink-soft hover:bg-paper")}>Weak spots</button>
      </div>}
      <div className="ml-auto shrink-0 flex items-center gap-1">
        {answered.length > 0 && (
          <button onClick={() => void undo()} title="Undo the last answer (Ctrl+Z)" className="px-2 h-7 rounded-md text-xs text-ink-soft hover:bg-paper">↶ Undo</button>
        )}
        {current && !practice && (
          <button onClick={() => void bury(current)} title="Hide this card until tomorrow, on this device (−)" className="px-2 h-7 rounded-md text-xs text-ink-soft hover:bg-paper">Bury</button>
        )}
        <span className="pl-1 text-xs text-ink-faint tabular-nums">{done.count} done{cards ? ` · ${cards.length} left` : ""}</span>
      </div>
    </div>
  );

  if (error) return <>{header}<ErrorNote error={error} /></>;
  if (!cards) return <>{header}<Loading /></>;
  if (!current) {
    return (
      <>
        {header}
        {noticeBar}
        {listenBar}
        <div className="max-w-md mx-auto p-8 text-center space-y-3">
          {known ? (
            <>
              <p className="text-lg font-medium">{done.count ? "Practice round done" : `Nothing learned yet${kind ? ` in ${LESSON_NAMES[kind]?.toLowerCase() ?? kind}` : ""}`}</p>
              <p className="text-sm text-ink-soft">{done.count ? `${done.count} cards · ${done.again} again. ` : ""}Practice never changes when cards are next due.</p>
              <div className="flex justify-center gap-2 pt-2">
                <Link to="/"><Button>Back to Today</Button></Link>
                {done.count > 0 && <Button variant="primary" onClick={() => { setDone({ count: 0, again: 0 }); void load(); }}>Another round</Button>}
              </div>
            </>
          ) : lesson ? (
            <>
              <p className="text-lg font-medium">{done.count ? "Nice, that's this round done" : `No ${LESSON_NAMES[lesson]?.toLowerCase() ?? "cards"} left to study`}</p>
              {done.count > 0 && <p className="text-sm text-ink-soft">{done.count} cards · {done.again} again. Keep going for the next new ones.</p>}
              <div className="flex justify-center gap-2 pt-2">
                <Link to="/"><Button>Back to Today</Button></Link>
                <Button variant="primary" onClick={() => { setDone({ count: 0, again: 0 }); void load(); }}>Keep going</Button>
              </div>
            </>
          ) : <>
          <p className="text-lg font-medium">{done.count ? "Session complete" : practice ? "No weak cards yet" : "Nothing to review"}</p>
          {done.count > 0 && <p className="text-sm text-ink-soft">{done.count} reviews · {done.again} again</p>}
          {meta?.reviewLimitReached && <p className="text-sm text-ink-soft">Daily review limit reached (change it in Settings).</p>}
          {!!meta?.unavailable && <p className="text-sm text-ink-soft">{meta.unavailable} card{meta.unavailable > 1 ? "s use words" : " uses a word"} not in this device's dictionary; review {meta.unavailable > 1 ? "them" : "it"} on the desktop.</p>}
          {practice && <p className="text-sm text-ink-soft">Practice drills never change when cards are scheduled.</p>}
          {!practice && (
            <p className="text-sm text-ink-soft">
              Cards you answer leave Review until they're due again, from minutes to days later: that spacing is what makes them stick.
              To keep practising now without changing it, try the <Link to="/kana/drill" className="text-accent hover:underline">kana speed drill</Link>,{" "}
              <Link to="/flash" className="text-accent hover:underline">flash reading</Link> or{" "}
              <button onClick={() => setParams({ mode: "weak" })} className="text-accent hover:underline">weak spots</button>.
            </p>
          )}
          <div className="flex justify-center gap-2 pt-2">
            <Button onClick={() => void load()}>Check again</Button>
            <Link to="/"><Button variant="primary">Back to Today</Button></Link>
          </div>
          </>}
        </div>
      </>
    );
  }
  return (
    <div className="flex flex-col h-full">
      {header}
      {noticeBar}
      {listenBar}
      {current.kind === "kana"
        ? <KanaReviewCard key={`${current.id}-${done.count}`} card={current} practice={practice} onGrade={(r, ms) => void grade(current, r, ms)} onCantListen={cantListen} />
        : current.kind === "convo"
        ? <ConvoReviewCard key={`${current.id}-${done.count}`} card={current} practice={practice} onGrade={(r, ms) => void grade(current, r, ms)} />
        : <CardView key={`${current.id}-${done.count}`} card={current} practice={practice} typeMeanings={typeMeanings} onGrade={(r, ms) => void grade(current, r, ms)} onCantListen={cantListen} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

function acceptedAnswers(card: ReviewCard): { answers: string[]; script: "hiragana" | "katakana" } | null {
  const dim = card.dimension;
  if (dim === "kanji_onyomi" && card.kanji) return { answers: card.kanji.on.map((r) => toKatakana(r)), script: "katakana" };
  if (dim === "kanji_kunyomi" && card.kanji) {
    // KANJIDIC kun readings mark okurigana with "." and affixes with "-": た.べる accepts たべる or た.
    const answers = card.kanji.kun.flatMap((r) => { const c = r.replace(/-/g, ""); return [c.replace(".", ""), c.split(".")[0]]; });
    return { answers, script: "hiragana" };
  }
  if (dim === "vocab_reading" && card.word) return { answers: card.word.word.kana.map((k) => toHiragana(k.text)), script: "hiragana" };
  return null;
}

function CardView({ card, practice, typeMeanings, onGrade, onCantListen }: { card: ReviewCard; practice: boolean; typeMeanings: boolean; onGrade: (r: 1 | 2 | 3 | 4, ms: number) => void; onCantListen: () => void }) {
  const [revealed, setRevealed] = useState(false);
  const [verdict, setVerdict] = useState<boolean | null>(null);
  const started = useRef(Date.now());
  const input = useRef<HTMLInputElement>(null);
  const typed = acceptedAnswers(card);
  const meanings = useMemo(() => (typeMeanings ? cardMeanings(card) : null), [card, typeMeanings]);
  const [matched, setMatched] = useState<string | null>(null);
  const [meaningTyped, setMeaningTyped] = useState(false);
  const cloze = useMemo(() => (card.dimension === "vocab_cloze" || card.dimension === "vocab_context" ? pickCloze(card) : null), [card]);
  const [voice, setVoice] = useState(true);
  const listenText = saidAs(card.word?.word.kana[0]?.text ?? card.word?.headword ?? "", card.word?.word.sense[0]?.partOfSpeech);
  const listenAccent = card.word?.pitch.find((p) => p.reading === listenText)?.patterns[0];

  // Listening cards play the word once on arrival: its native recording if there is one, else the device voice.
  useEffect(() => {
    if (card.dimension !== "vocab_listening") return;
    if (card.word?.wordAudio) { void playNative(card.word.wordAudio); return; }
    let live = true;
    void voicesReady().then((ok) => { if (!live) return; setVoice(ok); if (ok) speak(listenText, { kana: accentKana(listenText, listenAccent) }); });
    return () => { live = false; };
  }, [card.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [preview, setPreview] = useState("");
  const convert = (v: string) => (typed?.script === "katakana" ? toKatakana(v) : toHiragana(v));
  useEffect(() => {
    setPreview("");
    if (typed) input.current?.focus();
  }, [card.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // On a phone this would open the keyboard over a card that's usually just flipped.
  useEffect(() => { if (meanings && hasKeyboard()) input.current?.focus(); }, [card.id, !meanings]); // eslint-disable-line react-hooks/exhaustive-deps

  const reveal = () => {
    if (revealed) return;
    if (meanings && input.current?.value.trim()) {
      const hit = matchMeaning(input.current.value, meanings);
      setMatched(hit);
      setVerdict(hit !== null);
      input.current.blur(); // closes the phone's keyboard, so the answer has room
    }
    if (typed && input.current) {
      const v = input.current.value.trim();
      if (v) {
        const norm = convert(v);
        setVerdict(typed.answers.includes(norm));
      }
    }
    setRevealed(true);
  };
  const submit = (r: 1 | 2 | 3 | 4) => onGrade(r, Math.min(Date.now() - started.current, MAX_COUNTED_MS));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement) return;
      if ((e.key === "r" || e.key === "R") && !(e.target instanceof HTMLInputElement) && card.word) { e.preventDefault(); speakWord(listenText, card.word.wordAudio, listenAccent); return; }
      const act = cardKey(e.key, { revealed, text: keysAreText(boxOf(e.target)), meaning: !!meanings, verdict });
      if (act === null) return;
      e.preventDefault();
      if (act === "reveal") reveal(); else submit(act);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const dim = DIMENSIONS[card.dimension];
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-2xl mx-auto px-4 py-6 md:py-10">
          <div className="flex items-center justify-center gap-2 mb-6 text-xs">
            <span className={cx("px-2 py-0.5 rounded-full", card.dimension.includes("yomi") || card.dimension === "vocab_reading" ? "bg-reading-soft text-reading" : "bg-line/60 text-ink-soft")}>
              {card.kind === "kanji" ? "Kanji" : card.kind === "grammar" ? "Grammar" : card.kind === "radical" ? "Radical" : card.kind === "note" ? "My card" : "Word"} · {dim.label}
            </span>
            {card.state === 0 && <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent">New</span>}
            {practice && <span className="px-2 py-0.5 rounded-full bg-line/60 text-ink-soft">Practice — schedule unchanged</span>}
          </div>

          <Prompt card={card} cloze={cloze} voice={voice} />

          {typed && (
            <div className="mt-6 max-w-xs mx-auto">
              <input
                ref={input}
                lang="ja"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={revealed}
                placeholder={typed.script === "katakana" ? "type in romaji → カタカナ" : "type in romaji → ひらがな"}
                aria-label="Your answer"
                onChange={(e) => setPreview(e.target.value.trim() ? convert(e.target.value.trim()) : "")}
                className={cx(
                  "jp w-full h-11 rounded-md border bg-panel text-center text-lg outline-none",
                  verdict === true && "border-m-mature", verdict === false && "border-accent", verdict === null && "border-line focus:border-ink-faint",
                )}
              />
              {verdict === null && preview && <p lang="ja" className="jp mt-1 text-center text-sm text-reading">{preview}</p>}
              {verdict !== null && (
                <p className={cx("mt-1 text-center text-sm", verdict ? "text-m-mature" : "text-accent")}>{verdict ? "Correct" : "Not one of the listed readings"}</p>
              )}
            </div>
          )}

          {meanings && (!revealed || verdict !== null) && (
            <div className="mt-8 max-w-xs mx-auto">
              <input
                ref={input}
                data-meaning
                lang="en"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="go"
                disabled={revealed}
                placeholder="type the meaning (optional)"
                aria-label="The meaning in English (optional)"
                // A space alone shows the answer. Phone keyboards and a Japanese IME type it without a usable key event.
                onChange={(e) => {
                  setMeaningTyped(!!e.target.value.trim());
                  if (e.target.value && !e.target.value.trim()) { e.target.value = ""; reveal(); }
                }}
                className={cx("w-full h-11 rounded-md border bg-panel px-3 text-center text-lg outline-none",
                  verdict ? "border-m-mature" : "border-line focus:border-ink-faint")}
              />
              {verdict !== null && (
                <p className={cx("mt-1 text-center text-sm", verdict ? "text-m-mature" : "text-ink-soft")}>
                  {verdict ? `Matches “${matched}”` : "Not one of the listed meanings. Pick a grade."}
                </p>
              )}
            </div>
          )}

          {revealed && <Answer card={card} cloze={cloze} />}
        </div>
      </div>

      <div className="border-t border-line bg-panel px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto">
          {!revealed ? (
            <div className="flex gap-2">
              {needsListening(card) && <Button className="h-12 shrink-0" onClick={onCantListen} title="Set listening cards aside for an hour; they stay due">Can't listen now</Button>}
              <Button variant="primary" className="flex-1 h-12 text-base" onClick={reveal}>
                Show answer <kbd className="!text-white/70 !border-white/30 ml-2">{meaningTyped ? "Enter" : "Space"}</kbd>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {RATINGS.map((r) => (
                <button
                  key={r.value}
                  onClick={() => submit(r.value)}
                  className={cx(
                    "h-14 rounded-md border flex flex-col items-center justify-center text-sm font-medium",
                    suggested({ meaning: !!meanings, verdict }) === r.value ? "border-ink bg-ink text-paper" : "border-line hover:bg-paper",
                  )}
                >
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

type ClozeExample = { jp: string; en: string | null; form: string; id: string; audio: NativeAudioInfo | null } | null;

// A real sentence that contains the word (JMdict-linked examples and natively recorded sentences);
// recorded ones are preferred, since hearing it is half the point.
function pickCloze(card: ReviewCard): ClozeExample {
  const w = card.word;
  if (!w) return null;
  const linked = w.word.sense.flatMap((s) => s.examples ?? []).flatMap((ex) => {
    const jp = ex.sentences.find((x) => x.lang === "jpn")?.text;
    if (!jp || !ex.text || !jp.includes(ex.text)) return [];
    return [{ jp, en: ex.sentences.find((x) => x.lang === "eng")?.text ?? null, form: ex.text, id: ex.source.value, audio: w.exampleAudio[ex.source.value] ?? null }];
  });
  const recorded = w.recordedSentences.filter((r) => r.jp.includes(r.form))
    .map((r) => ({ jp: r.jp, en: r.en, form: r.form, id: String(r.id), audio: r.audio }));
  const all = [...linked, ...recorded.filter((r) => !linked.some((l) => l.id === r.id))];
  if (!all.length) return null;
  const withAudio = all.filter((x) => x.audio);
  const pool = withAudio.length ? withAudio : all;
  return pool[Math.floor(Math.random() * pool.length)];
}

function grammarRegex(match: string | null | undefined): RegExp | null {
  if (!match) return null;
  try { return new RegExp(match); } catch { return null; }
}

// Splits text around the first match of `find` (a string or regex) so it can be highlighted or blanked.
function splitAt(text: string, find: string | RegExp | null): [string, string, string] | null {
  if (!find) return null;
  if (typeof find === "string") {
    const i = text.indexOf(find);
    return i < 0 ? null : [text.slice(0, i), find, text.slice(i + find.length)];
  }
  const m = find.exec(text);
  return m ? [text.slice(0, m.index), m[0], text.slice(m.index + m[0].length)] : null;
}

function Mark({ text, find }: { text: string; find: string | RegExp | null }) {
  const parts = splitAt(text, find);
  if (!parts) return <>{text}</>;
  return <>{parts[0]}<mark className="bg-accent-soft text-ink rounded-sm px-0.5">{parts[1]}</mark>{parts[2]}</>;
}

function Prompt({ card, cloze, voice }: { card: ReviewCard; cloze: ClozeExample; voice: boolean }) {
  const k = card.kanji;
  const w = card.word;
  const g = card.grammar;
  switch (card.dimension) {
    case "note_front":
    case "note_back":
    case "note_cloze":
      return <NotePrompt note={card.note!} dimension={card.dimension} />;
    case "kanji_meaning":
      return <Big>{k!.literal}</Big>;
    case "radical_meaning":
      return (
        <>
          <Big>{card.radical!.form}</Big>
          <p className="text-center text-sm text-ink-faint mt-2">What does this part mean when it&apos;s in a kanji?</p>
        </>
      );
    case "kanji_onyomi":
    case "kanji_kunyomi":
      return (
        <>
          <Big>{k!.literal}</Big>
          <p className="text-center text-sm text-ink-faint mt-2">{k!.meanings.slice(0, 3).join(", ")}</p>
        </>
      );
    case "kanji_writing":
      return (
        <div className="text-center space-y-3">
          <p className="text-2xl">{k!.meanings.slice(0, 3).join(", ")}</p>
          {/* A few common words with the kanji blanked: enough to pin down which kanji is meant. */}
          <ul className="space-y-1">
            {writingHints(k!).map((x) => (
              <li key={x.id} className="text-sm">
                <span className="jp text-lg">{x.text.split(k!.literal).join("〇")}</span>
                <span className="jp text-reading ml-2">{x.reading}</span>
                <span className="text-ink-faint ml-2">{x.gloss.split(/[,;]/)[0]}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink-faint">Write the kanji on paper, then check.</p>
        </div>
      );
    case "vocab_meaning":
    case "vocab_reading":
      return <Big small={w!.headword.length > 3}>{w!.headword}</Big>;
    case "vocab_listening":
      return (
        <div className="flex flex-col items-center gap-3">
          <WordVoice big text={saidAs(w!.word.kana[0]?.text ?? w!.headword, w!.word.sense[0]?.partOfSpeech)} audio={w!.wordAudio} accent={w!.pitch.find((p) => p.reading === w!.word.kana[0]?.text)?.patterns[0]} />
          <p className="text-sm text-ink-faint">What does this word mean? <kbd>R</kbd> replays</p>
          {!w!.wordAudio && <VoiceNote />}
          {!voice && !w!.wordAudio && <p className="text-sm text-accent">No Japanese voice is installed on this device. Add one in your system's speech settings; you can still reveal the answer.</p>}
        </div>
      );
    case "vocab_cloze":
      if (cloze) {
        const [before, , after] = splitAt(cloze.jp, cloze.form)!;
        return (
          <div className="text-center space-y-3">
            <p lang="ja" className="jp text-2xl md:text-3xl leading-relaxed">{before}<span className="text-accent">＿＿＿</span>{after}</p>
            {cloze.en && <p className="text-ink-soft">{cloze.en}</p>}
            <p className="text-sm text-ink-faint">Which word fills the blank?</p>
          </div>
        );
      }
      return <RecallPrompt card={card} note="No example sentence for this word, so this is a recall card." />;
    case "vocab_context":
      if (cloze) {
        return (
          <div className="text-center space-y-3">
            <p lang="ja" className="jp text-2xl md:text-3xl leading-relaxed"><Mark text={cloze.jp} find={cloze.form} /></p>
            {cloze.audio && <NativeAudio audio={cloze.audio} />}
            <p className="text-sm text-ink-faint">What does the highlighted word mean in this sentence?</p>
          </div>
        );
      }
      return <Big small={w!.headword.length > 3}>{w!.headword}</Big>;
    case "vocab_recall":
      return <RecallPrompt card={card} />;
    case "grammar_meaning":
      return <GrammarPrompt g={g!} />;
  }
}

function GrammarPrompt({ g }: { g: NonNullable<ReviewCard["grammar"]> }) {
  const e = g.example;
  useExampleFurigana(e ? [e.jp] : []);
  return (
    <div className="text-center space-y-3">
      {e ? (
        <>
          <p lang="ja" className="jp text-2xl md:text-3xl leading-loose"><ExampleText text={e.jp} mark={markOf(e.jp, e.spanStart, e.spanLength, grammarRegex(g.match))} /></p>
          {e.audio && <NativeAudio audio={e.audio} />}
          <p className="text-sm text-ink-faint">What does the highlighted part express?</p>
        </>
      ) : (
        <>
          <p lang="ja" className={cx("jp leading-normal", g.ask === "title" ? "text-3xl" : "text-4xl")}><Furigana text={g.pattern} readings={g.readings} /></p>
          <p className="text-sm text-ink-faint">{g.ask === "title" ? "What is it, and how does it work?" : "What does this pattern express?"}</p>
        </>
      )}
    </div>
  );
}

// The most common word for each of the kanji's readings (readings come ordered by JLPT level and
// frequency), falling back to the plain common-word list.
function writingHints(k: NonNullable<ReviewCard["kanji"]>) {
  const firsts = k.readings.filter((r) => r.type !== "special").flatMap((r) => r.words.slice(0, 1));
  const seen = new Set<number>();
  return [...firsts, ...k.words].filter((w) => !seen.has(w.id) && seen.add(w.id)).slice(0, 3);
}

function RecallPrompt({ card, note }: { card: ReviewCard; note?: string }) {
  const w = card.word!;
  return (
    <div className="text-center space-y-2">
      <p className="text-2xl">{w.word.sense[0]?.gloss.map((g) => g.text).join(", ")}</p>
      <Tags className="block text-sm text-ink-faint" sep=", " tags={w.word.sense[0]?.partOfSpeech ?? []} />
      {note && <p className="text-xs text-ink-faint">{note}</p>}
    </div>
  );
}

function Big({ children, small }: { children: string; small?: boolean }) {
  return <div lang="ja" className={cx("jp text-center leading-none", small ? "text-6xl md:text-7xl" : "text-8xl md:text-9xl")}>{children}</div>;
}

function Strokes({ paths }: { paths: string[] }) {
  return (
    <svg viewBox="0 0 109 109" className="mx-auto size-32 text-ink" role="img" aria-label="Stroke order (KanjiVG)">
      {paths.map((d, i) => <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}
    </svg>
  );
}

function Answer({ card, cloze }: { card: ReviewCard; cloze: ClozeExample }) {
  const k = card.kanji;
  const w = card.word;
  const g = card.grammar;
  return (
    <div className="mt-8 border-t border-line pt-6 space-y-4">
      {card.note && <NoteAnswer note={card.note} dimension={card.dimension} />}
      {k && (
        <>
          {card.dimension === "kanji_writing" && (k.strokePaths?.length
            ? <div><Strokes paths={k.strokePaths} /><p className="text-center text-[10px] text-ink-faint">Strokes: KanjiVG (CC BY-SA 3.0)</p></div>
            : <Big>{k.literal}</Big>)}
          <div className="text-center">
            <p className={cx("text-2xl", card.dimension === "kanji_meaning" && "font-semibold")}>{k.meanings.slice(0, 4).join(", ")}</p>
          </div>
          <KanjiReadings card={card} />
          {k.parts?.meaningPart && (
            <p className="text-center text-sm">
              <span className="jp text-lg" lang="ja">{k.parts.meaningPart}</span> <span className="text-ink-soft">{k.parts.meaningName}</span>
              <span className="text-ink-faint text-xs"> (meaning)</span>
              {k.parts.soundPart && <> + <span className="jp text-lg" lang="ja">{k.parts.soundPart}</span>
                {k.parts.soundReadings.length > 0 && <span className="jp text-reading"> {k.parts.soundReadings.join("・")}</span>}
                <span className="text-ink-faint text-xs"> (sound)</span></>}
            </p>
          )}
          {k.elements.length > 0 && (
            <p className="text-center text-sm text-ink-soft">
              Parts:{" "}
              {k.elements.map((e) => <span key={e.literal} className="jp mx-1">{e.literal}{"meanings" in e ? <span className="text-ink-faint text-xs"> {e.meanings[0]}</span> : null}</span>)}
            </p>
          )}
          {k.lookalikes.length > 0 && (
            <p className="text-center text-xs text-ink-faint">
              Don&apos;t confuse with{" "}
              {k.lookalikes.slice(0, 5).map((l) => <span key={l.literal} className="mx-1"><span className="jp text-sm text-ink-soft">{l.literal}</span> {l.meanings[0]}</span>)}
            </p>
          )}
          {k.notes && <p className="text-sm whitespace-pre-wrap rounded-md bg-paper p-2">{k.notes}</p>}
          <p className="text-center"><Link to={`/kanji/${k.literal}`} target="_blank" className="text-xs text-ink-faint hover:text-ink">Open kanji page ↗</Link></p>
        </>
      )}
      {card.radical && (
        <div className="text-center space-y-3">
          <p className="text-2xl font-semibold">{card.radical.name}</p>
          {card.radical.forms.length > 1 && <p className="text-sm text-ink-soft">Written <span className="jp text-lg" lang="ja">{card.radical.forms.join("・")}</span></p>}
          <div className="flex flex-wrap justify-center gap-2">
            {card.radical.examples.map((x) => (
              <span key={x.literal} className="rounded-md border border-line px-2 py-1 text-sm">
                <span className="jp text-xl mr-1" lang="ja">{x.literal}</span><span className="text-ink-soft">{x.meanings[0]}</span>
              </span>
            ))}
          </div>
          <p><Link to={`/radicals/${encodeURIComponent(card.radical.radical)}`} target="_blank" className="text-xs text-ink-faint hover:text-ink">Every kanji built on it ↗</Link></p>
        </div>
      )}
      {w && (
        <>
          {(card.dimension === "vocab_recall" || card.dimension === "vocab_listening" || (card.dimension === "vocab_cloze" && !cloze)) && (
            <Big small={w.headword.length > 3}>{w.headword}</Big>
          )}
          {(card.dimension === "vocab_cloze" || card.dimension === "vocab_context") && cloze && (
            <div className="text-center space-y-1">
              <p lang="ja" className="jp text-2xl leading-relaxed"><Mark text={cloze.jp} find={cloze.form} /></p>
              {card.dimension === "vocab_context" && cloze.en && <p className="text-ink-soft">{cloze.en}</p>}
              <div className="flex items-center justify-center gap-2">
                {cloze.audio && <NativeAudio audio={cloze.audio} autoPlay={card.dimension === "vocab_cloze"} />}
                <a className="text-[11px] text-ink-faint hover:text-ink" href={`https://tatoeba.org/en/sentences/show/${cloze.id}`} target="_blank" rel="noreferrer">Tatoeba #{cloze.id}</a>
              </div>
            </div>
          )}
          {(card.dimension === "vocab_context" && cloze) && <Big small={w.headword.length > 3}>{w.headword}</Big>}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <p className="jp text-2xl text-reading">{w.word.kana.map((x) => x.text).join("、")}</p>
            <WordVoice text={saidAs(w.word.kana[0]?.text ?? w.headword, w.word.sense[0]?.partOfSpeech)} audio={w.wordAudio} accent={w.pitch.find((p) => p.reading === w.word.kana[0]?.text)?.patterns[0]} />
          </div>
          {card.dimension === "vocab_listening" && w.recordedSentences[0] && (
            <p className="text-center text-sm">
              <span lang="ja" className="jp"><Mark text={w.recordedSentences[0].jp} find={w.recordedSentences[0].form} /></span>{" "}
              <NativeAudio audio={w.recordedSentences[0].audio} className="align-middle" />
            </p>
          )}
          {w.pitch.length > 0 && (
            <div className="flex flex-wrap justify-center gap-4">
              {w.pitch.slice(0, 2).map((p) => <Pitch key={p.reading} reading={p.reading} patterns={p.patterns} />)}
            </div>
          )}
          <ol className="space-y-1.5 text-[15px]">
            {w.word.sense.slice(0, 5).map((s, i) => (
              <li key={i}>
                <Tags className="text-ink-faint text-xs mr-2" sep=", " tags={s.partOfSpeech} />
                {s.gloss.map((gl) => gl.text).join("; ")}
              </li>
            ))}
          </ol>
          {w.kanji.length > 0 && (
            <div className="text-sm text-ink-soft">
              {w.kanji.map((x) => {
                const here = w.kanjiReadings.find((r) => r.kanji === x.literal);
                const f = here && formatKanjiReading(here.reading);
                return (
                  <span key={x.literal} className="mr-4 inline-block">
                    <span className="jp">{x.literal}</span> {x.meanings[0]}
                    {f && <span className="text-ink-faint"> · <span className="jp text-reading">{readingInWord(f.text.replace(/\(.*\)$/, ""), w.word.kana[0]?.text ?? "").text}</span> {f.type}</span>}
                  </span>
                );
              })}
              {w.compositionNotes.length > 0 && <p className="text-xs mt-1 text-m-learning">{w.compositionNotes.join(" ")}</p>}
            </div>
          )}
          {w.notes && <p className="text-sm whitespace-pre-wrap rounded-md bg-paper p-2">{w.notes}</p>}
          <p className="text-center"><Link to={`/word/${w.id}`} target="_blank" className="text-xs text-ink-faint hover:text-ink">Open word page ↗</Link></p>
        </>
      )}
      {g && (
        <>
          <div className="text-center space-y-1">
            <p lang="ja" className="jp text-3xl"><Furigana text={g.pattern} readings={g.readings} /></p>
            {g.variants.length > 0 && <p className="jp text-sm text-ink-faint">also {g.variants.join("、")}</p>}
            <p className="text-xl font-semibold"><Furigana text={g.meaning} readings={g.readings} /></p>
          </div>
          {g.example?.en && <p className="text-center text-ink-soft">{g.example.en}</p>}
          <ul className="jp text-[15px] leading-loose text-center">{g.formation.map((f) => <li key={f}><Furigana text={f} readings={g.readings} /></li>)}</ul>
          <p className={cx("text-[15px]", Object.keys(g.readings).length ? "leading-loose" : "leading-relaxed")}><Furigana text={g.explanation} readings={g.readings} /></p>
          <p className="text-[11px] text-ink-faint text-center">
            {g.sourceKind === "ai" && <span className="text-m-learning">Explanation AI-drafted · {g.check?.status === "reviewed" ? "checked by you" : g.check?.status === "flagged" ? `flagged by you: ${g.check.note || "no note"}` : "not checked yet"}. </span>}
            {g.example && <a className="hover:text-ink" href={`https://tatoeba.org/en/sentences/show/${g.example.id}`} target="_blank" rel="noreferrer">Example: Tatoeba #{g.example.id}</a>}
          </p>
          {g.notes && <p className="text-sm whitespace-pre-wrap rounded-md bg-paper p-2">{g.notes}</p>}
          <p className="text-center"><Link to={`/grammar/${g.id}`} target="_blank" className="text-xs text-ink-faint hover:text-ink">Open grammar page ↗</Link></p>
        </>
      )}
    </div>
  );
}

// Every reading of the kanji with words that use it; the group this card asks about is highlighted.
function KanjiReadings({ card }: { card: ReviewCard }) {
  const k = card.kanji!;
  const want = card.dimension === "kanji_onyomi" ? "on" : card.dimension === "kanji_kunyomi" ? "kun" : null;
  const readings = k.readings.filter((r) => r.type !== "special" && r.words.length > 0);
  const groups = (["on", "kun"] as const).map((t) => ({ t, list: readings.filter((r) => r.type === t) })).filter((x) => x.list.length);
  if (!groups.length) {
    return <p className="jp text-center text-reading">{[...k.on, ...k.kun].join("、") || "—"}</p>;
  }
  const rarer = [...k.on, ...k.kun].filter((r) => !readings.some((x) => x.reading === r.replace(/-/g, "")));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {groups.map(({ t, list }) => (
        <div key={t} className={cx("rounded-md p-2.5", want === t ? "bg-reading-soft" : "bg-paper")}>
          <div className="text-[11px] uppercase text-ink-faint mb-1">{t === "on" ? "On'yomi" : "Kun'yomi"}</div>
          <ul className="space-y-1.5">
            {list.slice(0, 5).map((r) => (
              <li key={r.reading} className="text-sm">
                <span className="jp text-reading text-base mr-2">{r.reading}</span>
                {r.words.slice(0, 3).map((x) => (
                  <span key={x.id} className="mr-2 whitespace-nowrap"><span className="jp">{x.text}</span> <span className="text-ink-faint text-xs">{x.gloss.split(/[,;]/)[0]}</span></span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {rarer.length > 0 && (
        <p className="sm:col-span-2 text-[11px] text-ink-faint text-center">Rarer readings: <span className="jp">{rarer.join("、")}</span></p>
      )}
    </div>
  );
}

// ----- Cards you wrote yourself -----

// Text as written: line breaks kept, bigger when short (a word) than when long (a sentence).
function NoteText({ text, className }: { text: string; className?: string }) {
  return <p lang="ja" className={cx("jp text-center whitespace-pre-wrap break-words", text.length <= 12 ? "text-4xl" : text.length <= 60 ? "text-2xl" : "text-lg text-left", className)}>{text}</p>;
}

function ClozeText({ note, reveal }: { note: Extract<NoteCard, { type: "cloze" }>; reveal: boolean }) {
  const long = note.text.length > 60;
  return (
    <p lang="ja" className={cx("jp whitespace-pre-wrap break-words", long ? "text-lg" : "text-2xl text-center")}>
      {note.parts.map((p, i) => "text" in p ? <span key={i}>{p.text}</span>
        : !p.asked ? <span key={i}>{p.answer}</span>
        : reveal ? <span key={i} className="text-accent font-semibold">{p.answer}</span>
        : <span key={i} className="text-reading font-semibold">[{p.hint ?? "…"}]</span>)}
    </p>
  );
}

function NotePrompt({ note, dimension }: { note: NoteCard; dimension: string }) {
  if (note.type === "cloze") return <ClozeText note={note} reveal={false} />;
  return <NoteText text={dimension === "note_back" ? note.back : note.front} />;
}

function NoteAnswer({ note, dimension }: { note: NoteCard; dimension: string }) {
  if (note.type === "cloze") {
    return (
      <div className="space-y-3">
        <ClozeText note={note} reveal />
        {note.extra && <p className="text-sm whitespace-pre-wrap text-ink-soft text-center">{note.extra}</p>}
      </div>
    );
  }
  return <NoteText text={dimension === "note_back" ? note.front : note.back} className="!text-2xl" />;
}
