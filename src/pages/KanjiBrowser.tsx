import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import type { KanjiList } from "../lib/types.ts";
import { Button, ErrorNote, KanjiTile, Loading, Page, cx } from "../components/ui.tsx";

const FILTERS = [
  { id: "frequent", label: "By frequency" },
  { id: "studying", label: "Studying" },
  ...[1, 2, 3, 4, 5, 6].map((g) => ({ id: `grade-${g}`, label: `Grade ${g}` })),
  { id: "grade-8", label: "Jōyō (secondary)" },
  ...[4, 3, 2, 1].map((l) => ({ id: `jlpt_old-${l}`, label: `Old JLPT ${l}` })),
];
const PAGE = 120;

export function KanjiBrowser() {
  const [params, setParams] = useSearchParams();
  const f = params.get("f") ?? "frequent";
  const q = params.get("q") ?? "";
  const page = Number(params.get("p") ?? 0);
  const [draft, setDraft] = useState(q);
  const [filter, value] = f.split("-");
  const path = `/kanji?filter=${filter}${value ? `&value=${value}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}&limit=${PAGE}&offset=${page * PAGE}`;
  const { data, error, reload } = useApi<KanjiList>(path);
  const notStudied = data?.items.filter((k) => !Object.keys(k.mastery).length) ?? [];

  const addPage = async () => {
    if (!notStudied.length) return;
    if (!confirm(`Add ${notStudied.length} kanji on this page to your studies? New cards are introduced gradually (daily new-card limit).`)) return;
    await api("/items/bulk", { body: { kind: "kanji", refs: notStudied.map((k) => k.literal) } });
    void reload();
  };

  return (
    <Page
      title="Kanji"
      actions={
        <form onSubmit={(e) => { e.preventDefault(); setParams(draft ? { q: draft } : {}); }} className="flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Kanji or English meaning"
            aria-label="Search kanji"
            className="h-8 w-56 rounded-md border border-line bg-panel px-2 text-sm outline-none focus:border-ink-faint"
          />
          <Button type="submit">Search</Button>
        </form>
      }
    >
      {!q && (
        <div className="flex gap-1 overflow-x-auto pb-2 mb-3 -mx-4 px-4 md:mx-0 md:px-0 md:flex-wrap">
          {FILTERS.map((x) => (
            <button
              key={x.id}
              onClick={() => setParams({ f: x.id })}
              className={cx("shrink-0 px-2.5 h-7 rounded-full text-xs border", f === x.id ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-panel")}
            >
              {x.label}
            </button>
          ))}
        </div>
      )}
      <ErrorNote error={error} />
      {!data ? <Loading /> : (
        <>
          <div className="flex items-center justify-between mb-2 text-xs text-ink-faint">
            <span>
              {data.total} kanji{f.startsWith("jlpt_old") && " · pre-2010 JLPT levels from KANJIDIC2 (no official N-level lists exist)"}
              {f === "frequent" && " · newspaper frequency rank (KANJIDIC2)"}
            </span>
            {notStudied.length > 0 && <Button className="h-7 text-xs" onClick={addPage}>Study all {notStudied.length} on this page</Button>}
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5">
            {data.items.map((k) => <KanjiTile key={k.literal} k={k} />)}
          </div>
          {data.total > PAGE && (
            <div className="flex justify-center gap-2 mt-4">
              <Button disabled={page === 0} onClick={() => setParams({ ...Object.fromEntries(params), p: String(page - 1) })}>Previous</Button>
              <span className="text-sm text-ink-faint self-center">{page + 1} / {Math.ceil(data.total / PAGE)}</span>
              <Button disabled={(page + 1) * PAGE >= data.total} onClick={() => setParams({ ...Object.fromEntries(params), p: String(page + 1) })}>Next</Button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
