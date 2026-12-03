import { useState } from "react";
import { Link } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import { Button, ErrorNote, Loading, Page, Section } from "../components/ui.tsx";

interface UserDict { id: number; title: string; revision: string | null; target_language: string | null; enabled: number; terms: number; attribution: string | null; imported_at: number }

const FIELD_MAP: [string, string][] = [
  ["Expression", "{expression}"], ["Reading", "{reading}"], ["Meaning", "{glossary}"], ["Sentence", "{cloze-prefix}{cloze-body}{cloze-suffix} or {sentence}"],
  ["SentenceTranslation", "(leave empty)"], ["Audio", "{audio}"], ["Source", "{url} or {document-title}"], ["Notes", "(optional)"],
];

export function Dictionaries() {
  const { data, error, reload } = useApi<UserDict[]>("/userdict");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const origin = location.origin;

  const upload = async (file: File) => {
    setBusy(`Importing ${file.name}…`);
    setMsg(null);
    try {
      const res = await fetch("/api/userdict/import", { method: "POST", headers: { "content-type": "application/zip" }, body: file });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? res.statusText);
      setMsg(`Imported “${body.title}”: ${body.terms.toLocaleString()} entries.`);
      void reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page title="Dictionaries & lookup">
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Section title="Your dictionaries">
          <ErrorNote error={error} />
          {!data ? <Loading /> : (
            <ul className="divide-y divide-line mb-3">
              <li className="py-2 text-sm"><b className="font-medium">JMdict</b> <span className="text-ink-faint">· built in · English · CC BY-SA 4.0</span></li>
              {data.map((d) => (
                <li key={d.id} className="py-2 text-sm flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <b className="font-medium">{d.title}</b>{" "}
                    <span className="text-ink-faint">· {d.terms.toLocaleString()} entries{d.target_language ? ` · ${d.target_language}` : ""}{d.revision ? ` · ${d.revision}` : ""}</span>
                    {d.attribution && <div className="text-[11px] text-ink-faint truncate">{d.attribution}</div>}
                  </div>
                  <Button variant="ghost" className="h-7 px-2 text-xs" onClick={async () => { await api(`/userdict/${d.id}`, { method: "PATCH", body: { enabled: !d.enabled } }); void reload(); }}>
                    {d.enabled ? "Disable" : "Enable"}
                  </Button>
                  <Button variant="ghost" className="h-7 px-2 text-xs" onClick={async () => {
                    if (!confirm(`Remove “${d.title}” from Japanese HQ? You can import it again later.`)) return;
                    await api(`/userdict/${d.id}`, { method: "DELETE" }); void reload();
                  }}>Remove</Button>
                </li>
              ))}
            </ul>
          )}
          <label className="block">
            <span className="text-sm">Import a Yomitan-format dictionary (.zip)</span>
            <input type="file" accept=".zip,application/zip" disabled={!!busy} className="block mt-1 text-sm"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
          </label>
          {(busy || msg) && <p className="mt-2 text-sm text-ink-soft">{busy ?? msg}</p>}
          <p className="mt-3 text-[11px] text-ink-faint leading-relaxed">
            Imported dictionaries stay on this machine for your own use. A Japanese–Japanese dictionary here powers the
            "Japanese-first" and "Immersion" dictionary modes (Settings). Check each dictionary's licence before sharing it anywhere.
          </p>
        </Section>

        <Section title="Save words from Yomitan">
          <ol className="list-decimal pl-5 space-y-2 text-sm">
            <li>In Yomitan: <b>Settings → Anki</b>, enable Anki integration.</li>
            <li>AnkiConnect server address: <code className="text-xs bg-paper px-1 rounded">{origin}/ankiconnect</code>{" "}
              <span className="text-ink-faint">(if you set JHQ_TOKEN, enter it as the API key)</span></li>
            <li>Deck <b>Japanese HQ</b>, model <b>Japanese HQ</b>, then map fields:</li>
          </ol>
          <table className="mt-2 w-full text-xs">
            <tbody>
              {FIELD_MAP.map(([f, m]) => <tr key={f} className="border-t border-line"><td className="py-1 pr-3 font-medium">{f}</td><td className="py-1 text-ink-soft font-mono">{m}</td></tr>)}
            </tbody>
          </table>
          <p className="mt-3 text-sm text-ink-soft">
            The ➕ button in Yomitan's popup then adds the word to your studies (with its new kanji), and saves the sentence it came from.
            Duplicates are detected. This replaces real Anki as Yomitan's target.
          </p>
          <h3 className="mt-4 text-[11px] uppercase tracking-wide text-ink-faint">Screen text (OCR)</h3>
          <p className="text-sm text-ink-soft mt-1">
            Install <a className="underline" href="https://github.com/AuroraWright/owocr" target="_blank" rel="noreferrer">owocr</a> (local OCR for games, manga, video),
            run it with websocket output, then <code className="text-xs bg-paper px-1 rounded">node scripts/owocr-bridge.mjs</code>. Captured text appears in the Lookup inbox.
            For a picture or a screenshot you already have, <Link to="/scan" className="underline">Scan text</Link> reads it inside the app (simpler, weaker on manga).
          </p>
          <h3 className="mt-4 text-[11px] uppercase tracking-wide text-ink-faint">Phone</h3>
          <p className="text-sm text-ink-soft mt-1">
            Android: install Japanese HQ as an app, then use <b>Share → Japanese HQ</b> on selected text. iOS doesn't let web apps receive shares;
            paste into the Reader or Lookup inbox instead, or use an AnkiConnect-capable reader (e.g. Hoshi Reader) pointed at the address above.
          </p>
        </Section>
      </div>
    </Page>
  );
}
