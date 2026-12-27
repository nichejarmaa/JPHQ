// Short conversations in Osaka speech: read or listen through, then play your side out loud.
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, useApi } from "../../lib/api.ts";
import { useHear } from "../../lib/hear.ts";
import { pause, sayLine, speak, stopDialogue, stopSpeech } from "../../lib/speech.ts";
import type { overview } from "../../../server/kansai/track.ts";
import type { SpokenCheck } from "../../../server/speech.ts";
import type { KansaiTalk, TalkLine } from "../../../shared/kansai.ts";
import { Button, ErrorNote, Loading, cx } from "../../components/ui.tsx";
import { HearingNote, MicButton } from "../../components/Voice.tsx";
import { HeardLine } from "./HeardLine.tsx";
import { KansaiFrame, KansaiVoiceNote, Play } from "./shared.tsx";

export function KansaiTalkList() {
  const { data: d, error } = useApi<ReturnType<typeof overview>>("/kansai");
  return (
    <KansaiFrame title="Kansai talk">
      <p className="mb-4 text-sm text-ink-soft max-w-2xl">Everyday conversations around campus. Read one through, then play your part out loud.</p>
      <ErrorNote error={error} />
      {!d ? !error && <Loading /> : (
        <ul className="rounded-lg border border-line bg-panel divide-y divide-line">
          {d.talks.map((t) => (
            <li key={t.id}><Link to={`/kansai/talk/${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-paper">
              <span className="min-w-0 flex-1"><span className="block font-medium">{t.title}</span><span className="block text-sm text-ink-soft">{t.scene}</span></span>
              <span className="text-xs text-ink-faint whitespace-nowrap">{t.done ? `done ${t.done}×` : `${t.lines} lines`}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </KansaiFrame>
  );
}

export function KansaiTalkPage() {
  const { id } = useParams();
  const { data: t, error } = useApi<KansaiTalk>(`/kansai/talk/${id}`);
  const [acting, setActing] = useState(false);
  const [help, setHelp] = useState<"none" | "s" | "e">("e");
  const [playing, setPlaying] = useState<number | null>(null);
  const run = useRef(0);
  const stop = () => { run.current++; stopDialogue(); stopSpeech(); setPlaying(null); };
  useEffect(() => () => { run.current++; stopDialogue(); stopSpeech(); }, []);

  if (error) return <KansaiFrame title="Kansai talk"><ErrorNote error={error} /></KansaiFrame>;
  if (!t || t.id !== id) return <KansaiFrame title="Kansai talk"><Loading /></KansaiFrame>;
  const playAll = async () => {
    const me = ++run.current;
    for (const [i, l] of t.lines.entries()) {
      if (run.current !== me) return;
      setPlaying(i);
      if (!(await sayLine(l.k, l.who === "A" ? "F" : "M"))) break;
      await pause(350);
    }
    if (run.current === me) setPlaying(null);
  };
  return (
    <KansaiFrame title={t.title}>
      <p className="mb-3 text-sm text-ink-soft">{t.scene} Your lines are on the right.</p>
      {acting ? <Act t={t} onClose={() => setActing(false)} /> : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => { stop(); setActing(true); }}>Play your part</Button>
            <Button onClick={() => (playing === null ? void playAll() : stop())}>{playing === null ? "▶ Listen" : "■ Stop"}</Button>
            <label className="ml-auto text-sm text-ink-soft flex items-center gap-2">Show
              <select value={help} onChange={(e) => setHelp(e.target.value as "e")} className="h-8 rounded-md border border-line bg-panel px-2 text-ink">
                <option value="e">English</option><option value="s">Standard Japanese</option><option value="none">Kansai-ben only</option>
              </select>
            </label>
          </div>
          <ol className="space-y-2">
            {t.lines.map((l, i) => <Line key={i} l={l} name={l.who === "A" ? t.a : t.b} on={playing === i} sub={help === "none" ? null : l[help]} subJa={help === "s"} />)}
          </ol>
          <KansaiVoiceNote className="mt-4" />
        </>
      )}
    </KansaiFrame>
  );
}

function Line({ l, name, sub, subJa, on, children }: { l: TalkLine; name: string; sub?: string | null; subJa?: boolean; on?: boolean; children?: React.ReactNode }) {
  const mine = l.who === "B";
  return (
    <li className={cx("flex", mine && "justify-end")}>
      <div className={cx("max-w-[85%] rounded-lg border px-3 py-2", mine ? "bg-accent-soft border-accent/30" : "bg-panel border-line", on && "ring-2 ring-accent")}>
        <p className="text-[11px] text-ink-faint">{name}</p>
        {children ?? (
          <div className="flex items-start gap-2">
            <div className="min-w-0"><p lang="ja" className="jp text-lg leading-snug">{l.k}</p>{sub && <p lang={subJa ? "ja" : undefined} className={cx("text-sm text-ink-soft", subJa && "jp")}>{sub}</p>}</div>
            <Play text={l.k} />
          </div>
        )}
      </div>
    </li>
  );
}

// Your lines appear in English; say them in Kansai-ben, then compare.
function Act({ t, onClose }: { t: KansaiTalk; onClose: () => void }) {
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [check, setCheck] = useState<SpokenCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const hear = useHear();
  const end = useRef<HTMLDivElement>(null);
  const l = t.lines[at], over = at >= t.lines.length, mine = l?.who === "B";

  useEffect(() => { if (l && !mine) speak(l.k); end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (over) void api(`/kansai/talk/${t.id}/done`, { method: "POST" }).catch(() => {}); }, [over, t.id]);
  useEffect(() => {
    if (!hear.heard || !mine) return;
    api<SpokenCheck>("/kansai/hear", { body: { talk: t.id, line: at, heard: hear.heard.texts } }).then((r) => { setCheck(r); setShown(true); }).catch((e) => setErr((e as Error).message));
  }, [hear.heard]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = () => { hear.reset(); setShown(false); setCheck(null); setErr(null); setAt((n) => n + 1); };

  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {t.lines.slice(0, at + 1).map((x, i) => (
          <Line key={i} l={x} name={x.who === "A" ? t.a : t.b} sub={x.e}>
            {i === at && mine && !shown ? <p className="text-lg">{x.e}</p> : undefined}
          </Line>
        ))}
      </ol>
      <div ref={end} className="space-y-2">
        {check && <HeardLine check={check} audioUrl={hear.heard?.audioUrl} />}
        {err && <p className="text-sm text-accent">{err}</p>}
        {over ? (
          <div className="flex gap-2"><Button variant="primary" onClick={() => setAt(0)}>Again</Button><Button onClick={onClose}>Back to the text</Button></div>
        ) : mine && !shown ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <HearingNote hear={hear} />
            {hear.status !== "unavailable" && <MicButton hear={hear} label="Say it" />}
            <Button onClick={() => { setShown(true); speak(l.k); }}>Show the line</Button>
          </div>
        ) : (
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Stop</Button><Button variant="primary" onClick={go}>{at === t.lines.length - 1 ? "Finish" : "Next"}</Button></div>
        )}
      </div>
    </div>
  );
}
