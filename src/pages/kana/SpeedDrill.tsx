// Timed reading drill (not SRS): kana appear one after another, type the romaji. A right answer moves
// on by itself; a wrong one shows the reading until Enter, Continue or a tap on the card. Every answer goes to practice_log ('kana').
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { Button, Section, cx } from "../../components/ui.tsx";
import { SaveDrill } from "../../components/SaveDrill.tsx";
import { ContinueButton, TapToContinue, hasKeyboard } from "../../components/Continue.tsx";
import {
  DRILL_LENGTHS, GROUPS, ROWS, couldContinue, describePicked, drillDeck, drillPool, drillQuery, comboRow, gridRow, kanaOf, lookalikeSets, parseDrill, togglePicked, type DrillSetup,
} from "../../components/kana/logic.ts";
import type { KanaProgress } from "../../components/kana/KanaExamples.tsx";
import { KANA, kanaAnswerOk, kanaInfo, type KanaGroup, type KanaScript } from "../../../shared/kana.ts";

interface Answer { kana: string; typed: string; correct: boolean; ms: number }

const GROUP_LABEL: Record<KanaGroup, string> = { basic: "Basic", voiced: "Voiced", combo: "Combinations", extended: "Extended" };

// The same kana in the other script, where it has one (シ ↔ し).
function inScript(kana: string[], script: KanaScript) {
  const want = kana.map((k) => kanaInfo(k)!);
  return KANA.filter((k) => k.script === script && k.kana !== "ー" && want.some((w) => w.group === k.group && w.row === k.row && w.romaji === k.romaji)).map((k) => k.kana);
}

export function SpeedDrill() {
  // The setup lives in the URL, so it is still there after going back and forward, and Save drill keeps it.
  const [params, setParams] = useSearchParams();
  const setup = parseDrill(params);
  const { script, groups, picked, count, ordered } = setup;
  const change = (c: Partial<DrillSetup>) => setParams(drillQuery({ ...setup, ...c }), { replace: true });
  const [queue, setQueue] = useState<string[] | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const { data: progress, reload } = useApi<KanaProgress>("/kana/progress");

  const pool = drillPool(setup);
  const weak = (progress?.weak ?? []).filter((w) => kanaInfo(w.kana)?.script === script);

  const start = (list: string[], n = count) => { setAnswers([]); setQueue(drillDeck(list, n, ordered)); };
  // Opened from Saved drills: start straight away, once (not again on coming back to this page).
  useEffect(() => { if (params.get("go")) { start(pool); change({}); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const scriptLabel = script === "hiragana" ? "Hiragana" : "Katakana";
  const what = picked.length ? describePicked(script, picked) : groups.map((g) => GROUP_LABEL[g].toLowerCase()).join(" + ");
  const save = (
    <SaveDrill name={`${scriptLabel} ${what}`} desc={`${scriptLabel} · ${what} · ${count} long · ${ordered ? "in order" : "shuffled"}`}
      path={`/kana/drill?${drillQuery(setup)}`} key={drillQuery(setup)} />
  );

  if (queue && answers.length < queue.length) {
    return <Run queue={queue} answers={answers} onAnswer={(a) => setAnswers((x) => [...x, a])} onStop={() => setQueue(queue.slice(0, answers.length))} />;
  }
  if (queue && answers.length) {
    return <Summary save={save} answers={answers} onAgain={() => start(queue, queue.length)} onMisses={(list) => start(list, Math.max(list.length * 2, 10))}
      onDone={() => { setQueue(null); void reload(); }} />;
  }

  const sets = lookalikeSets(script), everySet = [...new Set(sets.flat())];
  const pick = (list: string[], keep?: string[][]) => change({ picked: togglePicked(picked, list, keep) });
  const all = (list: string[]) => list.every((k) => picked.includes(k));
  const setGroup = (g: KanaGroup) => {
    const next = groups.includes(g) ? groups.filter((x) => x !== g) : GROUPS.filter((x) => x === g || groups.includes(x));
    if (next.length) change({ groups: next, picked: picked.filter((k) => next.includes(kanaInfo(k)!.group)) });
  };
  const setScript = (to: KanaScript) => {
    if (to !== script) change({ script: to, groups: groups.filter((g) => to === "katakana" || g !== "extended"), picked: inScript(picked, to) });
  };
  const chip = (on: boolean) => cx("rounded-md border jp", on ? "border-accent bg-accent-soft text-ink" : "border-line bg-panel hover:border-ink-faint");
  const kanaButton = (k: string) => (
    <button key={k} type="button" aria-pressed={picked.includes(k)} aria-label={`${k} ${kanaInfo(k)?.romaji}`} onClick={() => pick([k])}
      className={cx("h-10 min-w-0", [...k].length > 1 ? "text-base" : "text-xl", chip(picked.includes(k)))}><span lang="ja">{k}</span></button>
  );
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
      <Section title="Speed drill">
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">Kana appear one after another: type the reading in romaji. A right answer moves on by itself; {hasKeyboard() ? "Enter" : "Check"} submits. Not part of your review schedule.</p>
          <div className="flex rounded-md border border-line bg-paper p-0.5 w-fit">
            {(["hiragana", "katakana"] as const).map((s) => (
              <button key={s} onClick={() => setScript(s)} className={cx("px-3 h-8 rounded text-sm", script === s ? "bg-ink text-paper font-medium" : "text-ink-soft")}>
                {s === "hiragana" ? "Hiragana" : "Katakana"}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {GROUPS.filter((g) => script === "katakana" || g !== "extended").map((g) => (
              <label key={g} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={groups.includes(g)} disabled={groups.length === 1 && groups[0] === g} onChange={() => setGroup(g)} />{GROUP_LABEL[g]}
              </label>
            ))}
          </div>
          <div>
            <p className="text-xs text-ink-faint mb-1">Look-alikes: tap a set, or several</p>
            <div className="flex flex-wrap gap-1.5">
              {sets.map((set) => (
                <button key={set.join("")} type="button" aria-pressed={all(set)} onClick={() => pick(set, sets)} className={cx("h-9 px-2.5 text-lg", chip(all(set)))}>
                  <span lang="ja">{set.join("")}</span>
                </button>
              ))}
              <button type="button" aria-pressed={all(everySet)} onClick={() => pick(everySet)} className={cx("h-9 px-2.5 text-sm font-sans", chip(all(everySet)))}>All look-alikes</button>
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-2 mb-1 min-h-5">
              <p className="text-xs text-ink-faint">Or tap single kana. The letter in front picks the whole row. {picked.length ? <b className="font-medium text-ink">{picked.length} picked</b> : "None picked = all of them."}</p>
              {picked.length > 0 && <button type="button" onClick={() => change({ picked: [] })} className="ml-auto text-xs text-accent hover:underline shrink-0">Clear</button>}
            </div>
            <div className="space-y-3 max-w-md">
              {groups.map((g) => (g === "extended"
                ? <div key={g} className="grid grid-cols-6 gap-1">{kanaOf(script, [g]).map((k) => kanaButton(k.kana))}</div>
                : (
                  <div key={g} className={cx("grid gap-1", g === "combo" ? "grid-cols-[2.25rem_repeat(3,minmax(0,1fr))]" : "grid-cols-[2.25rem_repeat(5,minmax(0,1fr))]")}>
                    {ROWS[g].flatMap((row) => {
                      const cells = g === "combo" ? comboRow(script, row) : gridRow(script, g, row), list = cells.flatMap((c) => c?.kana ?? []);
                      return [
                        <button key={`row ${row}`} type="button" aria-pressed={all(list)} aria-label={`Whole row ${list.join(" ")}`} onClick={() => pick(list)}
                          className={cx("h-10 rounded-md border text-[11px] font-medium", all(list) ? "border-accent bg-accent text-white" : "border-line text-ink-faint hover:border-ink-faint hover:text-ink")}>
                          {row === "n'" ? "n" : row === "a" ? "∅" : row}
                        </button>,
                        ...cells.map((c, i) => (c ? kanaButton(c.kana) : <span key={`${row}${i}`} aria-hidden />)),
                      ];
                    })}
                  </div>
                )))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-soft">Order</span>
            {([[false, "Shuffled"], [true, "In order"]] as const).map(([v, label]) => (
              <button key={label} onClick={() => change({ ordered: v })} className={cx("h-8 px-3 rounded-md border text-sm", ordered === v ? "border-ink bg-ink text-paper" : "border-line bg-panel")}>{label}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-soft">Length</span>
            {DRILL_LENGTHS.map((n) => (
              <button key={n} onClick={() => change({ count: n })} className={cx("h-8 px-3 rounded-md border text-sm", count === n ? "border-ink bg-ink text-paper" : "border-line bg-panel")}>{n}</button>
            ))}
          </div>
          {/* Stays in reach while you pick further down the list. On phones the page is padded 11px more than the tab bar is tall. */}
          <div className="sticky z-10 -bottom-[11px] md:bottom-0 -mx-4 -mb-4 px-4 py-3 rounded-b-lg border-t border-line bg-panel flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button variant="primary" className="h-10 px-5" disabled={!pool.length} onClick={() => start(pool)}>
              Start · {pool.length} kana
            </Button>
            {save}
            {count >= pool.length * 2 && <span className="text-xs text-ink-faint">{count} long: each about {Math.round(count / pool.length)} times</span>}
          </div>
        </div>
      </Section>
      <Section title="Weak kana · 30 days">
        {weak.length ? (
          <>
            <ul className="grid grid-cols-3 gap-1.5 mb-3">
              {weak.map((w) => (
                <li key={w.kana} className="rounded-md border border-line px-2 py-1 text-center">
                  <span lang="ja" className="jp text-xl">{w.kana}</span>
                  <span className="block text-[10px] text-ink-faint tabular-nums">{w.correct}/{w.n} · {w.avgMs ? `${(w.avgMs / 1000).toFixed(1)}s` : "—"}</span>
                </li>
              ))}
            </ul>
            <Button onClick={() => start(weak.map((w) => w.kana), Math.max(weak.length * 2, 10))}>Drill these</Button>
          </>
        ) : <p className="text-sm text-ink-faint">Kana you miss or read slowly (over 2.5 s) show up here.</p>}
      </Section>
    </div>
  );
}

function Run({ queue, answers, onAnswer, onStop }: { queue: string[]; answers: Answer[]; onAnswer: (a: Answer) => void; onStop: () => void }) {
  const i = answers.length;
  const kana = queue[i];
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState<Answer | null>(null);
  const [flash, setFlash] = useState(false);
  const shownAt = useRef(Date.now());
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { shownAt.current = Date.now(); setTyped(""); input.current?.focus(); }, [i]);

  const record = (value: string, correct: boolean) => {
    const a = { kana, typed: value, correct, ms: Date.now() - shownAt.current };
    void api("/kana/log", { body: { drill: "kana", key: kana, correct, answer: value.slice(0, 64), expected: kanaInfo(kana)?.romaji, ms: a.ms } }).catch(() => {});
    return a;
  };
  const next = (a: Answer) => { setWrong(null); onAnswer(a); };

  const change = (v: string) => {
    if (wrong || flash) return;
    setTyped(v);
    if (kanaAnswerOk(kana, v) && !couldContinue(kana, v)) {
      const a = record(v, true);
      setFlash(true);
      setTimeout(() => { setFlash(false); next(a); }, 120);
    }
  };
  const submit = () => {
    if (wrong) return next(wrong);
    if (flash) return;
    const ok = kanaAnswerOk(kana, typed);
    const a = record(typed, ok);
    if (ok) next(a);
    else setWrong(a);
  };

  const done = answers.filter((a) => a.correct).length;
  return (
    <div className="max-w-md mx-auto text-center space-y-5 py-4">
      <div className="flex items-center justify-between text-xs text-ink-faint tabular-nums">
        <span>{i + 1} / {queue.length}</span>
        <span>{done} right</span>
        <button onClick={onStop} className="hover:text-ink">Stop</button>
      </div>
      <div className="h-1 rounded bg-line overflow-hidden"><div className="h-full bg-accent transition-all" style={{ width: `${(i / queue.length) * 100}%` }} /></div>
      <TapToContinue active={!!wrong} onContinue={submit}>
        <div lang="ja" className={cx("jp text-8xl md:text-9xl leading-none py-4 transition-colors", flash && "text-m-mature", wrong && "text-accent")}>{kana}</div>
      </TapToContinue>
      <input
          ref={input}
          value={typed}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }}
          enterKeyHint="next"
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          aria-label="Reading in romaji"
          placeholder="romaji"
          className={cx("w-full max-w-xs h-12 rounded-md border bg-panel text-center text-xl outline-none",
            wrong ? "border-accent" : flash ? "border-m-mature" : "border-line focus:border-ink-faint")}
      />
      {/* Kept editable after a miss: a read-only box closes the phone's keyboard, taking its Enter key with it. */}
      <div className="space-y-3">
        {wrong && (
          <TapToContinue active onContinue={submit}>
            <p className="text-sm">
              <span className="text-accent">{wrong.typed ? `“${wrong.typed}” — ` : ""}it's </span>
              <span className="text-xl font-semibold">{kanaInfo(kana)?.romaji}</span>
            </p>
          </TapToContinue>
        )}
        {wrong ? <ContinueButton onClick={submit} /> : <ContinueButton quiet label="Check" disabled={!typed.trim() || flash} onClick={submit} />}
      </div>
    </div>
  );
}

function Summary({ save, answers, onAgain, onMisses, onDone }: { save: ReactNode; answers: Answer[]; onAgain: () => void; onMisses: (list: string[]) => void; onDone: () => void }) {
  const right = answers.filter((a) => a.correct).length;
  const avg = answers.reduce((s, a) => s + a.ms, 0) / answers.length;
  // Per kana: misses first, then the slowest.
  const per = new Map<string, { n: number; miss: number; ms: number; typed: string[] }>();
  for (const a of answers) {
    const p = per.get(a.kana) ?? { n: 0, miss: 0, ms: 0, typed: [] };
    p.n++; p.ms += a.ms;
    if (!a.correct) { p.miss++; if (a.typed) p.typed.push(a.typed); }
    per.set(a.kana, p);
  }
  const weak = [...per.entries()].map(([kana, p]) => ({ kana, ...p, avg: p.ms / p.n }))
    .filter((p) => p.miss > 0 || p.avg > 2500)
    .sort((a, b) => b.miss - a.miss || b.avg - a.avg);
  return (
    <div className="max-w-lg mx-auto space-y-4">
      <Section title="Drill done">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div><p className="text-3xl font-semibold tabular-nums">{Math.round((right / answers.length) * 100)}%</p><p className="text-xs text-ink-faint">accuracy ({right}/{answers.length})</p></div>
          <div><p className="text-3xl font-semibold tabular-nums">{(avg / 1000).toFixed(1)}s</p><p className="text-xs text-ink-faint">average per kana</p></div>
          <div><p className="text-3xl font-semibold tabular-nums">{weak.length}</p><p className="text-xs text-ink-faint">to work on</p></div>
        </div>
      </Section>
      {weak.length > 0 && (
        <Section title="Missed or slow">
          <ul className="divide-y divide-line">
            {weak.map((w) => (
              <li key={w.kana} className="flex items-baseline gap-3 py-1.5 text-sm">
                <span lang="ja" className="jp text-2xl w-10">{w.kana}</span>
                <span className="font-medium w-12">{kanaInfo(w.kana)?.romaji}</span>
                <span className="text-ink-soft flex-1">{w.miss ? `missed ${w.miss}×${w.typed.length ? ` (typed ${w.typed.join(", ")})` : ""}` : "right"}</span>
                <span className="text-ink-faint tabular-nums">{(w.avg / 1000).toFixed(1)}s</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="flex flex-wrap gap-2">
        {weak.length > 0 && <Button variant="primary" onClick={() => onMisses(weak.map((w) => w.kana))}>Drill missed and slow</Button>}
        <Button onClick={onAgain}>Same drill again</Button>
        <Button variant="ghost" onClick={onDone}>New drill</Button>
        {save}
      </div>
    </div>
  );
}
