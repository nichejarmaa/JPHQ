import { Link, useNavigate } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import { minutes, pct } from "../lib/format.ts";
import { useState } from "react";
import type { Coverage, Dashboard as DashboardData, PathWord } from "../lib/types.ts";
import { Button, ErrorNote, Loading, Page, Section, cx } from "../components/ui.tsx";
import { StudyBars, StudyLegend, TIME_NOTE } from "../components/StudyBars.tsx";
import { DIMENSIONS, type Dimension } from "../../shared/model.ts";

const ORDER = Object.keys(DIMENSIONS) as Dimension[];
const SEGMENTS = [
  { key: "mature", label: "Mature", color: "var(--color-m-mature)" },
  { key: "young", label: "Young", color: "var(--color-m-young)" },
  { key: "learning", label: "Learning", color: "var(--color-m-learning)" },
  { key: "known", label: "Marked known", color: "var(--color-m-known)" },
  { key: "unseen", label: "Not started", color: "var(--color-m-new)" },
] as const;

export function Dashboard() {
  const { data: d, error, reload } = useApi<DashboardData>("/dashboard");
  const nav = useNavigate();
  if (error) return <ErrorNote error={error} />;
  if (!d) return <Loading />;

  const { dueTotal: due, newAvailable: startable } = d.queue;
  const dims = [...d.dimensions].sort((a, b) => ORDER.indexOf(a.dimension) - ORDER.indexOf(b.dimension));
  const empty = !d.dimensions.length;
  const today = d.history[d.history.length - 1];
  const label = [due && `${due} due`, startable && `${startable} new`].filter(Boolean).join(" + ");

  return (
    <Page
      title="Today"
      actions={
        <Button variant="primary" className="h-9 px-4" disabled={!due && !startable} onClick={() => nav("/review")}>
          {label ? `Review · ${label}` : "Nothing due"}
        </Button>
      }
    >
      <QuickStudy due={d.due} total={due} />

      {empty && (
        <div className="mb-4 rounded-lg border border-line bg-panel p-4 text-sm leading-relaxed">
          <p className="font-medium mb-1">Start with words.</p>
          <p className="text-ink-soft">
            Press <b>Add next words</b> below. Words come from the N5 list first, most frequent first. Each word brings the meaning
            of any new kanji in it, introduced just before the word, so you meet the kanji again straight away inside a real word.
            Kanji readings are learned through words; you can still drill on'yomi/kun'yomi for any kanji from its page.
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <PathSection words={d.path} onChange={reload} />
        <CoverageSection coverage={d.coverage} />

        <Section title="Knowledge by skill" className="lg:col-span-2">
          {empty ? (
            <p className="text-sm text-ink-faint">No cards yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-ink-faint">
                  <th className="font-medium pb-2">Skill</th>
                  <th className="font-medium pb-2 w-[45%]">Progress</th>
                  <th className="font-medium pb-2 text-right">Mature</th>
                  <th className="font-medium pb-2 text-right">Due</th>
                </tr>
              </thead>
              <tbody>
                {dims.map((x) => {
                  const total = SEGMENTS.reduce((s, seg) => s + (x[seg.key] ?? 0), 0);
                  return (
                    <tr key={x.dimension} className="border-t border-line">
                      <td className="py-2 pr-3">
                        <span className="text-ink-faint text-xs mr-1.5">{x.kind === "kanji" ? "Kanji" : "Word"}</span>
                        {x.label}
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex h-2 rounded-full overflow-hidden bg-line" title={SEGMENTS.map((s) => `${s.label}: ${x[s.key] ?? 0}`).join(" · ")}>
                          {SEGMENTS.map((s) => (
                            <div key={s.key} style={{ width: `${((x[s.key] ?? 0) / Math.max(total, 1)) * 100}%`, background: s.color }} />
                          ))}
                        </div>
                      </td>
                      <td className="py-2 text-right tabular-nums">{(x.mature ?? 0) + (x.known ?? 0)}<span className="text-ink-faint">/{total}</span></td>
                      <td className={cx("py-2 text-right tabular-nums", x.due ? "text-accent font-medium" : "text-ink-faint")}>{x.due ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-[11px] text-ink-faint">
            {SEGMENTS.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
            <span>Mature = FSRS stability ≥ 21 days.</span>
          </div>
        </Section>

        <Section title="Today">
          <dl className="grid grid-cols-2 gap-y-3 text-sm">
            <dt className="text-ink-soft">Reviews</dt>
            <dd className="text-right tabular-nums">{d.today.reviews}</dd>
            <dt className="text-ink-soft">Review time</dt>
            <dd className="text-right tabular-nums">{minutes(d.today.ms)}</dd>
            <dt className="text-ink-soft" title="Answers in every drill outside Review. Kansai-ben has its own progress page and isn't counted here.">Drill answers</dt>
            <dd className="text-right tabular-nums">{d.today.drills}</dd>
            <dt className="text-ink-soft" title={TIME_NOTE}>Drill time</dt>
            <dd className="text-right tabular-nums">{minutes(d.today.drillMs)}</dd>
            <dt className="font-medium" title={TIME_NOTE}>Study time</dt>
            <dd className="text-right tabular-nums font-medium">{minutes((today.minutes + today.drillMinutes) * 60_000)}</dd>
            <dt className="text-ink-soft">New started</dt>
            <dd className="text-right tabular-nums">{d.today.newIntroduced} <span className="text-ink-faint">/ {d.today.newLimit}</span></dd>
            <dt className="text-ink-soft" title="Share of reviews of already-learned cards answered Hard, Good or Easy">Retention 7d</dt>
            <dd className="text-right tabular-nums">{pct(d.retention.last7?.rate)} <span className="text-ink-faint text-xs">{d.retention.last7 ? `n=${d.retention.last7.reviews}` : ""}</span></dd>
            <dt className="text-ink-soft">Retention 30d</dt>
            <dd className="text-right tabular-nums">{pct(d.retention.last30?.rate)} <span className="text-ink-faint text-xs">{d.retention.last30 ? `n=${d.retention.last30.reviews}` : ""}</span></dd>
          </dl>
        </Section>

        {d.forecast.some(Boolean) && (
          <Section title="Next 14 days" className="lg:col-span-2">
            <Bars values={d.forecast} labels={d.forecast.map((_, i) => (i === 0 ? "today" : i === 1 ? "tmrw" : `+${i}`))} unit="reviews" />
          </Section>
        )}

        {d.history.some((h) => h.reviews || h.drills) && (
          <Section title="Study time, last 14 days">
            <div title={TIME_NOTE}>
              <StudyBars totals height="h-24" unit="min" reviews={d.history.map((h) => h.minutes)} drills={d.history.map((h) => h.drillMinutes)}
                labels={d.history.map((h) => new Date(h.day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))} />
              <div className="flex gap-1 mt-1">
                {d.history.map((h) => <span key={h.day} className="flex-1 text-center text-[10px] text-ink-faint">{new Date(h.day).toLocaleDateString(undefined, { weekday: "narrow" })}</span>)}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 text-[11px] text-ink-faint"><StudyLegend /> <span>minutes a day</span></div>
            </div>
          </Section>
        )}

      </div>
    </Page>
  );
}

// Quick study: a session any time, for everything or one area. It reviews what's due there, then
// teaches new ones, adding the next kana row, words, kanji or grammar points itself when nothing new
// is waiting. Practise goes over cards already learned without changing their schedule.
const AREAS = [
  { key: "all", label: "Everything", jp: "全部" },
  { key: "hiragana", label: "Hiragana", jp: "ひらがな" },
  { key: "katakana", label: "Katakana", jp: "カタカナ" },
  { key: "vocab", label: "Words", jp: "単語" },
  { key: "kanji", label: "Kanji", jp: "漢字" },
  { key: "grammar", label: "Grammar", jp: "文法" },
  { key: "radical", label: "Radicals", jp: "部首" },
] as const;

function QuickStudy({ due, total }: { due: DashboardData["due"]; total: number }) {
  return (
    <div className="mb-4">
      <h2 className="px-0.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Quick study</h2>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
        {AREAS.map((a) => {
          const n = a.key === "all" ? total : due[a.key];
          return (
            <div key={a.key} className={cx("flex flex-col rounded-lg border bg-panel overflow-hidden", a.key === "all" ? "col-span-2 lg:col-span-3 border-accent/60" : "border-line")}>
              <Link to={`/review?lesson=${a.key}`} className="group flex items-center justify-between gap-2 px-3.5 pt-3 pb-2 hover:bg-paper">
                <span className="min-w-0">
                  <span className="block font-semibold leading-tight">{a.label}</span>
                  <span className={cx("block text-xs mt-0.5", n ? "text-accent" : "text-ink-faint")}>
                    {a.key === "all" ? `${n ? `${n} due, then` : "A little of"} kana, words, kanji and grammar, with something new in each` : n ? `${n} due` : "Learn new ones"}
                  </span>
                </span>
                <span lang="ja" className="jp text-base sm:text-xl shrink-0 text-ink-faint group-hover:text-accent">{a.jp}</span>
              </Link>
              <Link to={`/review?mode=known${a.key === "all" ? "" : `&kind=${a.key}`}`} title="Go over what you've already learned; doesn't change when cards are due"
                className="border-t border-line px-3.5 h-8 flex items-center text-xs text-ink-soft hover:text-ink hover:bg-paper">
                Practise what I know
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Bars({ values, labels, unit }: { values: number[]; labels: string[]; unit: string }) {
  const max = Math.max(1, ...values);
  return (
    <div>
      <div className="flex items-end gap-1 h-24" role="img" aria-label={values.map((v, i) => `${labels[i]}: ${v} ${unit}`).join(", ")}>
        {values.map((v, i) => (
          <div key={i} className="flex-1 flex flex-col items-center justify-end h-full" title={`${labels[i]}: ${v} ${unit}`}>
            <span className="text-[10px] text-ink-faint tabular-nums mb-0.5">{v || ""}</span>
            <div className={cx("w-full rounded-sm", i === 0 ? "bg-accent" : "bg-ink-faint/60")} style={{ height: `${(v / max) * 80}%`, minHeight: v ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="flex gap-1 mt-1">
        {labels.map((l, i) => <span key={i} className="flex-1 text-center text-[10px] text-ink-faint truncate">{l}</span>)}
      </div>
    </div>
  );
}

function PathSection({ words, onChange }: { words: PathWord[]; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const add = async (count: number) => {
    setBusy(true);
    try { await api("/path/add", { body: { count } }); onChange(); } finally { setBusy(false); }
  };
  return (
    <Section
      title="Next words on your path"
      className="lg:col-span-2"
      right={
        <div className="flex gap-1">
          {[5, 10, 20].map((n) => (
            <Button key={n} variant={n === 10 ? "primary" : "default"} className="h-7 px-2 text-xs" disabled={busy || !words.length} onClick={() => void add(n)}>
              Add {n}
            </Button>
          ))}
        </div>
      }
    >
      {words.length ? (
        <ul className="divide-y divide-line">
          {words.map((w) => (
            <li key={w.id} className="flex items-baseline gap-3 py-1.5">
              <span className="text-[10.5px] font-medium text-ink-faint w-6 shrink-0">{w.jlpt ? `N${w.jlpt}` : "–"}</span>
              <Link to={`/word/${w.id}`} className="jp text-[17px] shrink-0 hover:text-accent">{w.text}</Link>
              {w.reading !== w.text && <span className="jp text-[13px] text-reading shrink-0">{w.reading}</span>}
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] text-ink-soft truncate">{w.gloss}</span>
                {w.onNoList && <span className="block text-[10.5px] text-ink-faint" title={`Not on the JLPT lists, but about as common as the N${w.level} words it comes with`}>common, on no list</span>}
              </span>
              {w.newKanji.length > 0 && <span className="jp text-[11px] text-accent shrink-0" title="New kanji this word brings">+{w.newKanji.join("")}</span>}
              {w.radicals.length > 0 && (
                <span className="jp text-[11px] text-m-mature shrink-0" title={`Moved up: built on radicals you know (${w.radicals.map((r) => `${r.kanji} ← ${r.form} ${r.name}`).join("; ")})`}>
                  {w.radicals.map((r) => r.form).join("")}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-ink-faint">Every word on the path is already on your list.</p>}
      <p className="mt-3 text-[11px] text-ink-faint">
        Order: JLPT level (Waller's lists — unofficial, no official lists exist since 2010), then frequency in Japanese Wikipedia.
        Everyday words those lists miss (父, りんご, 週末) are mixed in where equally common words sit; they don't count as JLPT words.
        Red kanji are new and get a meaning card first. Green parts: the word was moved up from a little further along because its new
        kanji are built on <Link to="/radicals" className="underline">radicals</Link> you know.
      </p>
    </Section>
  );
}

function CoverageSection({ coverage }: { coverage: Coverage }) {
  return (
    <Section title="JLPT word coverage">
      <ul className="space-y-2.5">
        {coverage.map((c) => (
          <li key={c.level} className="text-sm">
            <div className="flex justify-between">
              <span className="font-medium">N{c.level}</span>
              <span className="tabular-nums text-ink-soft">{c.known}<span className="text-ink-faint"> / {c.total}</span></span>
            </div>
            <div className="mt-1 flex h-1.5 rounded-full overflow-hidden bg-line" title={`${c.known} learned, ${c.studying - c.known} in progress, ${c.total} listed`}>
              <div style={{ width: `${(c.known / c.total) * 100}%`, background: "var(--color-m-mature)" }} />
              <div style={{ width: `${((c.studying - c.known) / c.total) * 100}%`, background: "var(--color-m-learning)" }} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-ink-faint">Learned = the word's meaning card has graduated (or you marked it known). Coverage of a word list, not an exam score.</p>
    </Section>
  );
}
