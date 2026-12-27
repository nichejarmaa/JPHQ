// What the recogniser heard against a Kansai phrase.
import type { SpokenCheck } from "../../../server/speech.ts";
import { cx } from "../../components/ui.tsx";

export function HeardLine({ check, audioUrl }: { check: SpokenCheck; audioUrl?: string }) {
  return (
    <div className="rounded-md bg-paper px-3 py-2 text-sm">
      <p><span className="text-xs text-ink-faint">Heard</span> <span lang="ja" className="jp">{check.heard || "(nothing)"}</span>
        {audioUrl && <button type="button" className="ml-2 text-xs text-ink-soft underline" onClick={() => void new Audio(audioUrl).play()}>▶ yours</button>}</p>
      {check.score === 100 ? <p className="text-m-mature">All of it came through.</p> : (
        <p lang="ja" className="jp">
          {check.diff.map((d, i) => <span key={i} className={cx(d.t === "missing" && "text-accent underline decoration-dotted", d.t === "extra" && "text-reading line-through")}>{d.text}</span>)}
          <span className="ml-2 text-xs text-ink-soft font-sans">{check.score}%</span>
        </p>
      )}
      <p className="mt-1 text-[11px] text-ink-faint">Speech recognition leans towards standard Japanese and can turn a good Kansai phrase into a standard one. Trust your own ears too.</p>
    </div>
  );
}
