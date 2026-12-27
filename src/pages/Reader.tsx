// Reader: built-in graded texts (N5 to N2), your own library with progress and reading history, and
// the sentences you mined (from here, the inbox and Yomitan). Every text is read word by word with lookups.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import { interval } from "../lib/format.ts";
import type { listMined, listTexts, TextRow, Sentence, TextStats } from "../../server/reader.ts";
import { Button, ErrorNote, Loading, MasteryBars, Page, Section, cx } from "../components/ui.tsx";
import type { gradedText, listGraded } from "../../server/graded.ts";
import { LookupText, Ruby, useReaderSettings, type FuriganaMode, type LookupSource } from "../components/LookupText.tsx";
import { PlayButton } from "../components/Pitch.tsx";

type TextListItem = ReturnType<typeof listTexts>[number];
type TextView = TextRow & { sentences: Sentence[]; stats: TextStats };
type Mined = ReturnType<typeof listMined>[number];

export function Reader() {
  return (
    <Routes>
      <Route index element={<Library tab="graded" />} />
      <Route path="graded/:id" element={<GradedView />} />
      <Route path="texts" element={<Library tab="mine" />} />
      <Route path="mined" element={<Library tab="mined" />} />
      <Route path=":id" element={<ReadingView />} />
    </Routes>
  );
}

const ago = (t: number | null) => (t ? `${interval(Date.now() - t)} ago` : "never");

function Tabs() {
  const tab = (to: string, label: string) => (
    <NavLink to={to} end className={({ isActive }) => cx("px-3 h-8 inline-flex items-center rounded-md text-sm", isActive ? "bg-panel border border-line font-medium" : "text-ink-soft hover:bg-panel")}>{label}</NavLink>
  );
  return <div className="flex flex-wrap gap-1">{tab("/reader", "Graded texts")}{tab("/reader/texts", "My texts")}{tab("/reader/mined", "Mined sentences")}</div>;
}

function Library({ tab }: { tab: "graded" | "mine" | "mined" }) {
  const [adding, setAdding] = useState(false);
  const nav = useNavigate();
  return (
    <Page title="Reader" actions={<><Tabs />{tab === "mine" && !adding && <>
      <Button onClick={() => nav("/scan")}>Scan text</Button>
      <Button variant="primary" onClick={() => setAdding(true)}>Add text</Button>
    </>}</>}>
      {tab === "mined" ? <MinedList /> : tab === "graded" ? <GradedList /> : (
        <div className="space-y-4">
          {adding && <TextForm onCancel={() => setAdding(false)} />}
          <TextList />
        </div>
      )}
    </Page>
  );
}

// ----- Graded texts -----

function Title({ ruby }: { ruby: { text: string; rt?: string }[] }) {
  const never = useReaderSettings()?.furigana === "never";
  return <>{ruby.map((p, i) => (p.rt && !never ? <Ruby key={i} text={p.text} rt={p.rt} small /> : <span key={i}>{p.text}</span>))}</>;
}

const LEVEL_KEY = "jhq.reader.level";
function GradedList() {
  const [params, setParams] = useSearchParams();
  const level = [5, 4, 3, 2].includes(Number(params.get("level"))) ? Number(params.get("level")) : Number(read(LEVEL_KEY, "5"));
  const { data, error } = useApi<ReturnType<typeof listGraded>>(`/reader/graded?level=${level}`);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  const here = data.levels.find((l) => l.level === data.level)!;
  const next = data.texts.find((t) => !t.readAt);
  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap items-center gap-2 mb-3" role="group" aria-label="Level">
        {data.levels.map((l) => (
          <button key={l.level} type="button" aria-pressed={l.level === data.level} onClick={() => { write(LEVEL_KEY, String(l.level)); setParams({ level: String(l.level) }, { replace: true }); }}
            className={cx("px-3 h-8 rounded-full text-sm border", l.level === data.level ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-panel")}>N{l.level}</button>
        ))}
        <span className="ml-auto text-sm text-ink-soft tabular-nums">{here.read} of {here.total} read</span>
      </div>
      <ol className="rounded-lg border border-line bg-panel divide-y divide-line">
        {data.texts.map((t) => (
          <li key={t.id}>
            <Link to={`/reader/graded/${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-paper group">
              <span className="w-5 shrink-0 text-right text-sm text-ink-faint tabular-nums">{t.n}</span>
              <span className="min-w-0 flex-1">
                <span lang="ja" className="jp block text-[17px] leading-relaxed group-hover:text-accent"><Title ruby={t.titleRuby} /></span>
                <span className="block text-sm text-ink-soft">{t.en}{t.id === next?.id && <span className="ml-2 text-xs text-accent">next up</span>}</span>
                <span className="block text-xs text-ink-faint">{t.kind} · {t.length} characters</span>
              </span>
              {t.readAt && <span className="shrink-0 text-xs text-m-mature">Read ✓</span>}
            </Link>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-ink-faint">From easiest to hardest. Written and edited with AI for Japanese HQ, not by a native speaker. Each reading was written with its text and checked.</p>
    </div>
  );
}

function GradedView() {
  const { id = "" } = useParams();
  const { data: t, error, setData } = useApi<Awaited<ReturnType<typeof gradedText>>>(`/reader/graded/${id}`);
  const source = useMemo(() => (t ? { title: `${t.title} — Japanese HQ graded text (AI-written)` } : undefined), [t]);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.closest("main")?.scrollTo({ top: 0 }); }, [id]);
  if (error) return <ErrorNote error={error} />;
  if (!t || t.id !== id) return <Loading />;
  const mark = async (done: boolean) => {
    const r = await api<{ readAt: number | null }>(`/reader/graded/${t.id}/read`, { method: "PUT", body: { read: done } });
    setData({ ...t, readAt: r.readAt });
  };
  return (
    <div ref={top} className="mx-auto w-full max-w-4xl px-4 md:px-6 py-4 md:py-6">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Link to={`/reader?level=${t.level}`} className="text-sm text-ink-soft hover:text-ink">← Graded texts</Link>
        <span className="ml-auto text-xs text-ink-faint tabular-nums">N{t.level} · {t.n} of {t.total}{t.readAt ? " · Read ✓" : ""}</span>
      </div>
      <h1 lang="ja" className="text-2xl font-semibold jp leading-relaxed"><Title ruby={t.titleRuby} /></h1>
      <p className="text-ink-soft">{t.en}</p>
      <p className="text-xs text-ink-faint mt-0.5">{t.about} {t.kind} · {t.length} characters · Written with AI</p>
      <ReadingPane key={t.id} sentences={t.sentences} stats={t.stats} source={source} tr={t.tr} />
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4 pb-8">
        {t.readAt
          ? <><span className="text-sm text-m-mature">Read ✓</span><Button variant="ghost" onClick={() => void mark(false)}>Mark unread</Button></>
          : <Button variant="primary" onClick={() => void mark(true)}>Mark as read</Button>}
        {t.next && <Link to={`/reader/graded/${t.next.id}`} className="ml-auto text-sm text-ink-soft hover:text-ink text-right">Next: <span lang="ja" className="jp"><Title ruby={t.next.titleRuby} /></span> →</Link>}
      </div>
    </div>
  );
}

// ----- Your own texts -----

function TextList() {
  const { data, error, reload } = useApi<TextListItem[]>("/reader/texts");
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  if (!data.length) {
    return <p className="text-sm text-ink-soft">No texts of your own yet. Paste something you want to read — a news article, a story, song notes, a chat — and every word becomes clickable. For something ready to read, see <Link to="/reader" className="underline">Graded texts</Link>.</p>;
  }
  const remove = async (t: TextListItem) => {
    if (!confirm(`Delete "${t.title}" from your library? Words you studied from it stay in your reviews.`)) return;
    await api(`/reader/texts/${t.id}`, { method: "DELETE" });
    void reload();
  };
  return (
    <ul className="rounded-lg border border-line bg-panel divide-y divide-line">
      {data.map((t) => {
        const pct = t.finished_at ? 100 : t.length ? Math.round((t.position / t.length) * 100) : 0;
        return (
          <li key={t.id} className="flex items-center gap-3 px-4 py-3">
            <Link to={`/reader/${t.id}`} className="min-w-0 flex-1 group">
              <div className="font-medium truncate group-hover:text-accent">{t.title}</div>
              <div className="text-xs text-ink-faint truncate">
                {t.source ?? "No source"} · {t.length.toLocaleString()} characters · last read {ago(t.last_read_at)}
              </div>
            </Link>
            <div className="w-24 shrink-0 text-right">
              <div className="text-xs tabular-nums text-ink-soft">{t.finished_at ? "Finished" : `${pct}%`}</div>
              <div className="mt-1 h-1 rounded bg-line overflow-hidden"><div className="h-full bg-m-young" style={{ width: `${pct}%` }} /></div>
            </div>
            <button onClick={() => remove(t)} className="text-xs text-ink-faint hover:text-accent" aria-label={`Delete ${t.title}`}>Delete</button>
          </li>
        );
      })}
    </ul>
  );
}

function TextForm({ initial, onCancel, onSaved }: {
  initial?: { id: number; title: string; body: string; source: string | null; source_url: string | null };
  onCancel: () => void; onSaved?: () => void;
}) {
  const nav = useNavigate();
  const [f, setF] = useState({ title: initial?.title ?? "", body: initial?.body ?? "", source: initial?.source ?? "", source_url: initial?.source_url ?? "" });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { ...f, source: f.source.trim() || null, source_url: f.source_url.trim() || null };
    try {
      if (initial) {
        await api(`/reader/texts/${initial.id}`, { method: "PATCH", body });
        onSaved?.();
      } else {
        const { id } = await api<{ id: number }>("/reader/texts", { body });
        nav(`/reader/${id}`);
      }
    } catch (err) { setError((err as Error).message); }
  };
  const input = "w-full h-9 rounded-md border border-line bg-panel px-3 text-sm outline-none focus:border-ink-faint";
  return (
    <form onSubmit={submit} className="rounded-lg border border-line bg-panel p-4 space-y-3">
      <label className="block text-sm">Title<input required value={f.title} onChange={set("title")} className={cx(input, "mt-1")} /></label>
      <label className="block text-sm">Text
        <textarea required lang="ja" value={f.body} onChange={set("body")} rows={10} maxLength={100_000} placeholder="Paste Japanese text here"
          className="jp mt-1 w-full rounded-md border border-line bg-panel px-3 py-2 text-[15px] leading-relaxed outline-none focus:border-ink-faint" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Source <span className="text-ink-faint">(optional)</span><input value={f.source} onChange={set("source")} placeholder="e.g. NHK Easy, a novel" className={cx(input, "mt-1")} /></label>
        <label className="block text-sm">URL <span className="text-ink-faint">(optional)</span><input type="url" value={f.source_url} onChange={set("source_url")} className={cx(input, "mt-1")} /></label>
      </div>
      <p className="text-xs text-ink-faint">Only paste material you have the right to use; texts stay on your machine.</p>
      {error && <p className="text-sm text-accent">{error}</p>}
      <div className="flex gap-2">
        <Button variant="primary" type="submit">{initial ? "Save" : "Add and read"}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

// ----- Reading view -----

const SIZE_KEY = "jhq.reader.size";
const HIDE_EN_KEY = "jhq.reader.hideEnglish";
const read = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

function ReadingView() {
  const { id = "" } = useParams();
  const { data: t, error, reload } = useApi<TextView>(`/reader/texts/${id}`);
  const [editing, setEditing] = useState(false);
  const [progress, setProgress] = useState<{ position: number; finished: boolean } | null>(null);
  const textRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (t) setProgress({ position: t.position, finished: !!t.finished_at }); }, [t]);

  // Restore the reading position once, then save it (debounced) as you scroll.
  const restored = useRef<string | null>(null);
  useEffect(() => {
    if (!t || String(t.id) !== id || restored.current === id || !textRef.current) return;
    restored.current = id;
    const main = textRef.current.closest("main");
    // The words render once settings arrive, so wait briefly for them.
    const restore = (tries: number) => {
      const spans = [...(textRef.current?.querySelectorAll<HTMLElement>("[data-start]") ?? [])];
      if (!spans.length) { if (tries < 40) setTimeout(() => restore(tries + 1), 50); return; }
      const target = spans.filter((s) => Number(s.dataset.start) <= t.position).pop();
      target?.scrollIntoView({ block: "start" });
      main?.scrollBy({ top: -80 });
    };
    if (t.position > 0 && !t.finished_at) restore(0);
    // Save only after the reader actually scrolls, so opening a text doesn't count as reading it.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!textRef.current || !main) return;
        const top = main.getBoundingClientRect().top + 60;
        const atEnd = main.scrollTop + main.clientHeight >= main.scrollHeight - 40;
        const first = [...textRef.current.querySelectorAll<HTMLElement>("[data-start]")].find((s) => s.getBoundingClientRect().bottom > top);
        const position = atEnd ? t.body.length : Number(first?.dataset.start ?? 0);
        setProgress((p) => ({ position, finished: p?.finished ?? false }));
        void api(`/reader/texts/${t.id}/progress`, { method: "PATCH", body: { position } }).catch(() => {});
      }, 1200);
    };
    main?.addEventListener("scroll", onScroll, { passive: true });
    return () => { clearTimeout(timer); main?.removeEventListener("scroll", onScroll); };
  }, [t, id]);

  const source = useMemo(() => (t ? { title: t.source ? `${t.title} — ${t.source}` : t.title, url: t.source_url } : undefined), [t]);
  if (error) return <ErrorNote error={error} />;
  if (!t || String(t.id) !== id) return <Loading />;

  const finish = async (finished: boolean) => {
    const position = finished ? t.body.length : progress?.position ?? 0;
    await api(`/reader/texts/${t.id}/progress`, { method: "PATCH", body: { position, finished } });
    setProgress({ position, finished });
  };
  const pct = progress?.finished ? 100 : Math.round(((progress?.position ?? 0) / Math.max(1, t.body.length)) * 100);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 md:px-6 py-4 md:py-6">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Link to="/reader/texts" className="text-sm text-ink-soft hover:text-ink">← My texts</Link>
        <span className="ml-auto text-xs text-ink-faint tabular-nums">{progress?.finished ? "Finished" : `${pct}% read`}</span>
      </div>
      <h1 className="text-xl font-semibold jp">{t.title}</h1>
      <p className="text-xs text-ink-faint mt-0.5">
        {t.source_url ? <a href={t.source_url} target="_blank" rel="noreferrer" className="underline">{t.source ?? t.source_url}</a> : t.source ?? "No source"}
        {" · "}<button className="underline" onClick={() => setEditing(!editing)}>{editing ? "Close editor" : "Edit"}</button>
      </p>
      {editing && <div className="mt-3"><TextForm initial={t} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); restored.current = null; void reload(); }} /></div>}

      <ReadingPane sentences={t.sentences} stats={t.stats} source={source} textRef={textRef} />
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4 pb-8">
        {progress?.finished
          ? <><span className="text-sm text-m-mature">Finished ✓</span><Button variant="ghost" onClick={() => finish(false)}>Mark unread</Button></>
          : <Button variant="primary" onClick={() => finish(true)}>Mark finished</Button>}
        <Link to="/reader/texts" className="text-sm text-ink-soft hover:text-ink">Back to my texts</Link>
      </div>
    </div>
  );
}

// The text itself with what you know of it, and the controls that stay reachable while reading.
function ReadingPane({ sentences, stats, source, textRef, tr }: { sentences: Sentence[]; stats: TextStats; source?: LookupSource; textRef?: React.Ref<HTMLDivElement>; tr?: string[] | null }) {
  const [size, setSize] = useState(() => Number(read(SIZE_KEY, "20")));
  const [furigana, setFurigana] = useState<FuriganaMode | "">("");
  const [hideEnglish, setHideEnglish] = useState(() => read(HIDE_EN_KEY, "0") === "1");
  const [studied, setStudied] = useState<Set<number>>(new Set());
  useEffect(() => write(SIZE_KEY, String(size)), [size]);
  useEffect(() => write(HIDE_EN_KEY, hideEnglish ? "1" : "0"), [hideEnglish]);
  const studyWord = async (wid: number) => {
    await api("/items", { body: { kind: "vocab", ref: String(wid) } });
    setStudied((s) => new Set(s).add(wid));
  };
  return (
    <>
      <StatsPanel stats={stats} studied={studied} onStudy={studyWord} />

      {/* Controls stay reachable while reading. */}
      <div className="sticky top-0 z-10 -mx-4 md:mx-0 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-y md:border border-line bg-panel/95 backdrop-blur px-4 py-2 md:rounded-lg text-sm">
        <div className="flex items-center gap-1" role="group" aria-label="Font size">
          <Button variant="ghost" className="px-2" onClick={() => setSize((s) => Math.max(14, s - 2))} aria-label="Smaller text">A−</Button>
          <span className="text-xs tabular-nums text-ink-faint w-8 text-center">{size}px</span>
          <Button variant="ghost" className="px-2" onClick={() => setSize((s) => Math.min(40, s + 2))} aria-label="Larger text">A+</Button>
        </div>
        <label className="flex items-center gap-1.5 text-ink-soft">
          Furigana
          <select value={furigana} onChange={(e) => setFurigana(e.target.value as FuriganaMode | "")} className="h-8 rounded-md border border-line bg-panel px-1.5 text-sm">
            <option value="">As in settings</option>
            <option value="always">Always</option>
            <option value="unknown">Unknown words</option>
            <option value="never">Never</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-ink-soft cursor-pointer" title="Hide English in lookups until you ask for it">
          <input type="checkbox" checked={hideEnglish} onChange={(e) => setHideEnglish(e.target.checked)} />
          Hide English
        </label>
        <span className="hidden lg:inline ml-auto text-[11px] text-ink-faint">Click a word · <kbd>←</kbd><kbd>→</kbd> move · <kbd>Enter</kbd> look up · <kbd>Esc</kbd> close</span>
      </div>

      <div ref={textRef} className="mt-6 mb-10" style={{ fontSize: size }}>
        <LookupText
          sentences={sentences}
          source={source}
          furigana={furigana || undefined}
          hideEnglish={hideEnglish}
          onStudied={(wid) => setStudied((s) => new Set(s).add(wid))}
          afterParagraph={tr ? (i) => (tr[i] ? <Translation text={tr[i]} /> : null) : undefined}
          className="max-w-[38em] leading-[2.15] tracking-wide"
        />
      </div>
    </>
  );
}

// The English for one paragraph, hidden until you ask: read first, then check.
function Translation({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div lang="en" className="font-sans text-sm leading-relaxed tracking-normal mb-4">
      <button type="button" aria-expanded={shown} onClick={() => setShown(!shown)} className="h-7 text-xs text-ink-faint hover:text-ink underline decoration-dotted underline-offset-4">{shown ? "Hide translation" : "Show translation"}</button>
      {shown && <p className="text-ink-soft border-l-2 border-line pl-3">{text} <span className="text-[11px] text-ink-faint whitespace-nowrap">AI translation</span></p>}
    </div>
  );
}

function StatsPanel({ stats, studied, onStudy }: { stats: TextStats; studied: Set<number>; onStudy: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  const notStudying = stats.unknown.filter((w) => w.mastery === "none" && !studied.has(w.id)).length;
  return (
    <div className="mt-4 rounded-lg border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <div>
          <div className="text-2xl font-semibold tabular-nums">{stats.knownPct}%</div>
          <div className="text-[11px] text-ink-faint">words known by meaning</div>
        </div>
        <div className="text-sm text-ink-soft">
          {stats.contentWords} different words · {stats.known} known · {stats.studying + studied.size} learning · {notStudying} not studied
        </div>
        {stats.unknown.length > 0 && (
          <Button className="ml-auto" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Hide" : "Show"} unknown words ({stats.unknown.length})</Button>
        )}
      </div>
      {open && (
        <ul className="border-t border-line px-4 py-2 max-h-80 overflow-y-auto">
          {stats.unknown.map((w) => (
            <li key={w.id} className="flex items-baseline gap-3 py-1.5 border-b border-line last:border-0">
              <Link to={`/word/${w.id}`} className="flex items-baseline gap-3 min-w-0 flex-1 hover:text-accent">
                <span lang="ja" className="jp text-[17px] shrink-0">{w.text}</span>
                {w.reading !== w.text && <span lang="ja" className="jp text-[13px] text-reading shrink-0">{w.reading}</span>}
                <span className="text-[13px] text-ink-soft truncate">{w.gloss}</span>
              </Link>
              <span className="text-[11px] text-ink-faint tabular-nums shrink-0">×{w.count}</span>
              {w.mastery !== "none" || studied.has(w.id)
                ? <span className="text-[11px] text-m-learning shrink-0 w-14 text-right">learning</span>
                : <Button className="h-7 shrink-0" onClick={() => onStudy(w.id)}>Study</Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ----- Mined sentences -----

const ORIGIN: Record<string, string> = { app: "Reader", yomitan: "Yomitan", mcp: "MCP", "mcp-ai": "AI-written (MCP)" };

function MinedList() {
  const { data, error, reload } = useApi<Mined[]>("/reader/mined");
  const [origin, setOrigin] = useState("");
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  if (!data.length) {
    return <p className="text-sm text-ink-soft">No mined sentences yet. In the reader or the inbox, click a word and choose “Save sentence”. Sentences Yomitan sends to Japanese HQ appear here too.</p>;
  }
  const list = data.filter((m) => !origin || m.origin === origin);
  const study = async (m: Mined, wid: number) => { await api(`/reader/mine/${m.id}/study`, { body: { entryId: wid } }); void reload(); };
  const remove = async (m: Mined) => {
    if (!confirm("Delete this saved sentence? Words you're studying stay in your reviews.")) return;
    await api(`/reader/mined/${m.id}`, { method: "DELETE" });
    void reload();
  };
  return (
    <Section title={`Mined sentences (${list.length})`} right={
      <select value={origin} onChange={(e) => setOrigin(e.target.value)} className="h-7 rounded-md border border-line bg-panel px-1.5 text-xs" aria-label="Filter by origin">
        <option value="">All</option>{Object.entries(ORIGIN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    }>
      <ul className="space-y-4">
        {list.map((m) => (
          <li key={m.id} className="border-b border-line last:border-0 pb-4 last:pb-0">
            <p lang="ja" className="jp text-[18px] leading-relaxed">{m.text} <PlayButton text={m.text} className="align-middle ml-1" /></p>
            {m.translation && <p className="text-sm text-ink-soft">{m.translation}</p>}
            {m.context && <p className="jp text-xs text-ink-faint mt-0.5">{m.context}</p>}
            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-faint">
              <span className={cx("rounded-full px-1.5", m.origin === "yomitan" ? "bg-reading-soft text-reading" : m.origin === "mcp-ai" ? "bg-m-learning/15 text-m-learning" : "bg-line/60")}
                title={m.origin === "mcp-ai" ? "Written by an AI assistant: not a sourced example" : undefined}>{ORIGIN[m.origin] ?? m.origin}</span>
              {m.source_url ? <a href={m.source_url} target="_blank" rel="noreferrer" className="underline truncate max-w-[24em]">{m.source ?? m.source_url}</a> : m.source && <span className="truncate max-w-[24em]">{m.source}</span>}
              {m.tags.length > 0 && <span>{m.tags.join(", ")}</span>}
              <span>· {ago(m.created_at)}</span>
              <button onClick={() => remove(m)} className="ml-auto hover:text-accent">Delete</button>
            </div>
            {m.words.length > 0 && (
              <ul className="mt-2 space-y-1">
                {m.words.map((w) => (
                  <li key={w.id} className="flex items-baseline gap-2 text-sm">
                    <Link to={`/word/${w.id}`} lang="ja" className="jp hover:text-accent">{w.text}</Link>
                    {w.reading !== w.text && <span lang="ja" className="jp text-xs text-reading">{w.reading}</span>}
                    <span className="text-xs text-ink-soft truncate flex-1">{w.gloss}</span>
                    {w.mastery && Object.keys(w.mastery).length > 0
                      ? <MasteryBars mastery={w.mastery} kind="vocab" />
                      : <Button className="h-6 text-xs px-2" onClick={() => study(m, w.id)}>Study</Button>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
