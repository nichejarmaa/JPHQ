// Melody and manners: Osaka pitch against Tokyo's, and when to use the dialect.
import { useApi } from "../../lib/api.ts";
import type { KANSAI_GUIDE, KANSAI_MELODY } from "../../../shared/kansai.ts";
import { ErrorNote, Loading, Section } from "../../components/ui.tsx";
import { KansaiFrame } from "./shared.tsx";

const STEP = 26;
// One dot per beat, high or low; the hollow one is a following が.
function Melody({ kana, tones, label }: { kana: string; tones: string; label: string }) {
  const beats = [...kana, "が"];
  const x = (i: number) => 14 + i * STEP, y = (t: string) => (t === "H" ? 9 : 27);
  return (
    <figure className="text-center">
      <svg width={28 + (beats.length - 1) * STEP} height="56" role="img" aria-label={`${label}: ${[...tones].map((t) => (t === "H" ? "high" : "low")).join(", ")}`}>
        <polyline points={[...tones].map((t, i) => `${x(i)},${y(t)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="1.8" className="text-ink-faint" />
        {beats.map((b, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(tones[i])} r="4" fill={i === beats.length - 1 ? "var(--color-panel)" : "var(--color-accent)"} stroke="var(--color-accent)" strokeWidth="1.6" />
            <text x={x(i)} y="50" textAnchor="middle" fontSize="14" fill="currentColor" className={i === beats.length - 1 ? "text-ink-faint" : ""}>{b}</text>
          </g>
        ))}
      </svg>
      <figcaption className="text-[11px] text-ink-faint">{label}</figcaption>
    </figure>
  );
}

export function KansaiGuide() {
  const { data: d, error } = useApi<{ guide: typeof KANSAI_GUIDE; melody: typeof KANSAI_MELODY }>("/kansai/guide");
  return (
    <KansaiFrame title="Melody & manners">
      <ErrorNote error={error} />
      {!d ? !error && <Loading /> : (
        <div className="space-y-4">
          {d.guide.slice(0, 1).map((g) => <Section key={g.title} title={g.title}><p className="text-sm leading-relaxed max-w-2xl">{g.body}</p></Section>)}
          <Section title="Four melodies for two-beat words">
            <p className="text-sm text-ink-soft max-w-2xl">Each word belongs to a group, and the group decides its melody. The hollow dot is a が after the word.</p>
            <ul className="mt-2 divide-y divide-line">
              {d.melody.map((m) => (
                <li key={m.osaka + m.words[0][0]} className="py-3 grid sm:grid-cols-[auto_1fr] gap-x-6 gap-y-2 items-center">
                  <div className="flex gap-4"><Melody kana={m.words[0][1]} tones={m.osaka} label="Osaka" /><Melody kana={m.words[0][1]} tones={m.tokyo} label="Tokyo" /></div>
                  <div className="text-sm">
                    <p lang="ja" className="jp text-base">{m.words.map(([w]) => w).join("・")}</p>
                    <p className="text-xs text-ink-faint">{m.words.map(([, , e]) => e).join(", ")}</p>
                    <p className="mt-1 text-ink-soft">{m.note}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-faint">There's no sound here on purpose: the app's voices only know Tokyo's melody.</p>
          </Section>
          {d.guide.slice(1).map((g) => <Section key={g.title} title={g.title}><p className="text-sm leading-relaxed max-w-2xl">{g.body}</p></Section>)}
        </div>
      )}
    </KansaiFrame>
  );
}
