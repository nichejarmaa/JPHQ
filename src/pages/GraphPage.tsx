import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import cytoscape, { type Core, type ElementDefinition } from "cytoscape";
import { api } from "../lib/api.ts";
import type { KanjiDetail, Recommendation } from "../lib/types.ts";
import { Button, MASTERY_LABEL, MasteryBars, cx, masteryColor } from "../components/ui.tsx";
import type { Graph, GraphNode } from "../../shared/model.ts";

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function toElements(g: Graph, recommended: Set<string>): ElementDefinition[] {
  return [
    ...g.nodes.map((n) => ({
      group: "nodes" as const,
      data: {
        ...n,
        fill: n.kind === "kanji" ? masteryFill(n) : undefined,
        ring: n.kind === "kanji" ? resolve(masteryColor(n.readingMastery)) : undefined,
        rec: recommended.has(n.label) ? 1 : 0,
        size: n.kind === "kanji" ? 34 + (n.freq ? Math.max(0, 16 - n.freq / 160) : 0) : n.kind === "word" ? 20 : 28,
      },
    })),
    ...g.edges.map((e) => ({ group: "edges" as const, data: { ...e } })),
  ];
}
function masteryFill(n: GraphNode) {
  return n.mastery && n.mastery !== "none" ? resolve(masteryColor(n.mastery)) : cssVar("--color-panel");
}
function resolve(v: string) {
  const m = v.match(/var\((--[^)]+)\)/);
  return m ? cssVar(m[1]) : v;
}

export function GraphPage() {
  const [params, setParams] = useSearchParams();
  const start = params.get("k") ?? "日";
  const box = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const expanded = useRef(new Set<string>());
  const recommended = useRef(new Set<string>());
  const [selected, setSelected] = useState<string>(start);
  const [detail, setDetail] = useState<KanjiDetail | null>(null);
  const [showCompounds, setShowCompounds] = useState(true);
  const [showElements, setShowElements] = useState(true);
  const [showWords, setShowWords] = useState(false);
  const [search, setSearch] = useState("");
  const [count, setCount] = useState(0);

  const expand = async (literal: string, focus = false) => {
    const c = cy.current;
    if (!c) return;
    const g = await api<Graph>(`/graph/${encodeURIComponent(literal)}${showWords ? "?words=1" : ""}`);
    expanded.current.add(literal);
    const fresh = toElements(g, recommended.current).filter((el) => !c.getElementById(el.data.id!).length);
    const anchor = c.getElementById(`k:${literal}`);
    const origin = anchor.length ? anchor.position() : { x: 0, y: 0 };
    c.batch(() => {
      c.add(fresh.map((el) => (el.group === "nodes" ? { ...el, position: { x: origin.x + (Math.random() - 0.5) * 80, y: origin.y + (Math.random() - 0.5) * 80 } } : el)));
      c.getElementById(`k:${literal}`).addClass("expanded");
    });
    const neighborhood = c.getElementById(`k:${literal}`).closedNeighborhood();
    const anchorNode = c.getElementById(`k:${literal}`);
    if (c.nodes().length === fresh.filter((el) => el.group === "nodes").length) {
      // First view: the kanji in the centre, its elements on the inner ring, everything else outside.
      c.layout({
        name: "concentric", animate: false, fit: true, padding: 40, minNodeSpacing: 14, startAngle: -Math.PI / 2,
        concentric: (n: cytoscape.NodeSingular) => (n.same(anchorNode) ? 3 : n.edgesWith(anchorNode).some((e) => e.data("kind") === "element") ? 2 : 1),
        levelWidth: () => 1,
      } as cytoscape.LayoutOptions).run();
      applyFilters();
      setCount(c.nodes().length);
      return;
    }
    // Whole-graph layout seeded with current positions (randomize: false), so the map settles
    // around the new nodes instead of overlapping them.
    const layout = c.layout({
      name: "cose", animate: "end", animationDuration: 300, randomize: false, fit: false,
      nodeRepulsion: () => 12000, idealEdgeLength: () => 80, nodeOverlap: 20, componentSpacing: 80,
    } as cytoscape.LayoutOptions);
    layout.one("layoutstop", () => {
      c.animate({ ...(focus ? { fit: { eles: neighborhood, padding: 60 } } : { center: { eles: c.getElementById(`k:${literal}`) } }), duration: 250 });
    });
    layout.run();
    applyFilters();
    setCount(c.nodes().length);
  };

  const applyFilters = () => {
    const c = cy.current;
    if (!c) return;
    c.edges('[kind = "compound"]').style("display", showCompounds ? "element" : "none");
    c.edges('[kind = "element"]').style("display", showElements ? "element" : "none");
    c.nodes('[kind = "component"]').style("display", showElements ? "element" : "none");
  };

  const reset = async (literal: string) => {
    const c = cy.current;
    if (!c) return;
    c.elements().remove();
    expanded.current.clear();
    await expand(literal, true);
    select(literal);
  };

  const select = (literal: string) => {
    setSelected(literal);
    cy.current?.nodes().removeClass("selected");
    cy.current?.getElementById(`k:${literal}`).addClass("selected");
  };

  // Create the graph once.
  useEffect(() => {
    const ink = cssVar("--color-ink"), faint = cssVar("--color-ink-faint"), line = cssVar("--color-line"), accent = cssVar("--color-accent"), reading = cssVar("--color-reading");
    const c = cytoscape({
      container: box.current,
      wheelSensitivity: 0.3,
      minZoom: 0.2,
      maxZoom: 3,
      style: [
        { selector: "node", style: { label: "data(label)", "text-valign": "center", "text-halign": "center", color: ink, "font-size": 18, "font-family": cssVar("--font-jp"), width: "data(size)", height: "data(size)", "background-color": "data(fill)", "border-width": 3, "border-color": "data(ring)" } },
        { selector: 'node[kind = "component"]', style: { shape: "round-rectangle", "background-color": cssVar("--color-paper"), "border-style": "dashed", "border-width": 1.5, "border-color": faint, color: faint } },
        { selector: 'node[kind = "word"]', style: { shape: "round-rectangle", width: "label", height: 20, padding: "4px", "font-size": 12, "background-color": cssVar("--color-reading-soft"), "border-width": 0, color: reading } },
        { selector: "node[rec = 1]", style: { "outline-width": 2, "outline-color": accent, "outline-offset": 3, "outline-style": "dotted" } as cytoscape.Css.Node },
        { selector: "node.expanded", style: { "font-weight": "bold" } },
        { selector: "node.selected", style: { "border-color": accent, "border-width": 4 } },
        { selector: "edge", style: { width: 1, "line-color": line, "curve-style": "haystack", opacity: 0.9 } },
        { selector: 'edge[kind = "compound"]', style: { "line-color": faint, opacity: 0.45, width: 1.2 } },
        { selector: 'edge[kind = "element"]', style: { "line-style": "dashed", "line-color": faint, opacity: 0.6 } },
        { selector: "edge.hover", style: { label: "data(label)", "font-size": 11, color: ink, "text-background-color": cssVar("--color-panel"), "text-background-opacity": 1, "text-background-padding": "2px", opacity: 1, width: 2 } },
      ],
    });
    cy.current = c;
    c.on("tap", 'node[kind = "kanji"]', (e) => {
      const lit = e.target.data("label") as string;
      select(lit);
      if (!expanded.current.has(lit)) void expand(lit);
    });
    c.on("mouseover", "edge", (e) => e.target.addClass("hover"));
    c.on("mouseout", "edge", (e) => e.target.removeClass("hover"));
    void api<Recommendation[]>("/kanji/recommend?limit=40").then((r) => {
      recommended.current = new Set(r.map((x) => x.literal));
      void reset(start);
    });
    // The side panel loads after the canvas and changes its size (especially on phones).
    const ro = new ResizeObserver(() => {
      c.resize();
      const sel = c.nodes(".selected");
      if (sel.length) c.center(sel);
    });
    ro.observe(box.current!);
    return () => { ro.disconnect(); c.destroy(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(applyFilters, [showCompounds, showElements]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (cy.current && expanded.current.size) void reset(selected); }, [showWords]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    void api<KanjiDetail>(`/kanji/${encodeURIComponent(selected)}`).then((d) => live && setDetail(d)).catch(() => {});
    return () => { live = false; };
  }, [selected]);

  const onSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = search.trim();
    if (!s) return;
    let lit = [...s].find((ch) => /[㐀-鿿]/.test(ch));
    if (!lit) {
      const r = await api<{ items: { literal: string }[] }>(`/kanji?q=${encodeURIComponent(s)}&limit=1`);
      lit = r.items[0]?.literal;
    }
    if (!lit) return;
    setParams({ k: lit });
    const c = cy.current!;
    if (c.getElementById(`k:${lit}`).length) {
      select(lit);
      if (!expanded.current.has(lit)) await expand(lit, true);
      else c.animate({ center: { eles: c.getElementById(`k:${lit}`) }, duration: 250 });
    } else await reset(lit);
  };

  return (
    <div className="flex flex-col md:flex-row h-[calc(100dvh-4rem)] md:h-full">
      <div className="relative flex-1 min-h-0 min-w-0">
        {/* Cytoscape sets position: relative on its container, so size it explicitly. */}
        <div ref={box} className="w-full h-full" aria-label="Kanji relationship graph" role="img" />
        <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center gap-2 pointer-events-none">
          <form onSubmit={onSearch} className="pointer-events-auto flex gap-1">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Kanji or meaning" aria-label="Find kanji"
              className="h-8 w-40 rounded-md border border-line bg-panel px-2 text-sm outline-none focus:border-ink-faint" />
            <Button type="submit">Go</Button>
          </form>
          <div className="pointer-events-auto flex gap-1 rounded-md border border-line bg-panel p-0.5 text-xs">
            {[["Compounds", showCompounds, setShowCompounds], ["Elements", showElements, setShowElements], ["Words", showWords, setShowWords]].map(([label, on, set]) => (
              <button key={label as string} onClick={() => (set as (v: boolean) => void)(!on)} aria-pressed={on as boolean}
                className={cx("px-2 h-7 rounded", on ? "bg-ink text-paper" : "text-ink-soft")}>{label as string}</button>
            ))}
          </div>
          <Button className="pointer-events-auto" onClick={() => void reset(selected)}>Reset</Button>
        </div>
        <div className="absolute bottom-3 left-3 rounded-md border border-line bg-panel/90 px-2.5 py-2 text-[11px] text-ink-soft space-y-1 pointer-events-none">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {(["learning", "young", "mature", "known"] as const).map((m) => (
              <span key={m} className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full" style={{ background: masteryColor(m) }} />{MASTERY_LABEL[m]}</span>
            ))}
          </div>
          <div className="hidden md:block">Fill = meaning · ring = reading · dotted outline = suggested next · tap to expand · {count} nodes</div>
        </div>
      </div>

      <aside className="md:w-80 shrink-0 border-t md:border-t-0 md:border-l border-line bg-panel overflow-y-auto max-h-[42%] md:max-h-none">
        {detail && detail.literal === selected ? (
          <div className="p-4 space-y-3">
            <div className="flex items-start gap-3">
              <span lang="ja" className="jp text-6xl leading-none">{detail.literal}</span>
              <div className="min-w-0">
                <p className="font-medium">{detail.meanings.slice(0, 4).join(", ")}</p>
                <p className="jp text-sm text-reading">{[...detail.on, ...detail.kun].join("、")}</p>
                <div className="mt-1"><MasteryBars mastery={detail.mastery} kind="kanji" /></div>
              </div>
            </div>
            <div className="flex gap-2">
              <Link to={`/kanji/${detail.literal}`}><Button>Open</Button></Link>
              {!detail.cards.length && (
                <Button variant="primary" onClick={async () => {
                  await api("/items", { body: { kind: "kanji", ref: detail.literal } });
                  setDetail(await api<KanjiDetail>(`/kanji/${encodeURIComponent(detail.literal)}`));
                  cy.current?.getElementById(`k:${detail.literal}`).data("fill", resolve(masteryColor("new")));
                }}>Study</Button>
              )}
            </div>
            {detail.elements.length > 0 && (
              <p className="text-sm text-ink-soft">Elements: {detail.elements.map((e) => <span key={e.literal} className="jp mr-2 text-ink">{e.literal}</span>)}</p>
            )}
            <div>
              <h3 className="text-[11px] uppercase tracking-wide text-ink-faint mb-1">Common words</h3>
              <ul className="text-sm space-y-0.5">
                {detail.words.filter((w) => w.common).slice(0, 10).map((w) => (
                  <li key={w.id} className="flex gap-2 whitespace-nowrap"><Link to={`/word/${w.id}`} className="jp shrink-0 hover:text-accent">{w.text}</Link><span className="jp shrink-0 text-reading text-xs self-center">{w.reading}</span><span className="min-w-0 text-ink-faint truncate text-xs self-center">{w.gloss}</span></li>
                ))}
              </ul>
            </div>
          </div>
        ) : <p className="p-4 text-sm text-ink-faint">Select a kanji.</p>}
      </aside>
    </div>
  );
}
