// Conversation: questions people really ask you. Write your own answer once and it becomes a review
// card: the question is asked (aloud), you answer it, then compare with what you wrote.
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import { Button, ErrorNote, Loading, MasteryDot, Page, Section, cx } from "../components/ui.tsx";
import { credit, playNative } from "../components/NativeAudio.tsx";
import { PlayButton } from "../components/Pitch.tsx";
import { micAvailable, useRecorder } from "../lib/recorder.ts";
import { useHear } from "../lib/hear.ts";
import { HearingNote, HeardResult, MicButton } from "../components/Voice.tsx";
import { ConvoCheckNote } from "../components/ConvoCheck.tsx";
import { BLANK, CONVO_TOPICS } from "../../shared/convo.ts";
import type { ConvoView } from "../../server/convo.ts";

type Show = "all" | "open" | "answered";

export function Convo() {
  const { data, error, reload } = useApi<ConvoView[]>("/convo");
  const [params, setParams] = useSearchParams();
  const open = params.get("q");
  const [show, setShow] = useState<Show>("all");
  const [level, setLevel] = useState<number | null>(null);

  const setOpen = (ref: string | null) => setParams(ref ? { q: ref } : {}, { replace: true });
  // Opened from a review card or a link: scroll that question into view.
  useEffect(() => {
    if (open && data) document.getElementById(`q-${open}`)?.scrollIntoView({ block: "center" });
  }, [open, !!data]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    if (!data) return [];
    const keep = data.filter((q) => (show === "all" || (show === "answered") === !!q.answer) && (level === null || q.level === level || q.ref === open));
    return ["My questions" as const, ...CONVO_TOPICS].map((t) => ({ topic: t, list: keep.filter((q) => q.topic === t) })).filter((g) => g.list.length);
  }, [data, show, level, open]);
  const answered = data?.filter((q) => q.answer).length ?? 0;

  return (
    <Page title={<>Conversation <span className="jp text-ink-faint font-normal text-base">会話</span></>}>
      <p className="text-sm text-ink-soft max-w-2xl">
        Questions people really ask. Write your own answer once and it joins your reviews: the question is asked out loud, you
        answer as if in a real conversation, then compare with what you wrote. Answers about your own life stick far better than textbook sentences.
      </p>
      <p className="mt-2 text-xs text-ink-faint max-w-2xl">
        Questions marked <b className="font-medium">Tatoeba</b> were written by people and have a native recording (CC BY 2.0 FR). The others,
        and every answer pattern, were written by Claude (AI) and haven't been checked by a native speaker. Levels are a rough guide.
        Nothing checks your answers: ask a teacher or a native speaker if you want them corrected.
      </p>
      <ErrorNote error={error} />

      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
        {(["all", "open", "answered"] as Show[]).map((s) => (
          <button key={s} onClick={() => setShow(s)} className={cx("h-7 px-2.5 rounded-md border", show === s ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:text-ink")}>
            {s === "all" ? "All" : s === "open" ? "Not answered" : `Answered (${answered})`}
          </button>
        ))}
        <span className="mx-1 text-ink-faint">·</span>
        {[null, 5, 4, 3, 2].map((l) => (
          <button key={l ?? "any"} onClick={() => setLevel(l)} className={cx("h-7 px-2.5 rounded-md border", level === l ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:text-ink")}>
            {l === null ? "Any level" : `≈N${l}`}
          </button>
        ))}
        {answered > 0 && <Link to="/review?kind=convo" className="ml-auto text-accent hover:underline">Review conversation cards →</Link>}
      </div>

      {!data ? (!error && <Loading />) : (
        <div className="mt-4 space-y-4">
          {groups.map((g) => (
            <Section key={g.topic} title={g.topic}>
              <ul className="divide-y divide-line -my-2">
                {g.list.map((q) => (
                  <Question key={q.ref} q={q} open={open === q.ref} onToggle={() => setOpen(open === q.ref ? null : q.ref)} onChange={reload} />
                ))}
              </ul>
            </Section>
          ))}
          {!groups.length && <p className="text-sm text-ink-soft">Nothing here with these filters.</p>}
          <AddQuestion onAdded={(ref) => { void reload(); setOpen(ref); }} />
        </div>
      )}
    </Page>
  );
}

function Question({ q, open, onToggle, onChange }: { q: ConvoView; open: boolean; onToggle: () => void; onChange: () => void }) {
  return (
    <li id={`q-${q.ref}`} className="py-2">
      <button onClick={onToggle} className="w-full flex items-start gap-3 text-left group">
        <span className="mt-2"><MasteryDot m={q.answer ? q.mastery ?? "new" : undefined} title={q.answer ? "In your reviews" : "Not answered yet"} /></span>
        <span className="flex-1 min-w-0">
          <span lang="ja" className="jp block text-lg group-hover:text-accent">{q.jp}</span>
          <span className="block text-xs text-ink-soft">{q.en}</span>
          {q.answer && !open && <span lang="ja" className="jp block mt-0.5 text-sm text-ink-soft truncate">→ {q.answer}</span>}
        </span>
        <span className="shrink-0 mt-1 flex gap-1 text-[10px] text-ink-faint">
          {q.level && <span className="px-1.5 rounded border border-line">≈N{q.level}</span>}
          <span className="px-1.5 rounded border border-line">{q.source === "tatoeba" ? "Tatoeba" : q.source === "ai" ? "AI" : "Mine"}</span>
        </span>
      </button>
      {open && <Answer q={q} onChange={onChange} />}
    </li>
  );
}

function Answer({ q, onChange }: { q: ConvoView; onChange: () => void }) {
  const [text, setText] = useState(q.answer ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const mic = useRecorder();
  const hear = useHear();
  // The mic either writes the answer for you (dictate) or checks you saying your saved answer.
  const [mode, setMode] = useState<"dictate" | "practise">("dictate");
  const dirty = text.trim() !== (q.answer ?? "");
  useEffect(() => {
    if (hear.heard && mode === "dictate") { setText(hear.heard.texts[0]); setSaved(false); }
  }, [hear.heard]); // eslint-disable-line react-hooks/exhaustive-deps
  const voice = hear.status === "ready";

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await f(); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const save = () => run(async () => { await api("/convo/answer", { method: "PUT", body: { ref: q.ref, answer: text } }); setSaved(true); });
  const forget = () => {
    if (!confirm("Take this question out of your reviews? Its review history goes with it.")) return;
    void run(async () => { await api(`/convo/answer/${encodeURIComponent(q.ref)}`, { method: "DELETE" }); setText(""); setSaved(false); });
  };
  const remove = () => {
    if (!confirm("Delete this question of yours (and its card, if you answered it)?")) return;
    void run(() => api(`/convo/questions/${encodeURIComponent(q.ref)}`, { method: "DELETE" }));
  };

  return (
    <div className="mt-3 ml-6 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {q.audio
          ? <Button className="h-7 text-xs" onClick={() => void playNative(q.audio!)}>▶ Hear the question</Button>
          : <PlayButton text={q.jp} />}
        {q.audio && <span className="text-[11px] text-ink-faint">{credit(q.audio)}</span>}
        {q.tatoeba && <a href={`https://tatoeba.org/en/sentences/show/${q.tatoeba}`} target="_blank" rel="noreferrer" className="text-[11px] text-ink-faint underline">Tatoeba #{q.tatoeba}</a>}
      </div>

      <ConvoCheckNote q={q} onChange={(used) => { if (used) setText(used); onChange(); }} />
      {q.frames.length > 0 && (
        <div>
          <p className="text-xs text-ink-soft mb-1">Start from a pattern ({BLANK} = yours to fill in; written by AI):</p>
          <div className="flex flex-wrap gap-1.5">
            {q.frames.map((f) => (
              <button key={f} lang="ja" onClick={() => setText(f)}
                className="jp h-8 px-2.5 rounded-md border border-line bg-paper text-sm hover:border-ink-faint">{f}</button>
            ))}
          </div>
        </div>
      )}

      <div>
        <textarea lang="ja" rows={2} value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} aria-label="Your answer"
          placeholder="Your answer, in Japanese"
          className="jp w-full rounded-md border border-line bg-panel px-3 py-2 text-lg outline-none focus:border-ink-faint" />
        {text.includes(BLANK) && <p className="text-xs text-accent">Replace {BLANK} with your own words.</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || !text.trim() || !dirty || text.includes(BLANK)} onClick={() => void save()}>
          {q.answer ? "Save changes" : "Save & add to reviews"}
        </Button>
        {voice ? (
          <>
            {(hear.state === "idle" || mode === "dictate") && <span onClickCapture={() => setMode("dictate")}><MicButton hear={hear} label="Dictate" /></span>}
            {q.answer && !dirty && (hear.state === "idle" || mode === "practise") && <span onClickCapture={() => setMode("practise")}><MicButton hear={hear} label="Practise saying it" /></span>}
          </>
        ) : (
          <>
            <MicButton hear={hear} />
            {micAvailable() && (mic.recording
              ? <Button onClick={mic.stop}>■ Stop</Button>
              : <Button variant="ghost" onClick={() => void mic.start()}>● Practise saying it</Button>)}
            {mic.url && !mic.recording && <Button variant="ghost" onClick={mic.play}>▶ Mine</Button>}
          </>
        )}
        {q.answer && <Button variant="ghost" className="ml-auto" disabled={busy} onClick={forget}>Remove from reviews</Button>}
        {q.source === "mine" && <Button variant="ghost" className={q.answer ? "" : "ml-auto"} disabled={busy} onClick={remove}>Delete question</Button>}
      </div>
      <HearingNote hear={hear} />
      {hear.heard && hear.hearer && mode === "practise" && <HeardResult heard={hear.heard} expected={q.answer} label={hear.hearer.label} logKey={`convo:${q.ref}`} />}
      {hear.heard && hear.hearer && mode === "dictate" && <p className="text-[11px] text-ink-faint">{hear.hearer.label}. Check it before saving: recognisers sometimes pick the wrong kanji.</p>}
      {mic.recording && <p className="text-sm text-accent" aria-live="polite">Recording… say your answer, then press Stop.</p>}
      {mic.error && <p className="text-sm text-accent">{mic.error}</p>}
      {saved && !dirty && <p className="text-xs text-m-mature">Saved. It comes up in Review like any new card.</p>}
      <ErrorNote error={err} />
    </div>
  );
}

function AddQuestion({ onAdded }: { onAdded: (ref: string) => void }) {
  const [jp, setJp] = useState("");
  const [en, setEn] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    try {
      const v = await api<ConvoView>("/convo/questions", { body: { jp, en } });
      setJp(""); setEn(""); setErr(null); onAdded(v.ref);
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Section title="Add your own question">
      <p className="text-xs text-ink-soft mb-2">Something you got asked, or expect to be. Then answer it like the others.</p>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input lang="ja" value={jp} onChange={(e) => setJp(e.target.value)} placeholder="Question in Japanese, e.g. どんなウイスキーが好きですか？" aria-label="Question in Japanese"
          maxLength={200} className="jp h-9 flex-[2] min-w-[14rem] rounded-md border border-line bg-panel px-2 outline-none focus:border-ink-faint" />
        <input value={en} onChange={(e) => setEn(e.target.value)} placeholder="English (optional)" aria-label="English"
          maxLength={200} className="h-9 flex-1 min-w-[10rem] rounded-md border border-line bg-panel px-2 text-sm outline-none focus:border-ink-faint" />
        <Button type="submit" disabled={!jp.trim()}>Add</Button>
      </form>
      <ErrorNote error={err} />
    </Section>
  );
}
