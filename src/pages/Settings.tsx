import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import { Button, ErrorNote, Loading, Page, Section } from "../components/ui.tsx";
import { ThemeToggle } from "../App.tsx";
import { SyncPanel } from "../components/SyncPanel.tsx";
import { OfflineAudioPanel } from "../components/OfflineAudioPanel.tsx";
import { SpeechInputPanel } from "../components/SpeechInputPanel.tsx";
import { RemindersPanel } from "../components/RemindersPanel.tsx";
import { VoicePanel } from "../components/VoicePanel.tsx";
import { RETENTIONS } from "../../shared/model.ts";

interface SettingsData {
  newPerDay: number; maxReviewsPerDay: number; rolloverHour: number;
  kanjiReadingCards: boolean; autoAddKanji: boolean; newInOrder: boolean; typeMeanings: boolean;
  dictionaryProfile: "assisted" | "monolingual" | "immersion"; furigana: "always" | "unknown" | "never";
  desiredRetention: number;
}
interface Source { id: string; name: string; kind: string; version: string; url: string; license: string; imported_at: string }

const FIELDS: { key: "newPerDay" | "maxReviewsPerDay" | "rolloverHour"; label: string; help: string; max: number }[] = [
  { key: "newPerDay", label: "New cards per day", help: "Each skill counts separately: a new word is usually 2 cards (meaning, reading) plus 1 per new kanji.", max: 200 },
  { key: "maxReviewsPerDay", label: "Maximum reviews per day", help: "A safety cap. Overdue cards wait; nothing is lost.", max: 5000 },
  { key: "rolloverHour", label: "Day starts at (hour)", help: "Reviews before this hour count toward the previous day.", max: 23 },
];

export function Settings() {
  const { data, error, setData } = useApi<SettingsData>("/settings");
  const sources = useApi<Source[]>("/sources");
  const [msg, setMsg] = useState<string | null>(null);
  // /settings#speech, #voice: scroll to that panel once the page is laid out (again on each visit).
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!hash || !data) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start", behavior: "smooth" }), 50);
    return () => clearTimeout(t);
  }, [hash, key, !data]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: Partial<SettingsData>) => {
    try { setData(await api<SettingsData>("/settings", { method: "PATCH", body: patch })); setMsg("Saved."); }
    catch (e) { setMsg((e as Error).message); }
  };

  return (
    <Page title="Settings">
      <ErrorNote error={error} />
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Section title="Study">
          {!data ? <Loading /> : (
            <div className="space-y-4">
              {FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm">{f.label}</span>
                    <input type="number" min={0} max={f.max} defaultValue={data[f.key]}
                      onBlur={(e) => { const v = Number(e.target.value); if (v !== data[f.key]) void save({ [f.key]: v }); }}
                      className="w-24 h-8 rounded-md border border-line bg-panel px-2 text-sm text-right tabular-nums" />
                  </div>
                  <p className="text-xs text-ink-faint mt-1">{f.help}</p>
                </label>
              ))}
              <Toggle label="Adding a word also adds its new kanji" help="Each new kanji gets a meaning card, introduced just before the word."
                checked={data.autoAddKanji} onChange={(v) => void save({ autoAddKanji: v })} />
              <Toggle label="Drill kanji readings separately" help="Off: readings are learned through words (recommended). On: every kanji you add also gets on'yomi and kun'yomi cards."
                checked={data.kanjiReadingCards} onChange={(v) => void save({ kanjiReadingCards: v })} />
              <Toggle label="Show new cards in the order they were added" help="Off (recommended): today's new cards are shuffled, so a kana row doesn't come up as a i u e o. Which cards are new still follows the order you added them."
                checked={data.newInOrder} onChange={(v) => void save({ newInOrder: v })} />
              <Toggle label="Type the meaning on meaning cards" help="Kanji and word cards get a box for the English meaning. It tells you whether what you typed is listed; you still choose the grade. Leave it empty to just show the answer."
                checked={data.typeMeanings} onChange={(v) => void save({ typeMeanings: v })} />
              <div className="flex flex-wrap items-center gap-2">
                <Button className="h-7 text-xs" onClick={async () => {
                  if (!confirm("Add on'yomi and kun'yomi cards to every kanji you're studying? They're introduced gradually under the daily new-card limit.")) return;
                  const r = await api<{ kanji: number }>("/items/kanji/all-cards", { body: { dimensions: ["kanji_onyomi", "kanji_kunyomi"] } });
                  setMsg(`Reading cards added for ${r.kanji} kanji.`);
                }}>Add reading cards to all my kanji</Button>
              </div>
              <div>
                <p className="text-sm">Extra card types for every word you study</p>
                <p className="text-xs text-ink-faint mb-1.5">Introduced gradually under the daily new-card limit; each stays separate from meaning and reading.</p>
                <div className="flex flex-wrap gap-1.5">
                  {([["vocab_listening", "Listening"], ["vocab_context", "In a sentence"], ["vocab_cloze", "Fill the blank"], ["vocab_recall", "English → Japanese"]] as const).map(([d, label]) => (
                    <Button key={d} className="h-7 text-xs" onClick={async () => {
                      if (!confirm(`Add “${label}” cards to every word you're studying?`)) return;
                      const r = await api<{ words: number }>("/items/vocab/all-cards", { body: { dimensions: [d] } });
                      setMsg(`${label} cards added for ${r.words} words.`);
                    }}>+ {label}</Button>
                  ))}
                </div>
              </div>
              <Choice label="Dictionary" value={data.dictionaryProfile} onChange={(v) => void save({ dictionaryProfile: v as SettingsData["dictionaryProfile"] })}
                options={[["assisted", "English-assisted"], ["monolingual", "Japanese-first"], ["immersion", "Immersion (hide English)"]]} />
              <Choice label="Furigana" value={data.furigana} onChange={(v) => void save({ furigana: v as SettingsData["furigana"] })}
                options={[["always", "Always"], ["unknown", "Unknown words only"], ["never", "Never"]]} />
              <div>
                <Choice label="Target retention" value={String(data.desiredRetention)} onChange={(v) => void save({ desiredRetention: Number(v) })}
                  options={RETENTIONS.map((r) => [String(r), `${Math.round(r * 100)}%`])} />
                <p className="text-xs text-ink-faint mt-1">
                  How likely you should still remember a card when it comes back. Higher means shorter gaps and more reviews; lower means fewer
                  reviews but more forgetting. 90% suits most learners; 95% before an exam. Applies from your next answer.
                </p>
              </div>
              <p className="text-xs text-ink-faint">Scheduler: FSRS-6 (ts-fsrs), learning steps 1m/10m. {msg}</p>
              <ThemeToggle />
            </div>
          )}
        </Section>

        <Section title="Your data">
          <div className="space-y-3 text-sm">
            <p className="text-ink-soft">
              {import.meta.env.VITE_TARGET === "mobile"
                ? "Your progress is stored on this phone and synced to your other devices (below). Exports are plain JSON/CSV."
                : <>Everything lives in <code className="text-xs">jhq.db</code> in the app's data folder; the dictionary data is in <code className="text-xs">reference.db</code> beside it. Exports are plain JSON/CSV.</>}
            </p>
            <div className="flex flex-wrap gap-2">
              <a href="/api/export"><Button>Export everything (JSON)</Button></a>
              <a href="/api/export/reviews.csv"><Button>Review history (CSV)</Button></a>
              <Button onClick={async () => { const r = await api<{ file: string }>("/backup", { method: "POST" }); setMsg(`Backup written: ${r.file}`); }}>Back up now</Button>
            </div>
            {msg?.startsWith("Backup") && <p className="text-xs text-ink-faint break-all">{msg}</p>}
          </div>
        </Section>

        <VoicePanel />
        <SyncPanel />
        <OfflineAudioPanel />
        <SpeechInputPanel />
        <RemindersPanel />

        <AuditLog />

        <Section title="Sources and licences" className="lg:col-span-2">
          {!sources.data ? <Loading /> : (
            <ul className="divide-y divide-line text-sm">
              {sources.data.map((s) => (
                <li key={s.id} className="py-2">
                  <a href={s.url} target="_blank" rel="noreferrer" className="font-medium hover:text-accent">{s.name}</a>
                  <span className="text-ink-faint text-xs ml-2">{s.version} · imported {new Date(s.imported_at).toLocaleDateString()}</span>
                  <div className="text-xs text-ink-soft">{s.license}</div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-ink-faint leading-relaxed">
            This app uses the JMdict, KANJIDIC2 and KRADFILE files, which are the property of the Electronic Dictionary Research and
            Development Group and are used in conformance with the Group's licence. Run <code>npm run setup</code> regularly to stay current.
          </p>
        </Section>
      </div>
    </Page>
  );
}

function Toggle({ label, help, checked, onChange }: { label: string; help: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 accent-[var(--color-accent)]" />
      <span><span className="text-sm">{label}</span><span className="block text-xs text-ink-faint">{help}</span></span>
    </label>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm">{label}</span>
      <div className="flex rounded-md border border-line overflow-hidden text-xs">
        {options.map(([v, l]) => (
          <button key={v} onClick={() => onChange(v)} aria-pressed={value === v}
            className={value === v ? "px-2 h-7 bg-ink text-paper" : "px-2 h-7 text-ink-soft hover:bg-paper"}>{l}</button>
        ))}
      </div>
    </div>
  );
}

interface AuditRow { id: number; at: number; actor: string; action: string; payload: { input?: unknown } }

// Every change made by external tools (MCP, Yomitan via AnkiConnect) is listed here.
function AuditLog() {
  const { data } = useApi<AuditRow[]>("/audit");
  return (
    <Section title="Changes by external tools" className="lg:col-span-2">
      {!data ? <Loading /> : data.length === 0 ? (
        <p className="text-sm text-ink-faint">None yet. Changes made through MCP (e.g. Claude) or Yomitan appear here.</p>
      ) : (
        <ul className="divide-y divide-line text-sm max-h-72 overflow-y-auto">
          {data.map((r) => (
            <li key={r.id} className="py-1.5 flex gap-3">
              <span className="text-ink-faint tabular-nums shrink-0 text-xs pt-0.5">{new Date(r.at).toLocaleString()}</span>
              <span className="shrink-0 font-medium">{r.actor}</span>
              <span className="shrink-0">{r.action}</span>
              <code className="text-xs text-ink-soft truncate min-w-0">{JSON.stringify(r.payload.input ?? r.payload)}</code>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
