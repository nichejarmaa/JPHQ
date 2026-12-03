// Lookup inbox: text captured outside the app (Android share sheet, OCR tools, the paste box) to
// read word by word, mine, or move into the reader. Also the PWA share target: opened as
// /inbox?title=..&text=..&url=.., it saves the shared text and clears the query.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import { interval } from "../lib/format.ts";
import { Button, ErrorNote, Loading, Page } from "../components/ui.tsx";
import { LookupText } from "../components/LookupText.tsx";

interface Capture { id: number; text: string; source: string | null; created_at: number; handled_at: number | null }

export function Inbox() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const { data, error, reload } = useApi<Capture[]>("/inbox");
  const [paste, setPaste] = useState("");
  const [note, setNote] = useState<string | null>(null);

  // Share target: save once (React may run effects twice in development; the server also ignores
  // an identical capture arriving twice in a row).
  const shared = useRef<string | null>(null);
  useEffect(() => {
    const title = params.get("title")?.trim() ?? "";
    const text = params.get("text")?.trim() ?? "";
    const url = params.get("url")?.trim() ?? "";
    if (!text && !url) return;
    const key = params.toString();
    if (shared.current === key) return;
    shared.current = key;
    // Android often puts the link inside `text`; keep it as the source rather than as text to read.
    const link = url || text.match(/https?:\/\/\S+/)?.[0] || "";
    const body = (text.replace(link, "").trim() || title || link).slice(0, 20000);
    const source = [title && title !== body ? title : "", link].filter(Boolean).join(" — ") || "Shared";
    api("/inbox", { body: { text: body, source: source.slice(0, 500) } })
      .then(() => { setNote("Saved from the share sheet."); void reload(); })
      .catch((e) => setNote(`Couldn't save the shared text: ${(e as Error).message}`))
      .finally(() => setParams({}, { replace: true }));
  }, [params, setParams, reload]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paste.trim()) return;
    await api("/inbox", { body: { text: paste.trim(), source: "Pasted" } });
    setPaste("");
    void reload();
  };
  const done = async (c: Capture) => { await api(`/inbox/${c.id}/handled`, { method: "POST" }); void reload(); };
  const toReader = async (c: Capture) => {
    const title = (c.source && !/^(Pasted|Shared)$/.test(c.source) ? c.source.split(" — ")[0] : c.text.replace(/\s+/g, " ").slice(0, 24)).slice(0, 300);
    const url = c.source?.match(/https?:\/\/\S+/)?.[0] ?? null;
    const { id } = await api<{ id: number }>("/reader/texts", { body: { title, body: c.text, source: c.source ? c.source.slice(0, 500) : "Lookup inbox", source_url: url } });
    await api(`/inbox/${c.id}/handled`, { method: "POST" });
    nav(`/reader/${id}`);
  };

  return (
    <Page title="Lookup inbox" actions={<Button onClick={() => nav("/scan")}>Scan text</Button>}>
      <p className="text-sm text-ink-soft mb-4 max-w-2xl">
        Text you capture elsewhere lands here: share it from another app on Android, send it from an OCR tool, scan it from an image (Scan text), or paste it below. Click any word to look it up.
      </p>
      {note && <p className="mb-3 text-sm rounded-md bg-m-young/15 px-3 py-2" role="status">{note}</p>}
      <form onSubmit={add} className="mb-6 flex flex-col sm:flex-row gap-2">
        <textarea lang="ja" value={paste} onChange={(e) => setPaste(e.target.value)} rows={2} maxLength={20000} placeholder="Paste Japanese text"
          aria-label="Paste Japanese text" className="jp flex-1 rounded-md border border-line bg-panel px-3 py-2 text-[15px] outline-none focus:border-ink-faint" />
        <Button variant="primary" type="submit" className="sm:self-start" disabled={!paste.trim()}>Add</Button>
      </form>
      {error ? <ErrorNote error={error} /> : !data ? <Loading /> : !data.length ? (
        <p className="text-sm text-ink-faint">Nothing waiting. Captures you mark done are kept out of this list.</p>
      ) : (
        <ul className="space-y-3">
          {data.map((c) => (
            <li key={c.id} className="rounded-lg border border-line bg-panel p-4">
              <LookupText text={c.text} source={{ title: c.source ? `Inbox — ${c.source}` : "Lookup inbox", url: c.source?.match(/https?:\/\/\S+/)?.[0] ?? null }}
                className="text-[19px] leading-[2.1]" />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-ink-faint mr-auto">{c.source ?? "No source"} · {interval(Date.now() - c.created_at)} ago</span>
                <Button onClick={() => toReader(c)}>Open in reader</Button>
                <Button onClick={() => done(c)}>Done</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
