import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi } from "../lib/api.ts";
import { ErrorNote, Loading, Page, Section, WordRow, cx } from "../components/ui.tsx";
import type { WordSummary } from "../../shared/model.ts";

export function Dictionary() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const tab = params.get("tab") ?? (q ? "search" : "mine");
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);

  // Search as you type (debounced) without piling up history entries.
  useEffect(() => {
    if (draft === q) return;
    const t = setTimeout(() => setParams(draft ? { q: draft, tab: "search" } : { tab: "search" }, { replace: true }), 250);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Page title="Words">
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Search: 火山, かざん, kazan or volcano"
        aria-label="Search the dictionary"
        lang="ja"
        className="jp w-full h-11 rounded-md border border-line bg-panel px-3 text-base outline-none focus:border-ink-faint mb-3"
      />
      <div className="flex gap-1 mb-3 text-sm">
        {[["search", "Dictionary"], ["mine", "My words"]].map(([id, label]) => (
          <button key={id} onClick={() => setParams(id === "search" && q ? { q, tab: id } : { tab: id })}
            className={cx("px-3 h-8 rounded-md", tab === id ? "bg-panel border border-line font-medium" : "text-ink-soft")}>{label}</button>
        ))}
      </div>
      {tab === "search" ? <Results q={q} /> : <MyWords />}
    </Page>
  );
}

function Results({ q }: { q: string }) {
  const { data, error, loading } = useApi<WordSummary[]>(q ? `/dict/search?q=${encodeURIComponent(q)}&limit=50` : null);
  if (!q) return <p className="text-sm text-ink-faint">Type a word in Japanese, romaji or English. Data: JMdict (EDRDG).</p>;
  if (error) return <ErrorNote error={error} />;
  if (!data || loading) return <Loading />;
  return (
    <Section title={`${data.length} result${data.length === 1 ? "" : "s"}`}>
      {data.length ? data.map((w) => <WordRow key={w.id} w={w} />) : <p className="text-sm text-ink-faint">No matches.</p>}
    </Section>
  );
}

function MyWords() {
  const { data, error } = useApi<WordSummary[]>("/vocab");
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  return (
    <Section title={`${data.length} words you're studying`}>
      {data.length ? data.map((w) => <WordRow key={w.id} w={w} />) : (
        <p className="text-sm text-ink-faint">None yet. Search for a word and press “Start studying” on its page.</p>
      )}
    </Section>
  );
}
