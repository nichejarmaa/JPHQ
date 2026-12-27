// Mixed English and Japanese text with furigana from a checked list (server/grammarReadings.ts),
// following the learner's furigana setting: always, only words they can't read yet, or never.
import { furigana, type Readings } from "../../shared/furigana.ts";
import { Ruby, useReaderSettings } from "./LookupText.tsx";
import { useEffect, useState } from "react";
import { api } from "../lib/api.ts";
import type { RubyPiece } from "../../server/exampleFurigana.ts";

export function Furigana({ text, readings }: { text: string; readings: Readings | null | undefined }) {
  const mode = useReaderSettings()?.furigana ?? "unknown";
  if (!readings || mode === "never") return <>{text}</>;
  return <>{furigana(text, readings).map((p, i) => (p.rt && p.rt !== p.text && (mode === "always" || !readings[p.word!].known)
    ? <Ruby key={i} text={p.text} rt={p.rt} small />
    : <span key={i}>{p.text}</span>))}</>;
}

// ----- Example sentences: automatic readings (server/exampleFurigana.ts) -----

const cache = new Map<string, RubyPiece[]>();
/** Fetches furigana for these sentences together; they show plain until it arrives. */
export function useExampleFurigana(texts: string[]) {
  const mode = useReaderSettings()?.furigana;
  const [, arrived] = useState(0);
  const missing = mode && mode !== "never" ? texts.filter((t) => !cache.has(t)) : [];
  const key = missing.join("\n");
  useEffect(() => {
    if (!key) return;
    let live = true;
    const wanted = key.split("\n");
    api<RubyPiece[][]>("/grammar/example-furigana", { body: { texts: wanted } })
      .then((r) => { wanted.forEach((t, i) => cache.set(t, r[i])); if (live) arrived((n) => n + 1); }).catch(() => { /* plain text is fine */ });
    return () => { live = false; };
  }, [key]);
}

/** An example sentence, with the part that shows the grammar marked. mark: [start, length]. */
export function ExampleText({ text, mark }: { text: string; mark: [number, number] | null }) {
  const mode = useReaderSettings()?.furigana ?? "unknown";
  const pieces = mode === "never" ? null : cache.get(text);
  const [from, to] = mark ? [mark[0], mark[0] + mark[1]] : [-1, -1];
  const out: { on: boolean; nodes: React.ReactNode[] }[] = [];
  const add = (on: boolean, node: React.ReactNode) => { const l = out.at(-1); if (l?.on === on) l.nodes.push(node); else out.push({ on, nodes: [node] }); };
  let at = 0;
  for (const [i, p] of (pieces ?? [{ text } as RubyPiece]).entries()) {
    const start = at, end = (at += p.text.length);
    if (p.rt && (mode === "always" || !p.known)) { add(start < to && end > from, <Ruby key={i} text={p.text} rt={p.rt} />); continue; }
    // Plain text can be cut where the mark starts and ends.
    const cuts = [start, ...[from, to].filter((c) => c > start && c < end), end];
    for (let k = 0; k + 1 < cuts.length; k++) add(cuts[k] >= from && cuts[k] < to, <span key={`${i}:${k}`}>{text.slice(cuts[k], cuts[k + 1])}</span>);
  }
  return <>{out.map((o, i) => (o.on ? <mark key={i} className="bg-accent-soft text-ink rounded-sm">{o.nodes}</mark> : <span key={i}>{o.nodes}</span>))}</>;
}

/** Where the grammar is in a sentence: a known position, or the first match of the point's pattern. */
export function markOf(text: string, start: number | null, length: number | null, re: RegExp | null): [number, number] | null {
  if (start != null && length) return [start, length];
  const m = re?.exec(text);
  return m?.[0] ? [m.index, m[0].length] : null;
}
