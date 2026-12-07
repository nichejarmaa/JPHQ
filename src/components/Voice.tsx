// Speaking into the app: a mic button (src/lib/hear.ts) and, when there's a text you meant to say,
// what was heard against it, compared by reading (server/speech.ts).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.ts";
import { useHear, type Heard } from "../lib/hear.ts";
import type { SpokenCheck } from "../../server/speech.ts";
import { Button, cx } from "./ui.tsx";

type Hear = ReturnType<typeof useHear>;

// The button itself. Before the PC's speech model is downloaded it points to Settings instead.
export function MicButton({ hear, label = "Speak", className }: { hear: Hear; label?: string; className?: string }) {
  if (hear.status === null || hear.status === "unavailable") return null;
  if (hear.status === "needs-download") {
    return <Link to="/settings#speech" className={cx("text-xs text-accent hover:underline", className)}>🎤 Set up speech input</Link>;
  }
  if (hear.state === "listening") return <Button variant="primary" className={className} onClick={hear.stop}>■ Done speaking</Button>;
  if (hear.state === "working") return <Button className={className} disabled>Working out what you said…</Button>;
  return <Button className={className} onClick={hear.start}>🎤 {label}</Button>;
}

export function HearingNote({ hear }: { hear: Hear }) {
  return (
    <>
      {hear.state === "listening" && (
        <p className="text-sm text-accent" aria-live="polite">Listening… {hear.partial ? <span lang="ja" className="jp text-ink">{hear.partial}</span> : "speak now"}</p>
      )}
      {hear.error && <p className="text-sm text-accent">{hear.error}</p>}
    </>
  );
}

// What was heard; with `expected`, also how it lines up with that text.
// Each result is logged once (logKey: convo:<ref> or sentence:<id>), so you or Claude can look back at it.
const logged = new WeakSet<Heard>();

export function HeardResult({ heard, expected, label, logKey }: { heard: Heard; expected?: string | null; label: string; logKey?: string }) {
  const [check, setCheck] = useState<SpokenCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setCheck(null); setErr(null);
    if (!expected) return;
    let live = true;
    const key = logKey && !logged.has(heard) ? logKey : undefined;
    if (key) logged.add(heard);
    api<SpokenCheck>("/speech/compare", { body: { heard: heard.texts, expected, key } })
      .then((c) => live && setCheck(c)).catch((e) => live && setErr((e as Error).message));
    return () => { live = false; };
  }, [heard, expected]); // eslint-disable-line react-hooks/exhaustive-deps

  const text = check?.heard || heard.texts[0];
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[11px] uppercase tracking-wide text-ink-faint">Heard</span>
        <span lang="ja" className="jp text-lg">{text}</span>
        {heard.audioUrl && <button className="text-xs text-ink-soft underline" onClick={() => void new Audio(heard.audioUrl).play()}>▶ play</button>}
      </div>
      {check && (
        <div>
          <p lang="ja" className="jp text-base leading-relaxed" aria-label="Reading comparison">
            {check.diff.map((p, i) => (
              <span key={i} className={cx(p.t === "missing" && "text-accent underline decoration-dotted", p.t === "extra" && "text-reading line-through")}>{p.text}</span>
            ))}
          </p>
          <p className="text-xs text-ink-soft">
            {check.score}% of the reading matches.
            {check.diff.some((p) => p.t !== "same") && <> <span className="text-accent">Underlined</span>: not heard. <span className="text-reading line-through">Struck</span>: heard instead.</>}
          </p>
        </div>
      )}
      {err && <p className="text-xs text-accent">{err}</p>}
      <p className="text-[11px] text-ink-faint">{label}. Speech recognisers guess the likeliest Japanese, so this shows whether you'd be understood more than how perfect it sounded.</p>
    </div>
  );
}
