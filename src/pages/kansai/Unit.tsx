// One Kansai-ben unit: how it works, then its phrases with what you know of each.
import { Link, useParams } from "react-router-dom";
import { useApi } from "../../lib/api.ts";
import type { unitDetail } from "../../../server/kansai/track.ts";
import { ErrorNote, Loading, MASTERY_LABEL, MasteryDot, Section } from "../../components/ui.tsx";
import { HearTag, KansaiFrame, KansaiVoiceNote, Play } from "./shared.tsx";

export function KansaiUnitPage() {
  const { id } = useParams();
  const { data: u, error } = useApi<ReturnType<typeof unitDetail>>(`/kansai/unit/${id}`);
  if (error) return <KansaiFrame title="Kansai-ben"><ErrorNote error={error} /></KansaiFrame>;
  if (!u || u.id !== id) return <KansaiFrame title="Kansai-ben"><Loading /></KansaiFrame>;
  return (
    <KansaiFrame title={<>{u.n}. {u.title}</>} right={<span lang="ja" className="jp">{u.jp}</span>}>
      <p className="mb-4 max-w-2xl">{u.intro}</p>
      <div className="space-y-4">
        {u.points.map((p) => (
          <Section key={p.title} title={p.title}>
            <p className="text-sm leading-relaxed max-w-2xl">{p.body}</p>
            {p.rows && (
              <table className="mt-3 text-[15px]">
                <thead><tr className="text-left text-xs text-ink-faint"><th className="font-normal pr-6 pb-1">Standard</th><th className="font-normal pb-1">Kansai</th></tr></thead>
                <tbody lang="ja" className="jp">
                  {p.rows.map(([s, k]) => <tr key={s}><td className="pr-6 py-0.5 text-ink-soft">{s}</td><td className="py-0.5 font-medium">{k}</td></tr>)}
                </tbody>
              </table>
            )}
          </Section>
        ))}
        <Section title="Phrases" right={<Link to={`/kansai/cards?unit=${u.id}`} className="text-sm text-accent hover:underline">Study these</Link>}>
          <ul className="divide-y divide-line -my-2">
            {u.cards.map((c) => (
              <li key={c.id} className="py-3 flex gap-3">
                <Play text={c.k} />
                <div className="min-w-0 flex-1">
                  <p lang="ja" className="jp text-lg leading-snug">{c.k}</p>
                  <p lang="ja" className="jp text-sm text-ink-soft">{c.s}</p>
                  <p className="text-sm mt-0.5">{c.e}</p>
                  {c.n && <p className="text-xs text-ink-soft mt-1">{c.n}</p>}
                </div>
                <div className="shrink-0 flex flex-col items-end gap-1 text-[11px] text-ink-faint">
                  <span className="inline-flex items-center gap-1.5" title={`Understand: ${MASTERY_LABEL[c.understand]}`}>understand <MasteryDot m={c.understand} title={MASTERY_LABEL[c.understand]} /></span>
                  {c.say ? <span className="inline-flex items-center gap-1.5" title={`Say: ${MASTERY_LABEL[c.say]}`}>say <MasteryDot m={c.say} title={MASTERY_LABEL[c.say]} /></span> : <HearTag />}
                </div>
              </li>
            ))}
          </ul>
        </Section>
        <KansaiVoiceNote />
        <div className="flex justify-between gap-3 text-sm">
          {u.prev ? <Link className="text-ink-soft hover:text-ink" to={`/kansai/unit/${u.prev.id}`}>← {u.prev.title}</Link> : <span />}
          {u.next && <Link className="text-ink-soft hover:text-ink text-right" to={`/kansai/unit/${u.next.id}`}>{u.next.title} →</Link>}
        </div>
      </div>
    </KansaiFrame>
  );
}
