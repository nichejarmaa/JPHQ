import { Link } from "react-router-dom";
import { useApi } from "../../lib/api.ts";
import type { exampleWords, kanaProgress, kanaWords } from "../../../server/kana.ts";
import { PlayButton } from "../Pitch.tsx";

export type KanaProgress = ReturnType<typeof kanaProgress>;
export type KanaWord = ReturnType<typeof kanaWords>[number];
type Example = ReturnType<typeof exampleWords>[number];

// Common words that start with (or contain) a kana, easiest first. Each can be played (synthetic).
export function KanaExamples({ kana, limit = 3, className = "" }: { kana: string; limit?: number; className?: string }) {
  const { data, error } = useApi<Example[]>(`/kana/examples?kana=${encodeURIComponent(kana)}&limit=${limit}`);
  if (error) return null;
  if (!data) return <p className={`text-xs text-ink-faint ${className}`}>Loading words…</p>;
  if (!data.length) return <p className={`text-xs text-ink-faint ${className}`}>No common word with this one.</p>;
  return (
    <ul className={`space-y-1 ${className}`}>
      {data.map((w) => (
        <li key={w.id} className="flex items-baseline gap-2 text-sm min-w-0">
          <Link to={`/word/${w.id}`} className="jp text-lg shrink-0 hover:text-accent">{w.text}</Link>
          {w.reading !== w.text && <span className="jp text-reading shrink-0">{w.reading}</span>}
          <span className="text-ink-soft truncate">{w.gloss.split(/[;]/)[0]}</span>
          <PlayButton text={w.reading} className="ml-auto shrink-0 self-center" />
        </li>
      ))}
    </ul>
  );
}
