// Official practice workbook papers: the booklet and audio come from jlpt.jp (opened, not copied);
// you mark your answers on this sheet while the paper's timer runs.
import { useEffect, useState } from "react";
import { api } from "../../lib/api.ts";
import { Button, ErrorNote, cx } from "../../components/ui.tsx";
import { clock, type ClientQuestion, type TestView } from "./shared.tsx";

export interface OfficialView {
  set: string; jp: string; label: string; index: string;
  files: { jp: string; url: string; archive: string }[];
  papers: { key: string; jp: string; label: string; minutes: number; listening: boolean;
    booklets: { jp: string; url: string; archive: string }[]; audio: { mondai: number; url: string; archive: string }[] }[];
}

function Source({ jp, url, archive }: { jp: string; url: string; archive: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <a className="underline" href={url} target="_blank" rel="noreferrer">{jp} (jlpt.jp)</a>
      <a className="text-[11px] text-ink-faint underline" href={archive} target="_blank" rel="noreferrer" title="Copy at the Internet Archive, for when jlpt.jp is down">archived copy</a>
    </span>
  );
}

export function AnswerSheet({ test, paperKey, deadline, questions, onEnd }: {
  test: TestView & { official?: OfficialView }; paperKey: string; deadline: number | null; questions: ClientQuestion[]; onEnd: () => Promise<void>;
}) {
  const paper = test.official!.papers.find((p) => p.key === paperKey)!;
  const [qs, setQs] = useState(questions);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [archiveAudio, setArchiveAudio] = useState(false);
  const remaining = deadline ? deadline - now : null;

  const end = async () => { if (ending) return; setEnding(true); try { await onEnd(); } catch (e) { setError((e as Error).message); setEnding(false); } };
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => { if (remaining != null && remaining <= 0) void end(); }, [remaining]); // eslint-disable-line react-hooks/exhaustive-deps

  const mark = async (q: ClientQuestion, choice: number) => {
    setQs((xs) => xs.map((x) => (x.id === q.id ? { ...x, chosen: choice } : x)));
    try { await api(`/jlpt/tests/${test.id}/answer`, { body: { questionId: q.id, choice } }); setError(null); }
    catch (e) { setError((e as Error).message); }
  };
  const groups = [...new Set(qs.map((q) => q.typeJp))].map((g) => ({ g, items: qs.filter((q) => q.typeJp === g) }));
  const answered = qs.filter((q) => q.chosen != null).length;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-4 md:py-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm">
          <span className="font-semibold">N{test.level}</span> · <span lang="ja" className="jp">{paper.jp}</span>
          <span className="text-ink-faint text-[12px] ml-2">{answered} / {qs.length} marked</span>
        </div>
        {remaining != null && (
          <span className={cx("tabular-nums text-sm font-medium rounded-md px-2 py-0.5 border", remaining < 60_000 ? "border-accent text-accent" : "border-line")}>{clock(remaining)}</span>
        )}
      </div>

      <div className="rounded-lg border border-line bg-panel p-4 space-y-2">
        <p lang="ja" className="jp text-sm">{test.official!.jp}</p>
        <p className="text-[12px] text-ink-soft">
          Open the question booklet{paper.listening ? " and play each 問題's audio once, in order" : ""}, then mark your answers below.
          These are real JLPT questions published by the Japan Foundation and JEES; Japanese HQ only opens them from jlpt.jp for your own study.
        </p>
        <div className="flex flex-wrap gap-x-5 gap-y-1">{paper.booklets.map((b) => <Source key={b.url} {...b} />)}</div>
        {paper.listening && (
          <div className="space-y-1.5 pt-1">
            {paper.audio.map((a) => (
              <div key={a.mondai} className="flex flex-wrap items-center gap-2">
                <span lang="ja" className="jp text-sm w-14">問題{a.mondai}</span>
                <audio controls preload="none" src={archiveAudio ? a.archive : a.url} className="h-8 max-w-full" onError={() => setArchiveAudio(true)} />
              </div>
            ))}
            <label className="flex items-center gap-1.5 text-[12px] text-ink-soft">
              <input type="checkbox" checked={archiveAudio} onChange={(e) => setArchiveAudio(e.target.checked)} />
              jlpt.jp not answering? Play the Internet Archive's copies instead
            </label>
          </div>
        )}
      </div>

      {groups.map(({ g, items }) => (
        <section key={g} className="rounded-lg border border-line bg-panel p-3">
          <h3 lang="ja" className="jp text-sm font-medium mb-2">{g}</h3>
          <ol className="grid gap-1.5 sm:grid-cols-2">
            {items.map((q) => (
              <li key={q.id} className="flex items-center gap-2">
                <span className="text-[12px] tabular-nums text-ink-soft w-16 shrink-0" lang="ja">{q.parts[0]?.text}</span>
                {[0, 1, 2, 3].map((n) => (
                  <button key={n} onClick={() => void mark(q, n)} aria-pressed={q.chosen === n} aria-label={`${q.parts[0]?.text}: ${n + 1}`}
                    className={cx("size-8 rounded-full border text-sm tabular-nums", q.chosen === n ? "bg-ink text-paper border-ink" : "border-line hover:bg-paper")}>
                    {n + 1}
                  </button>
                ))}
              </li>
            ))}
          </ol>
        </section>
      ))}

      <ErrorNote error={error} />
      <div className="flex justify-end">
        <Button variant="primary" disabled={ending} onClick={() => {
          const left = qs.length - answered;
          if (window.confirm(`${left ? `${left} unmarked. ` : ""}End this paper? You can't come back to it.`)) void end();
        }}>End paper</Button>
      </div>
    </div>
  );
}
