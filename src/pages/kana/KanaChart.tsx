import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { speak } from "../../lib/speech.ts";
import { Button, ErrorNote, Loading, MASTERY_LABEL, MasteryDot, Section, cx } from "../../components/ui.tsx";
import { PlayButton } from "../../components/Pitch.tsx";
import { HearInWord } from "../../components/kana/HeardWord.tsx";
import { KanaRows } from "../../components/kana/KanaRows.tsx";
import { KanaExamples, type KanaProgress } from "../../components/kana/KanaExamples.tsx";
import {
  BASIC_ROWS, COMBO_ROWS, GROUPS, VOICED_ROWS, comboRow, describePicked, drillQuery, gridRow, kanaOf, lookalikesOf, readPicked, togglePicked,
} from "../../components/kana/logic.ts";
import { KANA, NO_LISTENING, SOUNDS_LIKE, kanaInfo, type Kana, type KanaGroup, type KanaScript } from "../../../shared/kana.ts";

const GROUP_LABEL: Record<KanaGroup, string> = { basic: "Basic", voiced: "Voiced (゛゜)", combo: "Combinations", extended: "Extended katakana" };
const GROUP_NOUN: Record<KanaGroup, string> = { basic: "basic", voiced: "voiced", combo: "combination", extended: "extended" };

export function KanaChart() {
  const [params, setParams] = useSearchParams();
  const script: KanaScript = params.get("script") === "katakana" ? "katakana" : "hiragana";
  const [hideRomaji, setHideRomaji] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Kana picked to drill or study together, kept in the URL so they're still picked on coming back.
  // While picking, tapping a kana adds or removes it; otherwise it opens its details.
  const picked = readPicked(params, script);
  const [wantPick, setWantPick] = useState(false);
  const picking = wantPick || picked.length > 0;
  const setPicked = (list: string[]) => setParams({ ...(script === "katakana" ? { script } : {}), ...(list.length ? { kana: list.join("") } : {}) }, { replace: true });
  const { data: progress, error, reload } = useApi<KanaProgress>("/kana/progress");

  const study = async (list: Kana[], label: string) => {
    const readingOnly = list.map((k) => k.kana).filter((k) => NO_LISTENING.includes(k));
    setBusy(true);
    try {
      const r = await api<{ added: number; total: number }>("/kana/study", { body: { kana: list.map((k) => k.kana) } });
      setNote(r.added
        ? `Added ${label}: ${r.added} kana, each with a reading and a listening card${readingOnly.length ? ` (${readingOnly.join(" ")}: reading only)` : ""}. New cards arrive with your daily new-card allowance.`
        : `Already studying ${label}.`);
      await reload();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const pick = (k: Kana) => {
    speak(k.kana);
    if (!picking) setSelected(k.kana);
    else if (k.kana !== "ー") { setWantPick(true); setPicked(togglePicked(picked, [k.kana])); }
  };
  const studying = (list: Kana[]) => list.every((k) => progress?.kana[k.kana]?.reading);
  const groups: KanaGroup[] = script === "hiragana" ? ["basic", "voiced", "combo"] : ["basic", "voiced", "combo", "extended"];
  const twins = NO_LISTENING.filter((k) => kanaInfo(k)!.script === script);
  const scriptName = script === "hiragana" ? "hiragana" : "katakana";

  const cell = (k: Kana | null, i: number) => {
    if (!k) return <div key={i} aria-hidden />;
    const p = progress?.kana[k.kana];
    return (
      <button
        key={k.kana}
        onClick={() => pick(k)}
        aria-label={`${k.kana} ${k.romaji}`}
        aria-pressed={picking ? picked.includes(k.kana) : undefined}
        className={cx(
          "relative flex flex-col items-center justify-center rounded-md border h-16 md:h-[4.5rem] pt-2.5 bg-panel min-w-0",
          picked.includes(k.kana) ? "border-accent !bg-accent-soft" : !picking && selected === k.kana ? "border-accent ring-1 ring-accent" : "border-line hover:border-ink-faint",
        )}
      >
        <span lang="ja" className={cx("jp leading-none whitespace-nowrap", [...k.kana].length > 1 ? "text-xl md:text-2xl" : "text-[26px] md:text-3xl")}>{k.kana}</span>
        <span className={cx("text-[11px] mt-1 text-ink-faint h-3.5", hideRomaji && "invisible")}>{k.romaji === "-" ? "long" : k.romaji}</span>
        {k.kana !== "ー" && (
          <span className="absolute top-1 right-1 flex gap-0.5">
            <MasteryDot m={p?.reading} title={`Reading: ${MASTERY_LABEL[p?.reading ?? "none"]}`} />
            {!progress?.unasked.includes(k.kana) && <MasteryDot m={p?.listening} title={`Listening: ${MASTERY_LABEL[p?.listening ?? "none"]}`} />}
          </span>
        )}
      </button>
    );
  };

  const rowLabel = (group: KanaGroup, r: string) => {
    const list = kanaOf(script, [group], [r]).map((k) => k.kana), on = list.every((k) => picked.includes(k));
    return (
      <button type="button" aria-pressed={on} aria-label={`Whole row ${list.join(" ")}`} title={on ? "Unselect this row" : "Select this row (pick several to drill or study together)"}
        onClick={() => { setWantPick(true); setSelected(null); setPicked(togglePicked(picked, list)); }}
        className={cx("self-center h-8 rounded-md border text-[11px] font-medium", on ? "border-accent bg-accent text-paper" : "border-line text-ink-faint hover:border-ink-faint hover:text-ink")}>
        {r === "n'" ? "n" : r === "a" ? "∅" : r}
      </button>
    );
  };
  const pickedKana = picked.map((k) => kanaInfo(k)!);
  const pickedText = picked.length <= 24 ? picked.join(" ") : describePicked(script, picked);

  const section = (group: KanaGroup) => {
    const list = kanaOf(script, [group]);
    const g = progress?.groups.find((x) => x.script === script && x.group === group);
    const label = `${GROUP_NOUN[group]} ${scriptName}`;
    return (
      <Section
        key={group}
        title={GROUP_LABEL[group]}
        right={
          <div className="flex items-center gap-2">
            {g && <span className="text-[11px] text-ink-faint tabular-nums">{g.learned}/{g.total} learned</span>}
            <Button className="h-7 text-xs" disabled={busy || studying(list)} onClick={() => void study(list, `all ${label}`)}>
              {studying(list) ? "Studying all" : <>Study all<span className="hidden sm:inline">{group === "extended" ? " extended" : ` ${label}`}</span></>}
            </Button>
          </div>
        }
      >
        {group === "combo" ? (
          <div className="grid grid-cols-[2rem_repeat(3,minmax(0,1fr))] gap-1.5 max-w-sm">
            <KanaRows rows={COMBO_ROWS} cellsOf={(r) => comboRow(script, r)} label={(r) => rowLabel(group, r)} cell={cell} />
          </div>
        ) : group === "extended" ? (
          <>
            <div className="grid grid-cols-4 sm:grid-cols-6 xl:grid-cols-7 gap-1.5">{KANA.filter((k) => k.group === "extended").map(cell)}</div>
            <p className="text-xs text-ink-faint mt-3">
              <span className="jp">ー</span> lengthens the vowel before it: <span className="jp">コーヒー</span> kōhī (type koohii or ko-hi-).
              Small <span className="jp">ッ</span> doubles the next consonant: <span className="jp">カップ</span> kappu.
            </p>
          </>
        ) : (
          <div className="grid grid-cols-[2rem_repeat(5,minmax(0,1fr))] gap-1.5 max-w-lg">
            <KanaRows rows={group === "basic" ? BASIC_ROWS : VOICED_ROWS} cellsOf={(r) => gridRow(script, group, r)} label={(r) => rowLabel(group, r)} cell={cell} />
          </div>
        )}
      </Section>
    );
  };

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-4">
      <div className="space-y-4 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-line bg-panel p-0.5">
            {(["hiragana", "katakana"] as const).map((s) => (
              <button key={s} onClick={() => { setParams(s === "katakana" ? { script: s } : {}); setSelected(null); setWantPick(false); }}
                className={cx("px-3 h-8 rounded text-sm", script === s ? "bg-ink text-paper font-medium" : "text-ink-soft hover:bg-paper")}>
                {s === "hiragana" ? "Hiragana ひらがな" : "Katakana カタカナ"}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-sm text-ink-soft ml-1">
            <input type="checkbox" checked={hideRomaji} onChange={(e) => setHideRomaji(e.target.checked)} /> Hide romaji
          </label>
          <Button aria-pressed={picking} className={cx(picking && "border-accent")} onClick={() => { setSelected(null); if (picking) { setPicked([]); setWantPick(false); } else setWantPick(true); }}>
            {picking ? "Stop picking" : "Pick kana to drill"}
          </Button>
          <Button className="ml-auto" disabled={busy || !progress || studying(kanaOf(script, groups))}
            onClick={() => void study(kanaOf(script, groups), `all ${scriptName}`)}>
            Study all {scriptName}
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <Link to={`/review?lesson=${script}`}
            className="flex-1 flex items-center justify-between gap-3 rounded-lg bg-accent text-white px-4 py-3 hover:brightness-110">
            <span>
              <span className="block font-semibold">Study {scriptName} now</span>
              <span className="block text-[13px] text-white/85">Reviews the {scriptName} that's due, then teaches you the next row. Go as often as you like.</span>
            </span>
            <span aria-hidden="true" className="text-xl">→</span>
          </Link>
          <Link to={`/review?mode=known&kind=${script}`} title="Doesn't change when cards are due"
            className="sm:w-48 flex flex-col justify-center rounded-lg border border-line bg-panel px-4 py-3 hover:bg-paper">
            <span className="block font-semibold text-sm">Practise what I know</span>
            <span className="block text-[12px] text-ink-soft">{script === "hiragana" ? "Hiragana" : "Katakana"} you've learned, any time</span>
          </Link>
        </div>

        <div className="rounded-lg border border-line bg-panel px-4 py-3 text-sm text-ink-soft space-y-1.5">
          <p>
            <b className="font-medium text-ink">Study</b> adds kana to Review (spaced repetition): after you answer a card it leaves Review
            until it's due again, minutes to days later. <b className="font-medium text-ink">Drill</b> practises any kana right now, as often as
            you like, without touching that schedule: press <b className="font-medium text-ink">Pick kana to drill</b> and tap them, or tap the letters
            beside the rows for whole rows.
          </p>
          <p>
            Suggested order: hiragana basic → voiced → combinations, then katakana the same way, then extended katakana.
            Each kana gets a <b className="font-medium text-ink">reading</b> card (see it, type the romaji) and a{" "}
            <b className="font-medium text-ink">listening</b> card (hear it, pick the kana) once you have read it once.
            {" "}<span lang="ja" className="jp">{twins.join(", ")}</span> only get a reading card: they sound the same as{" "}
            <span lang="ja" className="jp">{twins.map((k) => SOUNDS_LIKE[k]).join(", ")}</span>.
          </p>
          <p className="text-xs">
            Look-alikes are mixed into practice on purpose: <span className="jp">シ/ツ, ソ/ン, ク/ケ/タ, ぬ/め, わ/れ/ね</span> appear as each other's
            options in listening cards. Tap a kana to hear it (synthetic voice) and see common words with it.
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-faint">
            <span>Dots: reading · listening</span>
            {(["new", "learning", "young", "mature"] as const).map((m) => <span key={m} className="inline-flex items-center gap-1"><MasteryDot m={m} />{MASTERY_LABEL[m]}</span>)}
          </p>
          {note && <p className="text-xs text-ink">{note} <Link to="/review" className="text-accent hover:underline">Review now →</Link></p>}
        </div>

        {picking && (
          <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-accent bg-panel px-3 py-2 shadow-sm">
            <span className="text-sm min-w-0">
              {picked.length ? <>{picked.length} kana: <span lang="ja" className="jp">{pickedText}</span></> : "Tap kana, or the letter beside a row."}
            </span>
            <span className="ml-auto flex flex-wrap gap-1.5">
              {picked.length > 0 && (
                <>
                  <Link to={`/kana/drill?${drillQuery({ script, groups: GROUPS.filter((g) => pickedKana.some((k) => k.group === g)), picked, count: 20, ordered: false })}`}>
                    <Button variant="primary" className="h-8 text-xs">Drill these</Button>
                  </Link>
                  <Button className="h-8 text-xs" disabled={busy || studying(pickedKana)} onClick={() => void study(pickedKana, `${picked.length} kana`)}>
                    {studying(pickedKana) ? "All in Review" : "Add to Review"}
                  </Button>
                </>
              )}
              <Button variant="ghost" className="h-8 text-xs" onClick={() => { setPicked([]); setWantPick(false); }}>{picked.length ? "Clear" : "Cancel"}</Button>
            </span>
          </div>
        )}
        <ErrorNote error={error} />
        {!progress && !error ? <Loading /> : groups.map(section)}
      </div>

      {selected && !picking && (
        <Detail kana={selected} progress={progress} busy={busy} onClose={() => setSelected(null)}
          onStudy={(list, label) => void study(list, label)} hideRomaji={hideRomaji} />
      )}
    </div>
  );
}

function Detail({ kana, progress, busy, onClose, onStudy, hideRomaji }: {
  kana: string; progress: KanaProgress | null; busy: boolean; onClose: () => void; onStudy: (list: Kana[], label: string) => void; hideRomaji: boolean;
}) {
  const k = kanaInfo(kana)!;
  const p = progress?.kana[kana];
  const row = kanaOf(k.script, [k.group], [k.row]);
  const alike = lookalikesOf(kana);
  const [show, setShow] = useState(false);
  const romaji = k.romaji === "-" ? "long vowel mark" : k.romaji;
  return (
    <aside className="fixed inset-x-0 bottom-14 z-30 max-h-[55vh] overflow-y-auto border-t border-line bg-panel p-4 shadow-lg
      md:bottom-4 md:left-auto md:right-4 md:w-80 md:rounded-lg md:border
      lg:static lg:w-auto lg:max-h-none lg:shadow-none lg:sticky lg:top-4 lg:self-start">
      <div className="flex items-start gap-3">
        <span lang="ja" className="jp text-6xl leading-none">{kana}</span>
        <div className="min-w-0 flex-1">
          {hideRomaji && !show
            ? <button className="text-sm text-ink-faint underline" onClick={() => setShow(true)}>Show reading</button>
            : <p className="text-2xl font-semibold">{romaji}</p>}
          {(!hideRomaji || show) && k.alt.filter((a) => /^[a-z']+$/.test(a)).length > 0 && (
            <p className="text-xs text-ink-faint">also {k.alt.filter((a) => /^[a-z']+$/.test(a)).join(", ")}</p>
          )}
          <div className="mt-1"><PlayButton text={kana === "ー" ? "コーヒー" : kana} /></div>
        </div>
        <button onClick={onClose} aria-label="Close" className="text-ink-faint hover:text-ink">✕</button>
      </div>
      {kana !== "ー" && (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          <dt className="text-ink-faint">Reading</dt><dd className="flex items-center gap-1.5"><MasteryDot m={p?.reading} />{MASTERY_LABEL[p?.reading ?? "none"]}</dd>
          <dt className="text-ink-faint">Listening</dt>{progress?.unasked.includes(kana)
            ? <dd className="text-ink-faint">Not asked{SOUNDS_LIKE[kana] && <>: same sound as <span lang="ja" className="jp">{SOUNDS_LIKE[kana]}</span></>}</dd>
            : <dd className="flex items-center gap-1.5"><MasteryDot m={p?.listening} />{MASTERY_LABEL[p?.listening ?? "none"]}</dd>}
          <dt className="text-ink-faint">Drill (30 days)</dt>
          <dd>{p?.drill ? `${p.drill.correct}/${p.drill.n} right${p.drill.avgMs ? ` · ${(p.drill.avgMs / 1000).toFixed(1)} s` : ""}` : "—"}</dd>
        </dl>
      )}
      {alike.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span>Don&apos;t confuse with <span lang="ja" className="jp text-lg">{alike.slice(1).join(" ")}</span></span>
          <Link to={`/kana/drill?${drillQuery({ script: k.script, groups: ["basic"], picked: alike, count: 20, ordered: false })}`}>
            <Button className="h-7 text-xs">Drill look-alikes</Button>
          </Link>
        </div>
      )}
      <HearInWord key={kana} kana={kana} className="mt-4" />
      <h3 className="mt-4 mb-1 text-[11px] uppercase tracking-wide text-ink-faint">Common words</h3>
      <KanaExamples kana={kana} limit={3} />
      {kana !== "ー" && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button className="h-7 text-xs" disabled={busy || !!p?.reading} onClick={() => onStudy([k], kana)}>{p?.reading ? "Studying" : "Study this kana"}</Button>
          {row.length > 1 && (
            <Button className="h-7 text-xs" variant="primary" disabled={busy || row.every((x) => progress?.kana[x.kana]?.reading)}
              onClick={() => onStudy(row, `row ${row.map((x) => x.kana).join("")}`)}>
              Study this row <span lang="ja" className="jp">{row.map((x) => x.kana).join("")}</span>
            </Button>
          )}
          <Link to={`/kana/drill?script=${k.script}&groups=${k.group}&rows=${encodeURIComponent(k.row)}`}>
            <Button className="h-7 text-xs" variant="ghost">Drill this row</Button>
          </Link>
        </div>
      )}
    </aside>
  );
}
