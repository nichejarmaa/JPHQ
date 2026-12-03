import { useEffect, useState } from "react";
import { Button, Section } from "./ui.tsx";
import {
  audioStoreAvailable, clearOfflineAudio, downloadOfflineAudio, offlineAudioEnabled, refreshOfflineAudio,
  setOfflineAudio, stopOfflineAudio, useOfflineAudio,
} from "../lib/offlineAudio.ts";

// Typical sizes, for the estimate: a Tatoeba sentence recording (mp3) and a word recording (a mix of
// ~16 KB Tofugu mp3s and ~95 KB uncompressed Lingua Libre WAVs, about a second long).
const TYPICAL_BYTES = 22_000;
const TYPICAL_WORD_BYTES = 40_000;
const mb = (b: number) => `${(b / 1_000_000).toFixed(b < 10_000_000 ? 1 : 0)} MB`;

// Settings → keep the native recordings for what you study on this device, for offline use.
export function OfflineAudioPanel() {
  const s = useOfflineAudio();
  const [on, setOn] = useState(offlineAudioEnabled);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => { void refreshOfflineAudio(); }, []);
  if (!audioStoreAvailable()) return null;

  const missing = Math.max(0, s.wanted - s.saved);
  const rest = (missing - s.missingWords) * TYPICAL_BYTES + s.missingWords * TYPICAL_WORD_BYTES;
  const toggle = (v: boolean) => { setOn(v); setOfflineAudio(v); };

  return (
    <Section title="Native recordings offline">
      <div className="space-y-3 text-sm">
        <p className="text-ink-soft">
          Native recordings (real speakers: sentences from Tatoeba, single words from Tofugu / WaniKani
          and Wikimedia Commons, mostly Lingua Libre) normally stream, so they need internet. This saves the ones used by the words and grammar you
          study on this device, and keeps adding them for new words while it's on. Off by default because it takes
          space. Words without a native recording use your device's synthetic voice (labelled "synthetic"), which
          works offline anyway.
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} />
          <span>Keep recordings for my study items on this device</span>
        </label>
        <p className="text-xs text-ink-soft" aria-live="polite">
          {s.wanted === 0
            ? "Nothing to save yet: add words or grammar to study first."
            : <>
                {s.saved.toLocaleString()} of {s.wanted.toLocaleString()} recordings saved ({mb(s.bytes)}).
                {missing > 0 && <> The rest is about {mb(rest)}.</>}
              </>}
          {s.running && " Downloading…"}
          {s.failed > 0 && ` ${s.failed} couldn't be downloaded.`}
          {s.error && ` ${s.error}`}
        </p>
        {s.running && s.wanted > 0 && (
          <div className="h-1.5 rounded bg-line overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={s.wanted} aria-valuenow={s.saved}>
            <div className="h-full bg-m-mature transition-[width]" style={{ width: `${(100 * s.saved) / s.wanted}%` }} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {on && !s.running && missing > 0 && <Button onClick={() => void downloadOfflineAudio()}>Download missing now</Button>}
          {s.running && <Button onClick={stopOfflineAudio}>Pause</Button>}
          {s.bytes > 0 && !confirmDelete && <Button onClick={() => setConfirmDelete(true)}>Delete saved recordings…</Button>}
          {confirmDelete && (
            <>
              <Button variant="primary" onClick={() => { setConfirmDelete(false); if (on) toggle(false); void clearOfflineAudio(); }}>
                Delete {mb(s.bytes)} and turn off
              </Button>
              <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            </>
          )}
        </div>
      </div>
    </Section>
  );
}
