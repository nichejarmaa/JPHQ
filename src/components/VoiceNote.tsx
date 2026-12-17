// The line under anything the synthetic voice speaks: says it isn't a native recording and, when
// VOICEVOX speaks, credits the character ("VOICEVOX:玄野武宏"), as VOICEVOX's terms require.
import { useVoice } from "../lib/speech.ts";

export function VoiceCredit({ className = "", dialogue = false }: { className?: string; dialogue?: boolean }) {
  const { credit } = useVoice(dialogue);
  if (!credit) return null;
  return <a href="https://voicevox.hiroshiba.jp/" target="_blank" rel="noreferrer" className={`hover:underline ${className}`}>{credit}</a>;
}

export function VoiceNote({ className = "" }: { className?: string }) {
  const { credit } = useVoice();
  return (
    <p className={`text-[11px] text-ink-faint ${className}`}>
      {credit ? <>Synthetic voice (<VoiceCredit />), not a native recording.</> : "Synthetic voice from your device, not a native recording."}
    </p>
  );
}
