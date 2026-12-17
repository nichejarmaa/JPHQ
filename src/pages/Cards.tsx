// Cards: every card you study, searchable and filterable, with bulk changes (like Anki's Browse),
// and the editor for cards you write yourself (basic, reversed and cloze).
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api.ts";
import { interval } from "../lib/format.ts";
import type { BrowseCard, BrowseResult, Note } from "../lib/types.ts";
import { Button, ErrorNote, Loading, Page, cx } from "../components/ui.tsx";
import { DIMENSIONS } from "../../shared/model.ts";

const SECTIONS: [string, string][] = [["", "All cards"], ["note", "My cards"], ["vocab", "Words"], ["kanji", "Kanji"], ["kana", "Kana"], ["hiragana", "Hiragana"],
  ["katakana", "Katakana"], ["grammar", "Grammar"], ["radical", "Radicals"], ["convo", "Conversation"]];
const STATES: [string, string][] = [["all", "Any state"], ["due", "Due now"], ["new", "New"], ["learning", "Learning"], ["review", "Review"],
  ["suspended", "Suspended"], ["buried", "Buried"], ["known", "Marked known"]];
const SORTS: [string, string][] = [["due", "Due soonest"], ["added", "Newest added"], ["lapses", "Most forgotten"], ["weakest", "Weakest memory"], ["text", "A–Z"]];
const KIND: Record<string, string> = { vocab: "Word", kanji: "Kanji", kana: "Kana", grammar: "Grammar", radical: "Radical", convo: "Conversation", note: "My card" };
const ACTIONS: { action: string; label: string; title: string; confirm?: (n: number) => string }[] = [
  { action: "suspend", label: "Suspend", title: "Stop showing these cards until you unsuspend them" },
  { action: "unsuspend", label: "Unsuspend", title: "Show suspended cards again" },
  { action: "bury", label: "Bury", title: "Hide these cards until tomorrow (this device)" },
  { action: "unbury", label: "Unbury", title: "Bring buried cards back now" },
  { action: "due-now", label: "Due now", title: "Make studied cards due now (their memory state is kept)" },
  { action: "forget", label: "Forget", title: "Start these cards over as new (their history is kept)",
    confirm: (n) => `Start ${n} card${n > 1 ? "s" : ""} over as new? They'll be introduced again like new cards. Their review history is kept.` },
];
const PAGE = 100;
const select = "h-8 rounded-md border border-line bg-panel px-1.5 text-sm";

export function Cards() {
  const [params, setParams] = useSearchParams();
  const edit = params.get("edit"); // a note id, or "new"
  const [q, setQ] = useState(params.get("q") ?? "");
  const [section, setSection] = useState(params.get("section") ?? "");
  const [state, setState] = useState(params.get("state") ?? "all");
  const [sort, setSort] = useState(params.get("sort") ?? "due");
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState<BrowseResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // bump to reload

  useEffect(() => {
    const t = setTimeout(async () => {
      const qs = new URLSearchParams({ limit: String(limit), sort, state, ...(q.trim() ? { q: q.trim() } : {}), ...(section ? { section } : {}) });
      try {
        setData(await api<BrowseResult>(`/browse?${qs}`));
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q, section, state, sort, limit, version]);
  useEffect(() => { setSelected(new Set()); setLimit(PAGE); }, [q, section, state, sort]);

  const run = async (action: string) => {
    const a = ACTIONS.find((x) => x.action === action)!;
    const ids = [...selected];
    if (a.confirm && !confirm(a.confirm(ids.length))) return;
    try {
      const r = await api<{ changed: number; skipped: number }>("/browse/bulk", { body: { ids, action } });
      setMsg(`${a.label}: ${r.changed} card${r.changed === 1 ? "" : "s"}${r.skipped ? `, ${r.skipped} skipped (didn't apply)` : ""}.`);
      setVersion((v) => v + 1);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const all = data?.ids ?? [];
  const allSelected = all.length > 0 && all.every((id) => selected.has(id));
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const closeEditor = () => setParams((p) => { p.delete("edit"); return p; });

  return (
    <Page title="Cards" actions={<Button variant="primary" onClick={() => setParams((p) => { p.set("edit", "new"); return p; })}>+ New card</Button>}>
      {edit && <NoteEditor key={edit} id={edit === "new" ? null : edit} onClose={closeEditor}
        onSaved={(text) => { setMsg(text); setVersion((v) => v + 1); }} />}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search cards" aria-label="Search cards"
          className="h-8 flex-1 min-w-[10rem] rounded-md border border-line bg-panel px-2 text-sm" />
        <select value={section} onChange={(e) => setSection(e.target.value)} className={select} aria-label="Section">
          {SECTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={state} onChange={(e) => setState(e.target.value)} className={select} aria-label="State">
          {STATES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className={select} aria-label="Sort">
          {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      <ErrorNote error={error} />
      {!data ? <Loading /> : (
        <>
          <div className="flex flex-wrap items-center gap-2 min-h-9 mb-2 text-sm">
            <label className="flex items-center gap-2 text-ink-soft">
              <input type="checkbox" checked={allSelected} disabled={!all.length}
                onChange={() => setSelected(allSelected ? new Set() : new Set(all))} />
              {selected.size ? `${selected.size} selected` : `${data.total} card${data.total === 1 ? "" : "s"}`}
            </label>
            {selected.size > 0 && ACTIONS.map((a) => (
              <Button key={a.action} className="h-7 text-xs" title={a.title} onClick={() => void run(a.action)}>{a.label}</Button>
            ))}
            {msg && <span className="text-xs text-ink-faint">{msg}</span>}
          </div>

          {data.cards.length === 0 ? (
            <p className="text-sm text-ink-faint py-8 text-center">
              {q || section || state !== "all" ? "No cards match." : "No cards yet. Study something, or make your own with + New card."}
            </p>
          ) : (
            <ul className="rounded-lg border border-line bg-panel divide-y divide-line">
              {data.cards.map((c) => <Row key={c.id} card={c} checked={selected.has(c.id)} onToggle={() => toggle(c.id)} />)}
            </ul>
          )}
          {data.total > data.cards.length && (
            <div className="text-center mt-3"><Button onClick={() => setLimit((l) => l + PAGE)}>Show more ({data.total - data.cards.length} left)</Button></div>
          )}
        </>
      )}
    </Page>
  );
}

function when(c: BrowseCard) {
  if (c.status === "suspended") return { text: "Suspended", tone: "text-ink-faint" };
  if (c.status === "known") return { text: "Known", tone: "text-ink-faint" };
  if (c.buriedUntil) return { text: "Buried", tone: "text-ink-faint" };
  if (c.dueAt == null) return { text: "New", tone: "text-accent" };
  const ms = c.dueAt - Date.now();
  return ms <= 0 ? { text: "Due now", tone: "text-accent" } : { text: `in ${interval(ms)}`, tone: "text-ink-soft" };
}

function Row({ card: c, checked, onToggle }: { card: BrowseCard; checked: boolean; onToggle: () => void }) {
  const w = when(c);
  return (
    <li className="flex items-center gap-3 px-3 py-2 text-sm">
      <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Select ${c.text}`} />
      <div className="min-w-0 flex-1">
        <Link to={c.href} className="hover:underline">
          <span lang="ja" className="jp text-base">{c.text}</span>
          {c.reading && c.reading !== c.text && <span lang="ja" className="jp text-reading ml-2">{c.reading}</span>}
        </Link>
        <p className="text-xs text-ink-faint truncate">
          {KIND[c.kind] ?? c.kind} · {DIMENSIONS[c.dimension]?.label ?? c.dimension}{c.gloss ? ` · ${c.gloss}` : ""}
        </p>
      </div>
      <div className="shrink-0 text-right text-xs tabular-nums">
        <p className={w.tone}>{w.text}</p>
        <p className="text-ink-faint" title="Memory strength (stability) · times forgotten">
          {c.stability != null ? `${interval(c.stability * 86_400_000)} memory` : ""}{c.lapses ? ` · ${c.lapses}× forgotten` : ""}
        </p>
      </div>
    </li>
  );
}

// ----- Editor for cards you write yourself -----

function NoteEditor({ id, onClose, onSaved }: { id: string | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const [type, setType] = useState<"basic" | "cloze">("basic");
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [reverse, setReverse] = useState(false);
  const [text, setText] = useState("");
  const [extra, setExtra] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(id == null);
  const clozeRef = useRef<HTMLTextAreaElement>(null);
  const first = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (id == null) return;
    api<Note>(`/notes/${id}`).then((n) => {
      setType(n.type);
      if (n.type === "basic") { setFront(n.front); setBack(n.back); setReverse(n.reverse); }
      else { setText(n.text); setExtra(n.extra); }
      setLoaded(true);
    }, (e) => setError((e as Error).message));
  }, [id]);

  // Wraps the selected text in the next blank number: 東京 → {{c1::東京}}.
  const makeBlank = () => {
    const el = clozeRef.current;
    if (!el) return;
    const n = Math.max(0, ...[...text.matchAll(/\{\{c(\d+)::/g)].map((m) => Number(m[1]))) + 1;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    const picked = text.slice(a, b) || "…";
    setText(text.slice(0, a) + `{{c${n}::${picked}}}` + text.slice(b));
    requestAnimationFrame(() => el.focus());
  };

  const save = async () => {
    const body = type === "basic" ? { type, front, back, reverse } : { type, text, extra };
    try {
      if (id == null) {
        await api<Note>("/notes", { body });
        onSaved("Card added.");
        setFront(""); setBack(""); setText(""); setExtra("");
        first.current?.focus();
      } else {
        await api<Note>(`/notes/${id}`, { method: "PUT", body });
        onSaved("Card saved.");
        onClose();
      }
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async () => {
    if (!id || !confirm("Delete this card and its review history? This can't be undone.")) return;
    try {
      await api(`/notes/${id}`, { method: "DELETE" });
      onSaved("Card deleted.");
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const area = "w-full rounded-md border border-line bg-paper px-2 py-1.5 text-base jp outline-none focus:border-ink-faint";
  return (
    <div className="rounded-lg border border-line bg-panel p-4 mb-4 space-y-3"
      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } }}>
      <div className="flex items-center gap-2">
        <h2 className="font-semibold mr-auto">{id ? "Edit card" : "New card"}</h2>
        {id == null && (
          <div className="flex rounded-md border border-line overflow-hidden text-xs">
            {(["basic", "cloze"] as const).map((t) => (
              <button key={t} onClick={() => setType(t)} aria-pressed={type === t}
                className={type === t ? "px-2.5 h-7 bg-ink text-paper" : "px-2.5 h-7 text-ink-soft hover:bg-paper"}>{t === "basic" ? "Front & back" : "Cloze"}</button>
            ))}
          </div>
        )}
      </div>
      {!loaded ? <Loading /> : type === "basic" ? (
        <>
          <label className="block text-xs text-ink-soft">Front
            <textarea ref={first} autoFocus value={front} onChange={(e) => setFront(e.target.value)} rows={2} lang="ja" className={area} />
          </label>
          <label className="block text-xs text-ink-soft">Back
            <textarea value={back} onChange={(e) => setBack(e.target.value)} rows={3} lang="ja" className={area} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} />
            Also a reverse card (back → front)
          </label>
        </>
      ) : (
        <>
          <label className="block text-xs text-ink-soft">
            Text: select a part and press <b className="font-medium">Make blank</b>, or type {"{{c1::答え}}"}. Each number becomes its own card; add a hint with {"{{c1::答え::hint}}"}.
            <textarea ref={(el) => { clozeRef.current = el; first.current = el; }} autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={3} lang="ja" className={cx(area, "mt-1")} />
          </label>
          <Button className="h-7 text-xs" onMouseDown={(e) => e.preventDefault()} onClick={makeBlank}>Make blank</Button>
          <label className="block text-xs text-ink-soft">Extra (shown with the answer, optional)
            <textarea value={extra} onChange={(e) => setExtra(e.target.value)} rows={2} lang="ja" className={area} />
          </label>
        </>
      )}
      <ErrorNote error={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => void save()}>{id ? "Save" : "Add card"} <kbd className="!text-white/70 !border-white/30 ml-1">Ctrl+Enter</kbd></Button>
        <Button onClick={onClose}>{id ? "Cancel" : "Done"}</Button>
        {id && <Button variant="ghost" className="ml-auto text-accent" onClick={() => void remove()}>Delete</Button>}
      </div>
    </div>
  );
}
