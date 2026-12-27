// Kansai-ben lessons: what's due, how far you are in each skill, and the units in order.
import { Link } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import type { overview, SkillCounts } from "../../../server/kansai/track.ts";
import { ErrorNote, Loading, Section } from "../../components/ui.tsx";
import { KansaiFrame } from "./shared.tsx";

type Overview = ReturnType<typeof overview>;

function Bar({ label, c }: { label: string; c: SkillCounts }) {
  const pct = (n: number) => `${c.total ? (100 * n) / c.total : 0}%`;
  return (
    <div>
      <div className="flex justify-between text-sm"><span>{label}</span><span className="text-ink-soft tabular-nums">{c.learned} of {c.total} learned</span></div>
      <div className="mt-1 h-2 rounded-full bg-line overflow-hidden relative" role="img" aria-label={`${label}: ${c.learned} learned, ${c.started} started, of ${c.total}`}>
        <div className="absolute inset-y-0 left-0 bg-m-learning/60" style={{ width: pct(c.started) }} />
        <div className="absolute inset-y-0 left-0 bg-m-mature" style={{ width: pct(c.learned) }} />
      </div>
    </div>
  );
}

export function KansaiHome() {
  const { data: d, error, setData } = useApi<Overview>("/kansai");
  if (error) return <KansaiFrame title="Kansai-ben"><ErrorNote error={error} /></KansaiFrame>;
  if (!d) return <KansaiFrame title="Kansai-ben"><Loading /></KansaiFrame>;
  const ready = d.due + d.fresh;
  const current = d.units.find((u) => u.understand.started < u.understand.total)?.id;
  return (
    <KansaiFrame title={<>Kansai-ben <span lang="ja" className="jp text-base font-normal text-ink-faint">関西弁</span></>}>
      <Section title="Your Kansai-ben">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          {ready > 0
            ? <Link to="/kansai/cards" className="inline-flex items-center h-10 px-4 rounded-md bg-accent text-white font-medium hover:brightness-110">Study now</Link>
            : <span className="text-sm font-medium">Done for today</span>}
          <p className="text-sm text-ink-soft tabular-nums">{d.due} to review · {d.fresh} new</p>
          <label className="ml-auto text-sm text-ink-soft flex items-center gap-2">New per day
            <select value={d.newPerDay} className="h-8 rounded-md border border-line bg-panel px-2 text-ink"
              onChange={(e) => void api<Overview>("/kansai/settings", { method: "PUT", body: { newPerDay: Number(e.target.value) } }).then(setData)}>
              {d.newChoices.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <div className="grid sm:grid-cols-2 gap-x-6 gap-y-3 mt-4">
          <Bar label="Understand" c={d.understand} />
          <Bar label="Say" c={d.say} />
        </div>
        <p className="mt-3 text-xs text-ink-faint">
          Kept apart from everything else: these phrases never join your normal reviews, limits, grammar or JLPT progress.
          {d.daysStudied > 0 && <> Studied on {d.daysStudied} of the last 30 days.</>}
          {d.convert.n > 0 && <> Convert it: {Math.round((100 * d.convert.correct) / d.convert.n)}% of {d.convert.n} right.</>}
        </p>
      </Section>

      <h2 className="mt-6 mb-2 font-semibold">Lessons</h2>
      <ol className="rounded-lg border border-line bg-panel divide-y divide-line">
        {d.units.map((u, i) => (
          <li key={u.id}>
            <Link to={`/kansai/unit/${u.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-paper">
              <span className="w-5 text-right text-sm text-ink-faint tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{u.title}{u.id === current && <span className="ml-2 text-xs font-normal text-accent">next up</span>}</span>
                <span lang="ja" className="jp block text-sm text-ink-faint truncate">{u.jp}</span>
              </span>
              <span className="text-xs text-ink-soft tabular-nums whitespace-nowrap">{u.understand.learned}/{u.understand.total}</span>
            </Link>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-ink-faint">
        Lessons and phrases were written with AI and haven't been checked by a native speaker. If someone in Osaka says it differently, trust them.
      </p>
    </KansaiFrame>
  );
}
