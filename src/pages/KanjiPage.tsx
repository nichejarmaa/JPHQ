import { Link, useParams } from "react-router-dom";
import { useApi } from "../lib/api.ts";
import { oldJlpt } from "../lib/format.ts";
import type { KanjiDetail } from "../lib/types.ts";
import { Button, ErrorNote, KanjiTile, Loading, Page, Section, WordRow, cx } from "../components/ui.tsx";
import { StudyControls } from "../components/StudyControls.tsx";
import { StrokeOrder } from "../components/StrokeOrder.tsx";
import type { Dimension } from "../../shared/model.ts";

type Reading = KanjiDetail["readings"][number];

export function KanjiPage() {
  const { literal = "" } = useParams();
  const { data: k, error, reload } = useApi<KanjiDetail>(`/kanji/${encodeURIComponent(literal)}`);
  if (error) return <ErrorNote error={error} />;
  if (!k || k.literal !== literal) return <Loading />;

  const unavailable: Dimension[] = [];
  if (!k.on.length) unavailable.push("kanji_onyomi");
  if (!k.kun.length) unavailable.push("kanji_kunyomi");
  const facts = [
    k.strokes && `${k.strokes} strokes`,
    k.grade && (k.grade <= 6 ? `Grade ${k.grade}` : k.grade === 8 ? "Jōyō (secondary school)" : "Jinmeiyō (names)"),
    k.freq && `Frequency #${k.freq}`,
    oldJlpt(k.jlptOld),
    `in ${k.commonWords} common words`,
  ].filter(Boolean);

  // KANJIDIC can list a reading twice once affix dashes are stripped (あお and あお-): keep one.
  const seen = new Set<string>();
  const readings = k.readings.filter((r) => { const key = `${r.type}:${r.reading}`; return seen.has(key) ? false : (seen.add(key), true); });
  const used = readings.filter((r) => r.type !== "special" && r.wordCount > 0);
  const rare = readings.filter((r) => r.type !== "special" && r.wordCount === 0);
  const special = k.readings.find((r) => r.type === "special" && r.wordCount > 0);

  return (
    <Page title={<span className="text-ink-soft font-normal text-base">Kanji</span>} actions={<Link to={`/graph?k=${encodeURIComponent(k.literal)}`}><Button>Explore in graph</Button></Link>}>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-4 min-w-0">
          <div className="flex gap-4 sm:gap-5 items-start rounded-lg border border-line bg-panel p-4">
            <div lang="ja" className="jp text-[72px] sm:text-[96px] leading-none w-20 sm:w-28 text-center shrink-0">{k.literal}</div>
            <div className="min-w-0 space-y-2">
              <p className="text-xl font-medium">{k.meanings.join(", ") || "—"}</p>
              <p className="jp text-sm text-reading break-words">
                {used.map((r) => <span key={r.type + r.reading} className="mr-2"><ReadingText r={r.reading} /></span>)}
                {used.length === 0 && [...k.on, ...k.kun].map((r, i) => <span key={r + i} className="mr-2"><ReadingText r={r} /></span>)}
                {used.length > 0 && rare.length > 0 && <span className="text-xs text-ink-faint font-sans">+{rare.length} rare</span>}
              </p>
              {k.nanori.length > 0 && <p className="text-xs text-ink-faint jp line-clamp-1" title={k.nanori.join("、")}>Name readings: {k.nanori.join("、")}</p>}
              <p className="text-xs text-ink-faint">{facts.join(" · ")}</p>
            </div>
          </div>

          <Section title="Readings in words" right={<Link to={`/dictionary?q=${encodeURIComponent(k.literal)}`} className="text-xs text-ink-soft hover:text-ink">Search all words with {k.literal} →</Link>}>
            <p className="text-xs text-ink-faint mb-3">
              Readings are learned through these words. Track on'yomi/kun'yomi cards only if you want to drill them separately.
            </p>
            {used.length === 0 && !special && <p className="text-sm text-ink-faint">No common words use this kanji.</p>}
            <div className="space-y-4">
              {used.map((r) => <ReadingGroup key={r.type + r.reading} r={r} />)}
              {special && <ReadingGroup r={special} />}
            </div>
            {rare.length > 0 && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer text-ink-soft hover:text-ink">Rare readings ({rare.length})</summary>
                <p className="mt-2 jp text-reading">
                  {rare.map((r) => <span key={r.type + r.reading} className="mr-3"><ReadingText r={r.reading} /> <span className="text-[10px] text-ink-faint uppercase">{r.type}</span></span>)}
                </p>
                <p className="mt-1 text-[11px] text-ink-faint">Not found in any common word.</p>
              </details>
            )}
          </Section>

          <Section title="Built from">
            <div className="flex flex-wrap gap-2 items-center text-sm">
              {k.elements.length === 0 && <span className="text-ink-faint">No smaller elements listed (it is itself a basic element).</span>}
              {k.elements.map((e) =>
                "component" in e ? (
                  <span key={e.literal} className="jp inline-flex items-center gap-1 rounded-md border border-dashed border-line px-2 h-9 text-xl" title="Component that is not a standalone kanji">{e.literal}</span>
                ) : (
                  <Link key={e.literal} to={`/kanji/${e.literal}`} className="inline-flex items-center gap-2 rounded-md border border-line px-2 h-9 hover:border-ink-faint">
                    <span className="jp text-xl">{e.literal}</span><span className="text-xs text-ink-soft">{e.meanings[0]}</span>
                  </Link>
                ),
              )}
              {k.radical && <span className="text-xs text-ink-faint ml-2">Classical radical: <span className="jp text-sm text-ink">{k.radical}</span></span>}
            </div>
            <p className="mt-3 text-[11px] text-ink-faint leading-relaxed">
              Elements are visual building blocks from KRADFILE. They don't say whether a part carries the meaning or the sound — see the
              sound hint, where one is known.
            </p>
          </Section>
        </div>

        <div className="space-y-4 min-w-0">
          <Section title="Your study">
            <StudyControls kind="kanji" refId={k.literal} cards={k.cards} notes={k.notes} onChange={reload} unavailable={unavailable} />
          </Section>

          {k.strokePaths && k.strokePaths.length > 0 && (
            <Section title="Stroke order">
              <StrokeOrder paths={k.strokePaths} />
              <p className="mt-2 text-[11px] text-ink-faint">KanjiVG (CC BY-SA 3.0)</p>
            </Section>
          )}

          {k.meaningHint && (
            <Section title="Meaning hint">
              <p className="text-sm">
                <span lang="ja" className="jp text-base">{k.meaningHint.part}</span> ({k.meaningHint.name}) is the meaning part
                {k.meaningHint.sound.length > 0 && <>, <span lang="ja" className="jp">{k.meaningHint.sound.join("・")}</span> the sound part</>}.
                {k.meaningHint.family.length > 0 && " Other kanji built the same way with this meaning part:"}
              </p>
              {k.meaningHint.family.length > 0 && (
                <div className="mt-2 grid grid-cols-5 gap-1.5">{k.meaningHint.family.map((x) => <KanjiTile key={x.literal} k={x} />)}</div>
              )}
              <p className="mt-2 text-[11px] text-ink-faint">
                A hint, not a rule: in kanji made of a sound part and a meaning part, the classical radical (KANJIDIC2) is usually the meaning part.
                Radical names: Unicode.
              </p>
            </Section>
          )}

          {k.soundHints.length > 0 && (
            <Section title="Sound hint">
              <div className="space-y-3">
                {k.soundHints.map((h) => (
                  <div key={h.component}>
                    <p className="text-sm">
                      Contains <Link to={`/kanji/${h.component}`} className="jp text-base hover:text-accent">{h.component}</Link>, which often hints the reading{" "}
                      <span className="jp text-reading">{h.readings.join("、")}</span>
                      {h.family.length > 0 && " — same sound in:"}
                    </p>
                    {h.family.length > 0 && (
                      <div className="mt-2 grid grid-cols-5 gap-1.5">{h.family.slice(0, 10).map((x) => <KanjiTile key={x.literal} k={x} />)}</div>
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-ink-faint">A hint, not a rule: many kanji with this part are read differently. Phonetic list: Kanjium (CC BY-SA 4.0).</p>
            </Section>
          )}

          {k.lookalikes.length > 0 && (
            <Section title="Easily confused with">
              <div className="grid grid-cols-5 gap-1.5">{k.lookalikes.slice(0, 10).map((x) => <KanjiTile key={x.literal} k={x} />)}</div>
              <p className="mt-2 text-[11px] text-ink-faint">Look-alikes: Kanjium (CC BY-SA 4.0).</p>
            </Section>
          )}

          {k.usedIn.length > 0 && (
            <Section title={`Contains ${k.literal}`}>
              <div className="grid grid-cols-5 gap-1.5">{k.usedIn.slice(0, 15).map((x) => <KanjiTile key={x.literal} k={x} />)}</div>
            </Section>
          )}
          {k.siblings.length > 0 && (
            <Section title="Shares elements with">
              <div className="grid grid-cols-5 gap-1.5">{k.siblings.slice(0, 15).map((x) => <KanjiTile key={x.literal} k={x} />)}</div>
            </Section>
          )}
          <p className="text-[11px] text-ink-faint">Sources: KANJIDIC2, KRADFILE, JMdict (EDRDG, CC BY-SA 4.0); KanjiVG; Kanjium.</p>
        </div>
      </div>
    </Page>
  );
}

// KANJIDIC notation: た.べる → た + faint べる.
function ReadingText({ r }: { r: string }) {
  const clean = r.replace(/-/g, "");
  const [stem, okurigana] = clean.split(".");
  return <>{stem}{okurigana && <span className="text-ink-faint">{okurigana}</span>}</>;
}

function ReadingGroup({ r }: { r: Reading }) {
  const special = r.type === "special";
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-2 mb-1">
        {special ? (
          <span className="text-sm font-medium">Special readings (whole-word)</span>
        ) : (
          <span lang="ja" className="jp text-lg text-reading"><ReadingText r={r.reading} /></span>
        )}
        <span className={cx(
          "text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded",
          r.type === "on" ? "bg-reading-soft text-reading" : r.type === "kun" ? "bg-line/60 text-ink-soft" : "bg-m-learning/15 text-ink-soft",
        )}>
          {r.type === "on" ? "on'yomi" : r.type === "kun" ? "kun'yomi" : "jukujikun / irregular"}
        </span>
        <span className="text-xs text-ink-faint">{r.wordCount} common word{r.wordCount === 1 ? "" : "s"}</span>
      </div>
      {special && <p className="text-[11px] text-ink-faint mb-1">The reading belongs to the whole word, not to {"this kanji"} alone.</p>}
      <div className="pl-3 border-l-2 border-line">
        {r.words.map((w) => <WordRow key={w.id} w={w} />)}
      </div>
    </div>
  );
}
