// JMdict tags in plain English (the tag itself on hover), and on a verb or adjective's word page:
// a warning for godan verbs that look ichidan, and the main forms with a link to the drill.
import { Fragment } from "react";
import { Link } from "react-router-dom";
import { tagLabel, type WordType } from "../lib/wordType.ts";
import { GROUP_LABEL } from "../../server/basics/conjugate.ts";
import { cx } from "./ui.tsx";

export function Tags({ tags, sep = " · ", className }: { tags: string[]; sep?: string; className?: string }) {
  return (
    <span className={className}>
      {tags.map((t, i) => (
        <Fragment key={t + i}>{i > 0 && sep}<span title={`JMdict: ${t}`}>{tagLabel(t)}</span></Fragment>
      ))}
    </span>
  );
}

export function LookalikeNote({ type, headword }: { type: WordType; headword: string }) {
  if (!type.lookalike) return null;
  return (
    <p className="mt-2 rounded-md bg-m-learning/15 px-3 py-2 text-sm">
      <span className="font-medium">Looks like an ichidan verb, but it's godan:</span>{" "}
      <span lang="ja" className="jp">{type.lookalike.nai}, {type.lookalike.te}</span>
      <span className="text-ink-soft"> (not <span lang="ja" className="jp">{headword.slice(0, -1)}ない, {headword.slice(0, -1)}て</span>)</span>
    </p>
  );
}

export function MainForms({ type }: { type: WordType }) {
  const adj = type.group === "i-adj" || type.group === "na-adj";
  return (
    <details className="mt-3 rounded-md border border-line">
      <summary className="cursor-pointer px-3 py-2 text-sm">
        <span className="font-medium">Main forms</span> <span className="text-ink-soft">· {type.label}</span>
      </summary>
      <div className="border-t border-line px-3 py-2">
        <table className="w-full text-sm">
          <tbody>
            {type.forms.map((f) => (
              <tr key={f.form} className="border-b border-line/60 last:border-0">
                <td className="py-1.5 pr-3 align-top">
                  <div>{f.en}</div>
                  <div lang="ja" className="jp text-[11px] text-ink-faint">{f.ja}</div>
                </td>
                <td className="py-1.5 align-top">
                  <span lang="ja" className="jp text-lg">{f.text}</span>
                  {f.reading && <span lang="ja" className={cx("jp ml-2 text-sm text-reading")}>{f.reading}</span>}
                  {f.also.length > 0 && <div lang="ja" className="jp text-[11px] text-ink-faint">also {f.also.join("、")}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-ink-soft">
          {adj ? "" : "ない, ます, て and た come first (N5); potential, volitional and ば at N4. "}
          <Link className="underline" to={`/basics/conjugation?groups=${type.group}`}>Practise {GROUP_LABEL[type.group]} in the conjugation drill →</Link>
        </p>
      </div>
    </details>
  );
}
