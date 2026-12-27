// Kansai-ben cards: understand a phrase, or say it. You rate yourself; the answers go to this
// track's own schedule (server/kansai/track.ts), never to the normal reviews.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api.ts";
import { useHear } from "../../lib/hear.ts";
import { speak, stopSpeech } from "../../lib/speech.ts";
import type { KansaiPrompt, session } from "../../../server/kansai/track.ts";
import type { SpokenCheck } from "../../../server/speech.ts";
import { Button, ErrorNote, Loading, Section, cx } from "../../components/ui.tsx";
import { HearingNote, MicButton } from "../../components/Voice.tsx";
import { Key } from "../../components/Continue.tsx";
import { HeardLine } from "./HeardLine.tsx";
import { HearTag, KansaiFrame, KansaiVoiceNote, Play } from "./shared.tsx";

type Session = ReturnType<typeof session>;
type Rating = 1 | 2 | 3 | 4;
const RATINGS: [Rating, string][] = [[1, "Again"], [2, "Hard"], [3, "Good"], [4, "Easy"]];
const LISTEN = "jhq.kansai.listenFirst";

export function KansaiCards() {
  const [params, setParams] = useSearchParams();
  const unit = params.get("unit");
  const [queue, setQueue] = useState<KansaiPrompt[] | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [done, setDone] = useState(0);
  const [last, setLast] = useState<KansaiPrompt | null>(null); // for Undo
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (more = false) => {
    setError(null);
    try {
      const s = await api<Session>(`/kansai/session?${new URLSearchParams({ ...(unit ? { unit } : {}), ...(more ? { more: "1" } : {}) })}`);
      setQueue(s.queue); setWaiting(s.waiting);
    } catch (e) { setError((e as Error).message); }
  }, [unit]);
  useEffect(() => { setQueue(null); setLast(null); void load(); }, [load]);
  useEffect(() => stopSpeech, []);

  const p = queue?.[0];
  const send = async (body: { rating?: Rating; action?: "known"; ms?: number }) => {
    if (!p || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ dueAt: number | null }>("/kansai/answer", { body: { key: p.key, ...body } });
      // Still being learned: it comes round again at the end of this session.
      const again = r.dueAt !== null && r.dueAt < Date.now() + 20 * 60_000;
      setQueue((q) => [...q!.slice(1), ...(again ? [{ ...p, isNew: false }] : [])]);
      setLast(p); setDone((n) => n + 1);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const undo = async () => {
    if (!last || busy) return;
    setBusy(true);
    try {
      await api("/kansai/answer", { body: { key: last.key, action: "undo" } });
      setQueue((q) => [last, ...(q ?? []).filter((x) => x.key !== last.key)]);
      setLast(null); setDone((n) => Math.max(0, n - 1));
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  const right = <span className="inline-flex items-center gap-3">{last && <button type="button" className="underline" disabled={busy} onClick={() => void undo()}>Undo</button>}{queue && queue.length > 0 && <span>{queue.length} left</span>}</span>;
  return (
    <KansaiFrame title="Kansai cards" right={right}>
      <ErrorNote error={error} />
      {unit && queue && <p className="mb-3 text-sm text-ink-soft">Only this lesson. <button type="button" className="underline" onClick={() => setParams({}, { replace: true })}>Study everything</button></p>}
      {!queue ? !error && <Loading /> : p
        ? <Prompt key={`${p.key}:${done}`} p={p} busy={busy} onRate={(rating, ms) => void send({ rating, ms })} onKnown={() => void send({ action: "known" })} />
        : (
          <Section title={done ? "Session done" : "Nothing due"}>
            <p className="text-sm">{done ? `${done} answer${done === 1 ? "" : "s"}. ` : ""}{waiting > 0 ? "Come back tomorrow, or take a few more new phrases now." : "You're up to date here."}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {waiting > 0 && <Button variant="primary" onClick={() => void load(true)}>More new phrases</Button>}
              <Link to="/kansai/convert" className="inline-flex items-center h-8 px-3 rounded-md border border-line text-sm hover:bg-paper">Convert it</Link>
              <Link to="/kansai/talk" className="inline-flex items-center h-8 px-3 rounded-md border border-line text-sm hover:bg-paper">Practise a conversation</Link>
            </div>
          </Section>
        )}
    </KansaiFrame>
  );
}

function Prompt({ p, busy, onRate, onKnown }: { p: KansaiPrompt; busy: boolean; onRate: (r: Rating, ms: number) => void; onKnown: () => void }) {
  const c = p.card, say = p.skill === "s";
  const [shown, setShown] = useState(false);
  const [listen, setListen] = useState(() => localStorage.getItem(LISTEN) === "1");
  const [check, setCheck] = useState<SpokenCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const hear = useHear();
  const t0 = useRef(Date.now());
  const hidden = !say && listen && !shown; // listening first: the text stays hidden until you check
  const reveal = () => { setShown(true); if (say) speak(c.k); };
  const rate = (r: Rating) => onRate(r, Date.now() - t0.current);

  useEffect(() => { if (hidden) speak(c.k); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!hear.heard) return;
    api<SpokenCheck>("/kansai/hear", { body: { card: c.id, heard: hear.heard.texts } }).then((r) => { setCheck(r); setShown(true); }).catch((e) => setErr((e as Error).message));
  }, [hear.heard, c.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target instanceof HTMLElement && e.target.closest("input, textarea, select"))) return;
      if (e.key === "r" || e.key === "R") { if (shown || !say) speak(c.k); return; }
      if (!shown && (e.key === " " || e.key === "Enter")) { e.preventDefault(); reveal(); }
      else if (shown && !busy && "1234".includes(e.key)) rate(Number(e.key) as Rating);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="space-y-3">
      <Section title={say ? "Say it in Kansai-ben" : "What does it mean?"}
        right={<span className="text-xs text-ink-faint">{p.isNew ? "New · " : ""}<Link className="hover:underline" to={`/kansai/unit/${p.unit.id}`}>{p.unit.title}</Link></span>}>
        <div className="py-3 text-center">
          {say ? (
            <>
              <p className="text-xl">{c.e}</p>
              <p lang="ja" className="jp mt-1.5 text-ink-soft">{c.s}</p>
            </>
          ) : (
            <div className="flex items-center justify-center gap-3">
              <Play text={c.k} big />
              {hidden ? <span className="text-ink-faint">Listen, then check</span> : <p lang="ja" className="jp text-2xl leading-snug text-left">{c.k}</p>}
            </div>
          )}
        </div>
        {say && !shown && (
          <div className="text-center space-y-2">
            {hear.status !== "unavailable" && <MicButton hear={hear} label="Say it" />}
            <HearingNote hear={hear} />
          </div>
        )}
        {shown && (
          <div className="border-t border-line pt-4 space-y-2">
            {say && <div className="flex items-center gap-3"><Play text={c.k} /><p lang="ja" className="jp text-2xl leading-snug">{c.k}</p></div>}
            <p lang="ja" className="jp text-reading">{c.r}</p>
            {!say && <><p className="text-lg">{c.e}</p><p lang="ja" className="jp text-ink-soft">{c.s} <span className="text-xs text-ink-faint">standard</span></p></>}
            {c.n && <p className="text-sm text-ink-soft">{c.n}</p>}
            {c.use === "hear" && <HearTag />}
            {check && <HeardLine check={check} audioUrl={hear.heard?.audioUrl} />}
          </div>
        )}
        {err && <p className="mt-2 text-sm text-accent">{err}</p>}
      </Section>

      {shown ? (
        <div className="grid grid-cols-4 gap-2">
          {RATINGS.map(([r, label]) => (
            <button key={r} type="button" disabled={busy} onClick={() => rate(r)}
              className={cx("h-12 rounded-md border text-sm font-medium disabled:opacity-40", r === 3 ? "border-accent bg-accent text-white" : "border-line bg-panel hover:bg-paper")}>
              {label} <Key className={cx("ml-1", r === 3 && "!text-white/70 !border-white/30")}>{r}</Key>
            </button>
          ))}
        </div>
      ) : (
        <button type="button" onClick={reveal} className="w-full h-12 rounded-md bg-ink text-paper font-medium">Show answer <Key className="!text-paper/70 !border-paper/30 ml-2">Space</Key></button>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-soft">
        {p.isNew ? <button type="button" className="underline" disabled={busy} onClick={onKnown}>I already know this one</button> : <span />}
        {!say && (
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={listen} onChange={(e) => { setListen(e.target.checked); localStorage.setItem(LISTEN, e.target.checked ? "1" : "0"); }} /> Listen before reading
          </label>
        )}
      </div>
      <KansaiVoiceNote />
    </div>
  );
}
