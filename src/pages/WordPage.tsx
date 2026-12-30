import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { saidAs } from "../lib/speech.ts";
import { useApi } from "../lib/api.ts";
import type { WordDetail } from "../lib/types.ts";
import { ErrorNote, Loading, MasteryBars, Page, Section } from "../components/ui.tsx";
import { StudyControls } from "../components/StudyControls.tsx";
import { Pitch, PlayButton, formatKanjiReading, readingInWord } from "../components/Pitch.tsx";
import { NativeAudio, WordVoice } from "../components/NativeAudio.tsx";
import type { Dimension } from "../../shared/model.ts";
import { tagLabel, wordType } from "../lib/wordType.ts";
import { LookalikeNote, MainForms, Tags } from "../components/WordType.tsx";

export function WordPage() {
  const { id = "" } = useParams();
  const { data: w, error, reload } = useApi<WordDetail>(`/words/${id}`);
  const { data: settings } = useApi<{ dictionaryProfile: Profile }>("/settings");
  const profile = settings?.dictionaryProfile ?? "assisted";
  const [showEnglish, setShowEnglish] = useState<boolean | null>(null);
  const english = showEnglish ?? profile !== "immersion";
  if (error) return <ErrorNote error={error} />;
  if (!w || String(w.id) !== id) return <Loading />;

  const { word } = w;
  const unavailable: Dimension[] = word.kanji.length ? [] : ["vocab_reading"];
  const examples = word.sense.flatMap((s) => s.examples ?? []);
  const type = wordType(w.headword, word.kana[0]?.text ?? w.headword, word.sense[0]?.partOfSpeech ?? []);

  return (
    <Page title={<span className="text-ink-soft font-normal text-base">Word</span>}>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-panel p-4">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span lang="ja" className="jp text-5xl">{w.headword}</span>
              <span lang="ja" className="jp text-2xl text-reading">{word.kana.map((k) => k.text).join("、")}</span>
              <WordVoice text={saidAs(word.kana[0]?.text ?? w.headword, word.sense[0]?.partOfSpeech)} audio={w.wordAudio} accent={w.pitch.find((p) => p.reading === word.kana[0]?.text)?.patterns[0]} className="self-center" />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
              {w.jlpt && <span className="rounded-full bg-reading-soft text-reading px-2 py-0.5" title="Jonathan Waller's JLPT list. No official JLPT word lists exist since 2010.">JLPT N{w.jlpt} · Waller list, unofficial</span>}
              {w.commonOnNoList && <span className="rounded-full bg-line/60 text-ink-soft px-2 py-0.5" title={`Not on the JLPT lists. On your word path it comes with the N${w.commonOnNoList.pathLevel} words, which are about as common.`}>Common, on no list · with the N{w.commonOnNoList.pathLevel} words on your path</span>}
              {w.freqRank && <span className="rounded-full bg-line/60 text-ink-soft px-2 py-0.5" title="Rank by frequency in Japanese Wikipedia (Kanjium)">frequency #{w.freqRank.toLocaleString()}</span>}
              {w.common && !w.commonOnNoList && <span className="rounded-full bg-m-mature/15 text-m-mature px-2 py-0.5" title="Has a JMdict priority marker">common</span>}
            </div>
            {w.pitch.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 items-end">
                {w.pitch.map((p) => <Pitch key={p.reading} reading={p.reading} patterns={p.patterns} />)}
                <span className="text-[10px] text-ink-faint">pitch accent · Kanjium</span>
              </div>
            )}
            {w.usuallyKana ? (
              <p className="jp mt-2 text-sm text-ink-soft">Usually written in kana. Kanji spelling (rare): {word.kanji.map((k) => k.text).join("、")}</p>
            ) : word.kanji.filter((k) => k.text !== w.headword).length > 0 && (
              <p className="jp mt-2 text-sm text-ink-soft">Other spellings: {word.kanji.filter((k) => k.text !== w.headword).map((k) => k.text + (k.tags.length ? ` (${k.tags.map(tagLabel).join(", ")})` : "")).join("、")}</p>
            )}
            {type && <LookalikeNote type={type} headword={w.headword} />}
            <Definitions w={w} profile={profile} />
            {type && <MainForms type={type} />}
          </div>

          {w.kanji.length > 0 && (
            <Section title="Kanji in this word">
              <ul className="space-y-2">
                {w.kanji.map((k) => {
                  const here = w.kanjiReadings.find((r) => r.kanji === k.literal);
                  const f = here && formatKanjiReading(here.reading);
                  return (
                    <li key={k.literal} className="flex items-center gap-3">
                      <Link to={`/kanji/${k.literal}`} className="jp text-3xl hover:text-accent">{k.literal}</Link>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm">{k.meanings.slice(0, 3).join(", ")}</div>
                        <div className="text-xs">
                          {f ? (
                            <><span className="text-ink-faint">read here as </span><span className="jp text-reading">{soundIn(f.text, word.kana[0]?.text ?? "").text}</span>
                              <span className="text-ink-faint"> ({f.type === "on" ? "on'yomi" : "kun'yomi"}{soundIn(f.text, word.kana[0]?.text ?? "").changed ? <>, sound change from <span className="jp">{f.text}</span></> : null})</span></>
                          ) : <span className="jp text-ink-faint">{[...k.on, ...k.kun].join("、")}</span>}
                        </div>
                      </div>
                      <MasteryBars mastery={k.mastery} kind="kanji" />
                    </li>
                  );
                })}
              </ul>
              {w.compositionNotes.map((n) => <p key={n} className="mt-3 text-sm rounded-md bg-m-learning/15 px-3 py-2">{n}</p>)}
              <p className="mt-3 text-[11px] text-ink-faint">
                Kanji meanings are a memory aid. A word's meaning comes from the dictionary entry above and is not always the sum of its parts.
              </p>
            </Section>
          )}

          {examples.length > 0 && (
            <Section title="Example sentences" right={
              <button onClick={() => setShowEnglish(!english)} className="text-xs text-ink-soft hover:text-ink">{english ? "Hide" : "Show"} English</button>
            }>
              <ul className="space-y-3">
                {examples.slice(0, 8).map((ex) => {
                  const jp = ex.sentences.find((s) => s.lang === "jpn")?.text ?? "";
                  const en = ex.sentences.find((s) => s.lang === "eng")?.text;
                  return (
                    <li key={ex.source.value}>
                      <p lang="ja" className="jp text-[17px]">{highlight(jp, ex.text)}{" "}
                        {w.exampleAudio[ex.source.value] ? <NativeAudio audio={w.exampleAudio[ex.source.value]} className="align-middle ml-1" /> : <PlayButton text={jp} className="align-middle ml-1" />}</p>
                      {english && en && <p className="text-sm text-ink-soft">{en}</p>}
                      <a className="text-[11px] text-ink-faint hover:text-ink" href={`https://tatoeba.org/en/sentences/show/${ex.source.value}`} target="_blank" rel="noreferrer">
                        Tatoeba #{ex.source.value}
                      </a>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-[11px] text-ink-faint">Sentences contributed to Tatoeba (CC BY 2.0 FR), linked to this sense by JMdict. Community-written: usually natural, not guaranteed.</p>
            </Section>
          )}
        </div>

        <div className="space-y-4">
          {w.recordedSentences.length > 0 && (
            <Section title="Hear it in real sentences" right={<Link to={`/speak?word=${w.id}`} className="text-xs text-ink-soft hover:text-ink">Practise saying them →</Link>}>
              <ul className="space-y-2.5">
                {w.recordedSentences.map((r) => (
                  <li key={r.id}>
                    <p lang="ja" className="jp text-[15px]">{highlight(r.jp, r.form)} <NativeAudio audio={r.audio} className="align-middle ml-1" /></p>
                    {english && r.en && <p className="text-xs text-ink-soft">{r.en}</p>}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] text-ink-faint">Native recordings from Tatoeba, streamed for personal study. Hover ▶ for the speaker.</p>
            </Section>
          )}
          <Section title="Your study">
            <StudyControls kind="vocab" refId={String(w.id)} cards={w.cards} notes={w.notes} onChange={reload} unavailable={unavailable} />
          </Section>
          <p className="text-[11px] text-ink-faint">
            Source: <a className="underline" href={w.source.url} target="_blank" rel="noreferrer">JMdict entry {w.source.entry}</a> (EDRDG, CC BY-SA 4.0).
          </p>
        </div>
      </div>
    </Page>
  );
}

function highlight(sentence: string, form: string) {
  const i = sentence.indexOf(form);
  if (!form || i < 0) return sentence;
  return <>{sentence.slice(0, i)}<mark className="bg-accent-soft text-ink rounded-sm">{form}</mark>{sentence.slice(i + form.length)}</>;
}

// The reading as heard in this word: さん in 火山 is pronounced ざん. Okurigana in "(...)" is ignored.
function soundIn(display: string, wordKana: string) {
  return readingInWord(display.replace(/\(.*\)$/, ""), wordKana);
}

type Profile = "assisted" | "monolingual" | "immersion";

// Dictionary profile (Settings): English-assisted shows JMdict first; Japanese-first shows the
// Japanese definitions first (the built-in Wiktionary ones, then imported Japanese dictionaries);
// immersion hides English until asked.
function Definitions({ w, profile }: { w: WordDetail; profile: Profile }) {
  const [reveal, setReveal] = useState(false);
  const japanese = w.userDefinitions.filter((d) => !d.language || d.language.startsWith("ja"));
  const other = w.userDefinitions.filter((d) => d.language && !d.language.startsWith("ja"));
  const englishSenses = (
    <ol className="space-y-2">
      {w.word.sense.map((s, i) => (
        <li key={i} className="flex gap-3">
          <span className="text-ink-faint tabular-nums text-sm w-4 shrink-0">{i + 1}</span>
          <div>
            <Tags className="block text-[11px] text-ink-faint" tags={[...s.partOfSpeech, ...s.misc, ...s.field, ...s.dialect]} />
            <div>{s.gloss.map((g) => g.text).join("; ")}</div>
            {s.info.length > 0 && <div className="text-xs text-ink-soft">{s.info.join("; ")}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
  const userDefs = (list: typeof japanese) => list.map((d, i) => (
    <div key={i} className="space-y-1">
      <div className="text-[11px] text-ink-faint">{d.dictionary}</div>
      {d.definitions.map((x, j) => <p key={j} lang="ja" className="jp whitespace-pre-line text-[15px]">{x}</p>)}
      {d.url && <a href={d.url} target="_blank" rel="noreferrer" className="block text-[10.5px] text-ink-faint underline">{d.credit}</a>}
    </div>
  ));
  if (profile === "assisted") {
    // The built-in Japanese definitions (Wiktionary) wait folded under the English; imported dictionaries show as before.
    const builtIn = japanese.filter((d) => d.dictionaryId === null);
    return (
      <div className="mt-4 space-y-4">
        {englishSenses}
        {builtIn.length > 0 && (
          <details>
            <summary className="text-xs text-ink-faint cursor-pointer">日本語の定義 (Japanese definitions)</summary>
            <div className="mt-2 space-y-4">{userDefs(builtIn)}</div>
          </details>
        )}
        {userDefs([...japanese.filter((d) => d.dictionaryId !== null), ...other])}
      </div>
    );
  }
  return (
    <div className="mt-4 space-y-4">
      {japanese.length ? userDefs(japanese) : (
        <p className="text-sm text-ink-soft">No Japanese definition for this word — <Link className="underline" to="/dictionaries">import a Japanese dictionary</Link> for more.</p>
      )}
      {profile === "monolingual" || reveal ? (
        <details open={profile === "monolingual" ? !japanese.length || reveal : true}>
          <summary className="text-xs text-ink-faint cursor-pointer">English (JMdict)</summary>
          <div className="mt-2">{englishSenses}</div>
        </details>
      ) : (
        <button onClick={() => setReveal(true)} className="text-xs text-ink-soft underline">Show English</button>
      )}
      {userDefs(other)}
    </div>
  );
}
