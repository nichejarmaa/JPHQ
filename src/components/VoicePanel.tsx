// Settings → Voice (desktop): which synthetic voice speaks words, kana and listening items on this
// device. VOICEVOX (a free neural voice engine the learner installs and runs) when it's running,
// else the system's text-to-speech; see src/lib/speech.ts. The phone keeps its own engines.
import { useEffect, useState } from "react";
import { api } from "../lib/api.ts";
import { Button, Section, cx } from "./ui.tsx";
import {
  RECOMMENDED, currentSystemVoice, playSample, plainStyle, refreshVoicevox, sampleSystemVoice, setVoicePrefs, systemVoices, useVoice,
  voicePrefs, voicevoxStatus, type VoicevoxSpeaker,
} from "../lib/speech.ts";

const VOICEVOX_SITE = "https://voicevox.hiroshiba.jp/";
const mb = (b: number) => `${(b / 1_000_000).toFixed(b < 10_000_000 ? 1 : 0)} MB`;

export function VoicePanel() {
  useVoice(); // re-render on status and preference changes
  const [checking, setChecking] = useState(false);
  const [, setVoicesLoaded] = useState(0);
  useEffect(() => {
    void refreshVoicevox(true);
    if (typeof speechSynthesis === "undefined") return;
    const on = () => setVoicesLoaded((n) => n + 1);
    speechSynthesis.addEventListener?.("voiceschanged", on);
    return () => speechSynthesis.removeEventListener?.("voiceschanged", on);
  }, []);
  if (import.meta.env.VITE_TARGET === "mobile") return null;

  const p = voicePrefs();
  const vv = voicevoxStatus();
  const system = systemVoices();
  const check = async () => { setChecking(true); await refreshVoicevox(true); setChecking(false); };
  const recommended = (vv?.speakers ?? []).filter((s) => s.name in RECOMMENDED)
    .sort((a, b) => Object.keys(RECOMMENDED).indexOf(a.name) - Object.keys(RECOMMENDED).indexOf(b.name));
  const others = (vv?.speakers ?? []).filter((s) => !(s.name in RECOMMENDED));

  return (
    <Section id="voice" title="Voice" className="lg:col-span-2">
      <div className="space-y-4 text-sm">
        <p className="text-ink-soft">
          The synthetic voice for words without a native recording, kana and listening items, on this device. Windows only lets apps use its
          older Japanese voices (Haruka, Ayumi, Ichiro, Sayaka); <a href={VOICEVOX_SITE} target="_blank" rel="noreferrer" className="text-accent hover:underline">VOICEVOX</a>,
          a free voice engine for Windows, sounds far more natural. While VOICEVOX is open, the app uses it; when it isn't, the Windows voice takes over by itself.
        </p>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>Voice</span>
          <div className="flex rounded-md border border-line overflow-hidden text-xs">
            {([["voicevox", "VOICEVOX"], ["system", "Windows voice"]] as const).map(([v, l]) => (
              <button key={v} onClick={() => setVoicePrefs({ source: v })} aria-pressed={p.source === v}
                className={p.source === v ? "px-2 h-7 bg-ink text-paper" : "px-2 h-7 text-ink-soft hover:bg-paper"}>{l}</button>
            ))}
          </div>
        </div>

        <label className="block">
          <div className="flex items-center justify-between gap-3">
            <span>Speed</span>
            <span className="flex items-center gap-2">
              <input type="range" min={0.7} max={1.3} step={0.05} value={p.speed} aria-label="Voice speed"
                onChange={(e) => setVoicePrefs({ speed: Number(e.target.value) })} />
              <span className="tabular-nums w-10 text-xs text-right">{p.speed.toFixed(2)}×</span>
            </span>
          </div>
          <p className="text-xs text-ink-faint mt-1">For both voices. The Listening page and JLPT listening still set their own pace on top of this.</p>
        </label>

        {p.source === "voicevox" && (
          <div className="rounded-md border border-line p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={cx("text-sm font-medium", vv?.running ? "text-m-mature" : "text-ink-soft")}>
                {vv === null ? "Looking for VOICEVOX…"
                  : vv.running ? `● VOICEVOX is running${vv.version ? ` (engine ${vv.version})` : ""}`
                  : vv.engine?.state === "starting" ? "◌ Starting VOICEVOX…" : "○ VOICEVOX isn't running"}
              </span>
              <Button className="h-7 text-xs" disabled={checking} onClick={() => void check()}>{checking ? "Checking…" : "Check again"}</Button>
            </div>
            {vv?.engine?.state === "started" && vv.running && (
              <p className="text-xs text-ink-faint">Japanese HQ started VOICEVOX's voice engine itself, hidden (no window), because it wasn't running. It keeps running after you close the app; VOICEVOX's own editor can use it too.</p>
            )}
            {vv?.engine?.state === "starting" && !vv.running && (
              <p className="text-xs text-ink-soft">Japanese HQ is starting VOICEVOX's voice engine, hidden (no window). It takes a few seconds; the Windows voice speaks until it's ready.</p>
            )}
            {vv?.engine?.state === "failed" && !vv.running && (
              <p className="text-xs text-accent">Japanese HQ tried to start VOICEVOX's engine but it {vv.engine.error}. Open VOICEVOX yourself, then press Check again.</p>
            )}
            {vv && !vv.running && vv.engine?.state !== "starting" && (
              <div className="text-xs text-ink-soft space-y-1.5">
                <p>Until it is, the Windows voice speaks (and clips VOICEVOX already made still play).</p>
                <ol className="list-decimal pl-5 space-y-1">
                  <li>Download VOICEVOX (free) from <a href={VOICEVOX_SITE} target="_blank" rel="noreferrer" className="text-accent hover:underline">voicevox.hiroshiba.jp</a> and install it.</li>
                  <li>Open it once, then press <i>Check again</i>. The app talks to VOICEVOX's voice engine (on this PC only, port 50021).</li>
                  {vv.engine && vv.engine.state !== "off" && <li>After that you don't need to open VOICEVOX: when its engine isn't running, the desktop app starts it itself, hidden.{vv.engine.state === "not-found" ? " (It looked but found no VOICEVOX engine on this PC yet.)" : ""}</li>}
                </ol>
              </div>
            )}
            {vv?.running && (
              <>
                <p className="text-xs text-ink-faint">Calm, clear voices first. VOICEVOX asks for a credit for the voice used: the app shows “VOICEVOX:name” wherever it speaks. Each character also has its own terms (Terms).</p>
                <ul className="divide-y divide-line">{recommended.map((s) => <SpeakerRow key={s.uuid} s={s} />)}</ul>
                {others.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-xs text-ink-soft">More voices ({others.length}, mostly strongly character-styled)</summary>
                    <ul className="divide-y divide-line mt-1">{others.map((s) => <SpeakerRow key={s.uuid} s={s} />)}</ul>
                  </details>
                )}
              </>
            )}
            {vv?.saved && vv.saved.clips > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-faint">
                <span>{vv.saved.clips} clips kept on this PC ({mb(vv.saved.bytes)}), so repeats play at once.</span>
                <Button className="h-7 text-xs" onClick={async () => { await api("/voicevox/saved", { method: "DELETE" }); await refreshVoicevox(true); }}>Delete kept clips</Button>
              </div>
            )}
          </div>
        )}

        <div>
          <p className="mb-1">Windows voices this app can use</p>
          {!system.length ? (
            <p className="text-xs text-accent">None found. Windows: Settings → Time &amp; language → Speech → Manage voices → Add voices → Japanese, then restart the app.</p>
          ) : (
            <ul className="divide-y divide-line">
              {system.map((v) => {
                const chosen = currentSystemVoice() === v.name;
                return (
                  <li key={v.name} className="flex items-center gap-2 py-1.5">
                    <input type="radio" name="system-voice" checked={chosen} onChange={() => setVoicePrefs({ systemVoice: v.name })}
                      aria-label={`Use ${v.name}`} className="accent-[var(--color-accent)]" />
                    <span className="flex-1 min-w-0 truncate">{v.name}</span>
                    <Button className="h-7 text-xs" variant="ghost" onClick={() => sampleSystemVoice(v.name)} aria-label={`Play a sample of ${v.name}`}>▶ Sample</Button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-ink-faint mt-1">
            {p.source === "voicevox" ? "Used whenever VOICEVOX isn't running. " : ""}
            Windows' newer natural voices (Nanami, Keita) only work inside Edge and Narrator, not in other apps.
          </p>
        </div>
      </div>
    </Section>
  );
}

function SpeakerRow({ s }: { s: VoicevoxSpeaker }) {
  const p = voicePrefs();
  const mine = s.styles.find((st) => st.id === p.speaker);
  const [style, setStyle] = useState((mine ?? plainStyle(s)).id);
  const [state, setState] = useState<"idle" | "playing" | "failed">("idle");
  const [terms, setTerms] = useState<string | null>(null);
  const sample = async () => {
    setState("playing");
    setState((await playSample(style)) ? "idle" : "failed");
  };
  const showTerms = async () => {
    if (terms !== null) { setTerms(null); return; }
    try { setTerms((await api<{ policy: string }>(`/voicevox/policy/${s.uuid}`)).policy || "No terms text from the engine."); }
    catch (e) { setTerms((e as Error).message); }
  };
  return (
    <li className="py-2">
      <div className="flex items-center gap-2">
        <input type="radio" name="voicevox-voice" checked={!!mine} aria-label={`Use ${s.name}`} className="accent-[var(--color-accent)] shrink-0"
          onChange={() => setVoicePrefs({ speaker: style, speakerName: s.name })} />
        <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="jp font-medium">{s.name}</span>
          {s.styles.length > 1 && (
            <select value={style} aria-label={`${s.name} style`} className="h-6 max-w-full rounded-md border border-line bg-panel px-1 text-xs jp"
              onChange={(e) => { const id = Number(e.target.value); setStyle(id); if (mine) setVoicePrefs({ speaker: id, speakerName: s.name }); }}>
              {s.styles.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
            </select>
          )}
          {RECOMMENDED[s.name] && <span className="basis-full text-xs text-ink-faint">{RECOMMENDED[s.name]}</span>}
        </span>
        <Button className="h-7 px-2 text-xs shrink-0" variant="ghost" onClick={() => void sample()} aria-label={`Play a sample of ${s.name}`}>
          {state === "playing" ? "■ Playing" : "▶ Sample"}
        </Button>
        <Button className="h-7 px-2 text-xs shrink-0" variant="ghost" onClick={() => void showTerms()}>Terms</Button>
      </div>
      {state === "failed" && <p className="text-xs text-accent mt-1">Couldn't make the sample. Is VOICEVOX still open?</p>}
      {terms !== null && (
        <div className="mt-2 max-h-56 overflow-auto rounded-md bg-paper p-2 text-xs whitespace-pre-wrap text-ink-soft">
          <p className="mb-1 text-ink">Credit: VOICEVOX:{s.name}</p>{terms}
        </div>
      )}
    </li>
  );
}
