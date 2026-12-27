// Basics hub: a calm map of the foundations, with recent accuracy and weak spots per drill.
import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { useApi } from "../../lib/api.ts";
import { ErrorNote, Page, Section, cx } from "../../components/ui.tsx";
import type { practiceStats, KeyStat, Drill } from "../../../server/basics/log.ts";
import type { reference } from "../../../server/basics/reference.ts";
import type { KanaProgress } from "../../components/kana/KanaExamples.tsx";

type Stats = ReturnType<typeof practiceStats>;
type Reference = ReturnType<typeof reference>;

const pct = (x: number) => `${Math.round(x * 100)}%`;

// The drill URL that practises exactly these weak keys.
function practiseLink(drill: Drill, keys: string[]) {
  if (drill === "particle") return `/basics/particles?p=${encodeURIComponent(keys.join(","))}`;
  if (drill === "numbers") return `/basics/numbers?cats=${encodeURIComponent(keys.join(","))}`;
  if (drill === "sounds") return `/basics/sounds?kinds=${keys.join(",")}`;
  if (drill === "loanword") return "/basics/loanwords";
  if (drill === "verbpair") return `/basics/verbpairs?pairs=${encodeURIComponent(keys.join(","))}`;
  if (drill === "lookalike") return `/basics/lookalike?k=${encodeURIComponent(keys.join(","))}`;
  if (drill === "unscramble") return "/basics/unscramble";
  if (drill === "wordchoice") return `/basics/wordchoice?k=${encodeURIComponent(keys.join(","))}`;
  if (drill === "soundword") return `/basics/soundwords?k=${encodeURIComponent(keys.join(","))}`;
  if (drill === "writing") return "/writing";
  if (drill === "sayword") return "/speak/words";
  if (drill === "shadow") return "/speak/shadow";
  if (drill === "pitch") return "/speak/pitch";
  if (drill === "keigo") return `/basics/keigo?kinds=${[...new Set(keys.map((k) => k.split(":")[1]))].join(",")}`;
  const listen = keys.filter((k) => k.startsWith("listen:"));
  if (listen.length === keys.length) return `/basics/conjugation?mode=listen&forms=${listen.map((k) => k.slice(7)).join(",")}`;
  const typed = keys.filter((k) => !k.startsWith("listen:")).map((k) => k.split(":"));
  return `/basics/conjugation?forms=${[...new Set(typed.map(([f]) => f))].join(",")}&groups=${[...new Set(typed.map(([, g]) => g))].join(",")}`;
}

function DrillCard({ to, title, jp, children, stat, drill }: { to: string; title: string; jp: string; children: ReactNode; stat?: Stats["drills"][Drill]; drill: Drill }) {
  return (
    <section className="rounded-lg border border-line bg-panel p-4 flex flex-col gap-3 min-w-0">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">{title} <span className="jp text-sm font-normal text-ink-faint">{jp}</span></h2>
        {stat?.accuracy != null && <span className="text-xs text-ink-soft tabular-nums" title="Answers in the last 30 days">{pct(stat.accuracy)} of {stat.n} · 30d</span>}
      </header>
      <div className="text-sm text-ink-soft leading-relaxed">{children}</div>
      {stat && stat.weakest.length > 0 && <Weakest drill={drill} weakest={stat.weakest} />}
      <div className="mt-auto flex gap-2">
        <Link to={to} className="inline-flex items-center h-8 px-3 rounded-md bg-accent text-white text-sm font-medium hover:brightness-110">Practise</Link>
        {stat && stat.weakest.length > 0 && (
          <Link to={practiseLink(drill, stat.weakest.map((w) => w.key))} className="inline-flex items-center h-8 px-3 rounded-md border border-line text-sm hover:bg-paper">Practise these</Link>
        )}
      </div>
    </section>
  );
}

function Weakest({ drill, weakest }: { drill: Drill; weakest: KeyStat[] }) {
  return (
    <div className="text-xs">
      <span className="text-ink-faint">Weakest: </span>
      {weakest.map((w, i) => (
        <span key={w.key}>
          {i > 0 && <span className="text-ink-faint"> · </span>}
          <span className={cx(["particle", "lookalike", "writing", "verbpair", "loanword", "wordchoice", "soundword", "sayword", "shadow", "pitch"].includes(drill) && "jp")}>{w.label}</span> <span className="tabular-nums text-accent">{pct(w.accuracy)}</span>
        </span>
      ))}
    </div>
  );
}

function LinkCard({ to, title, jp, children }: { to: string; title: string; jp: string; children: ReactNode }) {
  return (
    <Link to={to} className="rounded-lg border border-line bg-panel p-4 flex flex-col gap-2 hover:border-ink-faint min-w-0">
      <h2 className="font-semibold">{title} <span className="jp text-sm font-normal text-ink-faint">{jp}</span></h2>
      <div className="text-sm text-ink-soft leading-relaxed flex-1">{children}</div>
      <span className="text-xs text-accent">Open →</span>
    </Link>
  );
}

export function BasicsHub() {
  const { data: stats, error } = useApi<Stats>("/basics/stats");
  const { data: ref } = useApi<Reference>("/basics/reference");
  const { data: kana } = useApi<KanaProgress>("/kana/progress");
  const d = stats?.drills;
  return (
    <Page title={<>Basics <span className="jp text-base font-normal text-ink-faint">基礎</span></>}>
      <p className="text-sm text-ink-soft mb-4 max-w-2xl">
        The pieces everything else is built on. Drills here are generated fresh each time from rules and real sentences, so they
        don't add review cards; accuracy covers the last 30 days.
      </p>
      <ErrorNote error={error} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <LinkCard to="/kana" title="Hiragana & Katakana" jp="仮名">
          The two syllabaries. Everything else assumes you can read them without thinking — katakana words included.
          {kana && (
            <span className="mt-2 grid grid-cols-2 gap-2 text-xs">
              {(["hiragana", "katakana"] as const).map((script) => {
                const gs = kana.groups.filter((g) => g.script === script);
                const total = gs.reduce((n, g) => n + g.total, 0);
                const learned = gs.reduce((n, g) => n + g.learned, 0);
                const studying = gs.reduce((n, g) => n + g.studying, 0);
                return (
                  <span key={script} className="block">
                    <span className="capitalize text-ink">{script}</span>{" "}
                    <span className="tabular-nums">{learned}/{total}</span> learned{studying > learned ? `, ${studying - learned} in progress` : ""}
                    <span className="mt-1 flex h-1.5 rounded-full overflow-hidden bg-line">
                      <span style={{ width: `${(learned / Math.max(total, 1)) * 100}%`, background: "var(--color-m-mature)" }} />
                      <span style={{ width: `${((studying - learned) / Math.max(total, 1)) * 100}%`, background: "var(--color-m-learning)" }} />
                    </span>
                  </span>
                );
              })}
            </span>
          )}
        </LinkCard>
        <DrillCard to="/basics/particles" title="Particles" jp="助詞" drill="particle" stat={d?.particle}>
          Fill the blank in real Tatoeba sentences, many with a native recording. は・が・を・に・で・へ・と・も・の・から・まで・より・や・か.
        </DrillCard>
        <DrillCard to="/basics/conjugation" title="Conjugation" jp="活用" drill="conjugation" stat={d?.conjugation}>
          Verbs and adjectives: ます, て, た, ない, then potential, volitional, ば, passive and causative. Type the form, or listen and name it.
        </DrillCard>
        <DrillCard to="/basics/numbers" title="Numbers & time" jp="数・日付・時間" drill="numbers" stat={d?.numbers}>
          Numbers to 9,999万, dates, clock times and counters, with every sound change (さんびゃく, ろっぽん, ついたち, はつか). Listen, read or type.
        </DrillCard>
        <DrillCard to="/basics/keigo" title="Keigo" jp="敬語" drill="keigo" stat={d?.keigo}>
          Honorific (尊敬語) and humble (謙譲語) verbs: いらっしゃる・召し上がる・参る・申す・拝見する, お〜になる and お〜する.
          In a sentence, decide which one from who is doing it.
        </DrillCard>
        <DrillCard to="/basics/sounds" title="Sound pairs" jp="聞き分け" drill="sounds" stat={d?.sounds}>
          Hear one of two real words that differ by a single sound and pick it: long vowels (おばさん・おばあさん), small っ (きて・きって),
          small ゃゅょ (びょういん・びよういん) and voicing (てんき・でんき).
        </DrillCard>
        <DrillCard to="/basics/loanwords" title="Loanwords" jp="外来語" drill="loanword" stat={d?.loanword}>
          A katakana word; pick or type the English behind it (コンピューター → computer). Most common first.
        </DrillCard>
        <DrillCard to="/basics/verbpairs" title="Verb pairs" jp="自動詞・他動詞" drill="verbpair" stat={d?.verbpair}>
          開く or 開ける? 消える or 消す? Pick the one a real sentence uses, in its form. ドアが開いた vs ドアを開けた.
        </DrillCard>
        <DrillCard to="/basics/lookalike" title="Look-alike kanji" jp="似ている漢字" drill="lookalike" stat={d?.lookalike}>
          待・持・特・時: pick the right kanji for a word, or guess a kanji's meaning from its parts. Every answer shows each kanji's
          meaning part and sound part, so radicals become how you tell them apart.
        </DrillCard>
        <DrillCard to="/basics/unscramble" title="Unscramble" jp="並べ替え" drill="unscramble" stat={d?.unscramble}>
          A real sentence in pieces (友達と · 映画を · 見に · 行きました); put them in order. Sentences with your words first.
        </DrillCard>
        <DrillCard to="/basics/wordchoice" title="Word choice" jp="コロケーション・類義語" drill="wordchoice" stat={d?.wordchoice}>
          Which word goes with which: シャワーを浴びる, 傘をさす, 電話をかける. And words that mean nearly the same: 知る or 分かる?
          Every answer says what the others are for.
        </DrillCard>
        <DrillCard to="/basics/soundwords" title="Sound words" jp="擬音語・擬態語" drill="soundword" stat={d?.soundword}>
          ワクワク, ペコペコ, ザーザー: words that sound like what they describe. Pick the one that fits the scene, from easy to hard.
        </DrillCard>
        <DrillCard to="/writing" title="Writing" jp="書く" drill="writing" stat={d?.writing}>
          Write kana and your kanji stroke by stroke with your finger or mouse; each stroke's order and direction is checked.
          Trace, write with hints, or from memory.
        </DrillCard>
        <DrillCard to="/speak/words" title="Say the word" jp="発音" drill="sayword" stat={d?.sayword}>
          A word you study in Japanese or English; say it out loud and speech recognition checks it by reading. Weak and due words first.
        </DrillCard>
        <DrillCard to="/speak/shadow" title="Shadowing" jp="シャドーイング" drill="shadow" stat={d?.shadow}>
          Listen to a word or short sentence, say it the same way, and compare pitch charts: native recordings where there are some,
          otherwise a synthetic voice.
        </DrillCard>
        <DrillCard to="/speak/pitch" title="Pitch accent" jp="アクセント" drill="pitch" stat={d?.pitch}>
          Say a word with が and see whether your pitch drops where it should: flat (heiban), first mora (atamadaka), middle (nakadaka) or onto the particle (odaka).
        </DrillCard>
        <LinkCard to="/grammar?level=5" title="Core N5 grammar" jp="文法">
          The patterns these drills lean on — each with real example sentences.
        </LinkCard>
        <LinkCard to="/" title="First words" jp="単語">
          Your word path on Today: N5 words, most frequent first, with their kanji introduced just before.
        </LinkCard>
      </div>

      {ref && (
        <Section title={<>こそあど words <span className="normal-case font-normal">· this / that / that over there / which</span></>} className="mt-4">
          <div className="overflow-x-auto -mx-4 px-4">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="text-left text-[11px] text-ink-faint">
                  <th className="font-medium pb-2 pr-2 w-28"></th>
                  {ref.columns.map((c) => <th key={c.suffix} className="font-medium pb-2 pr-2">{c.en}</th>)}
                </tr>
              </thead>
              <tbody>
                {ref.rows.map((r) => (
                  <tr key={r.prefix} className="border-t border-line">
                    <td className="py-2 pr-2 text-[11px] text-ink-faint"><span className="jp text-sm text-ink mr-1">{r.prefix}</span>{r.en}</td>
                    {r.words.map((w) => (
                      <td key={w.text} className="py-2 pr-2 whitespace-nowrap">
                        {w.id ? <Link to={`/word/${w.id}`} className="jp text-lg hover:text-accent" title={w.gloss ?? ""}>{w.text}</Link> : <span className="jp text-lg">{w.text}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="mt-4 mb-2 text-[11px] uppercase tracking-wide text-ink-faint">Question words</h3>
          <ul className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1.5">
            {ref.questions.map((w) => (
              <li key={w.text} className="flex items-baseline gap-2 min-w-0">
                {w.id ? <Link to={`/word/${w.id}`} className="jp text-lg hover:text-accent shrink-0">{w.text}</Link> : <span className="jp text-lg">{w.text}</span>}
                <span className="text-xs text-ink-soft truncate">{w.gloss}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-ink-faint">Meanings from JMdict. Tap a word for its page, readings and example sentences.</p>
        </Section>
      )}
    </Page>
  );
}
