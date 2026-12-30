// App navigation: a grouped sidebar on wide screens, a five-tab bar plus a grouped "More" page on
// phones. Review is the one primary action, with its due count; tools sit last; Settings at the bottom.
import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { api } from "../lib/api.ts";
import { matchPages } from "../lib/pages.ts";
import { EXAM_SECTIONS } from "../lib/examSections.ts";
import { cx } from "./ui.tsx";
import { SessionChip } from "./SessionChip.tsx";
import { toggleNotepad } from "./Notepad.tsx";
import { goStep, useReachable } from "../lib/historyNav.ts";

const ICON = {
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  review: "M4 7h12l-3-3M20 17H8l3 3",
  words: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM19 19v2H6",
  kanji: "M4 4h16v16H4zM4 12h16M12 4v16",
  grammar: "M6 3v12M18 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6M6 21a3 3 0 1 0 0-6a3 3 0 0 0 0 6M18 9c0 5-12 2-12 6",
  kana: "M5 8h14M12 4v4M8 20c4-2 8-6 8-12",
  basics: "M4 14h6v6H4zM14 14h6v6h-6zM9 4h6v6H9z",
  reader: "M2 5c4-1 7 0 10 2c3-2 6-3 10-2v14c-4-1-7 0-10 2c-3-2-6-3-10-2zM12 7v14",
  listen: "M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H4zM17 15h3v5h-3z",
  flash: "M13 2L4 14h7l-1 8 9-12h-7z",
  star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  speak: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  convo: "M4 5h16v11H10l-5 4v-4H4z",
  back: "M19 12H5M11 6l-6 6 6 6",
  forward: "M5 12h14M13 6l6 6-6 6",
  jlpt: "M9 4h6v3H9zM7 5H5v16h14V5h-2M9 14l2 2 4-4",
  progress: "M4 20V10M10 20V4M16 20v-7M2 20h20",
  plan: "M4 6h16v15H4zM4 10h16M8 3v4M16 3v4",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5",
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12h8",
  dicts: "M5 4h4v16H5zM10 4h4v16h-4zM15 5l4 1-3 14-4-1",
  graph: "M16 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M4 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M16 19a2 2 0 1 0 4 0a2 2 0 1 0-4 0M8 11l8-5M8 13l8 5",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  search: "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  moon: "M20 14a8 8 0 1 1-10-10a7 7 0 0 0 10 10z",
  chevron: "M6 9l6 6 6-6",
  note: "M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h5",
  write: "M4 20l4-1 11-11-3-3L5 16zM14 6l3 3",
  radical: "M4 4h7v16H4zM14 4h6v7h-6zM14 14h6v6h-6z",
  cards: "M4 8h12v12H4zM8 4h12v12",
  castle: "M3 21h18M5 21v-6h14v6M4 15l2-4h12l2 4M8 11V8h8v3M6.5 8L12 3l5.5 5zM10.5 21v-3h3v3",
  swap: "M4 8h15l-4-4M20 16H5l4 4",
  melody: "M3 16h4l3-9h5l2 6h4",
  plane: "M10.500 13.500L4 11l16-7-4 16-3-6.500zM10.500 13.500L20 4",
  wrench: "M14.5 6.5a4.500 4.500 0 0 1 5.800-2.800L17.500 6.500l.5 2 2 .5 2.500-2.800a4.500 4.500 0 0 1-6 5.700L8 20.500a2.100 2.100 0 0 1-3-3l8.500-8.500a4.500 4.500 0 0 1 1-2.500z",
} as const;
type IconName = keyof typeof ICON;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "more" ? 3.4 : 1.8} strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" className={cx("shrink-0", className)}>
      <path d={ICON[name]} />
    </svg>
  );
}

// end: only this exact page counts as open (its sub-pages have items of their own).
interface Item { to: string; label: string; icon: IconName; count?: "inbox" | "kansai"; end?: boolean }
interface Group { key: string; name: string; jp: string; items: Item[] }

export const GROUPS: Group[] = [
  { key: "learn", name: "Learn", jp: "学ぶ", items: [
    { to: "/dictionary", label: "Words", icon: "words" },
    { to: "/kanji", label: "Kanji", icon: "kanji" },
    { to: "/radicals", label: "Radicals", icon: "radical" },
    { to: "/grammar", label: "Grammar", icon: "grammar" },
    { to: "/kana", label: "Kana", icon: "kana" },
    { to: "/basics", label: "Basics", icon: "basics" },
    { to: "/writing", label: "Writing", icon: "write" },
    { to: "/cards", label: "Cards", icon: "cards" },
  ] },
  { key: "practise", name: "Practise", jp: "練習", items: [
    { to: "/reader", label: "Reader", icon: "reader" },
    { to: "/listen", label: "Listening", icon: "listen" },
    { to: "/speak", label: "Speaking", icon: "speak" },
    { to: "/convo", label: "Conversation", icon: "convo" },
    { to: "/flash", label: "Flash reading", icon: "flash" },
    { to: "/drills", label: "Saved drills", icon: "star" },
  ] },
  // Its own track (server/kansai/): counted here only, never in Review.
  { key: "kansai", name: "Kansai-ben", jp: "関西弁", items: [
    { to: "/kansai", label: "Lessons", icon: "castle", end: true },
    { to: "/kansai/cards", label: "Kansai cards", icon: "cards", count: "kansai" },
    { to: "/kansai/convert", label: "Convert it", icon: "swap" },
    { to: "/kansai/talk", label: "Kansai talk", icon: "convo" },
    { to: "/kansai/guide", label: "Melody & manners", icon: "melody" },
  ] },
  { key: "jlpt", name: "Exams", jp: "試験", items: [
    { to: "/practice", label: "JLPT practice & mocks", icon: "jlpt" },
    ...(EXAM_SECTIONS.jft ? [{ to: "/exams/jft", label: "JFT-Basic", icon: "plane" as const }] : []),
    ...(EXAM_SECTIONS.auto ? [{ to: "/exams/auto", label: "Car mechanic exam", icon: "wrench" as const }] : []),
    { to: "/progress", label: "Progress", icon: "progress" },
    { to: "/planner", label: "Study plan", icon: "plan" },
  ] },
  { key: "tools", name: "Tools", jp: "道具", items: [
    { to: "/inbox", label: "Lookup inbox", icon: "inbox", count: "inbox" },
    { to: "/scan", label: "Scan text", icon: "scan" },
    { to: "/dictionaries", label: "Dictionaries", icon: "dicts" },
    { to: "/graph", label: "Kanji graph", icon: "graph" },
  ] },
];

// Reviews due now and unread inbox captures, refreshed on navigation, focus and every minute.
function useCounts() {
  const { pathname } = useLocation();
  const [c, setC] = useState({ due: 0, inbox: 0, kansai: 0 });
  const load = useCallback(() => {
    void Promise.all([
      api<{ at: { due: number }[] }>(`/reminders?at=${Date.now()}`).then((r) => r.at[0]?.due ?? 0).catch(() => 0),
      api<unknown[]>("/inbox").then((r) => r.length).catch(() => 0),
      api<{ due: number }>("/kansai/due").then((r) => r.due).catch(() => 0),
    ]).then(([due, inbox, kansai]) => setC({ due, inbox, kansai }));
  }, []);
  useEffect(() => { load(); }, [load, pathname]);
  useEffect(() => {
    const t = setInterval(load, 60_000);
    const vis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [load]);
  return c;
}

const COLLAPSED = "jhq.navCollapsed";
const itemClass = ({ isActive }: { isActive: boolean }) =>
  cx("flex items-center gap-2.5 h-8 px-3 rounded-lg text-sm",
    isActive ? "bg-accent-soft text-ink font-semibold shadow-[inset_3px_0_0_var(--color-accent)]" : "text-ink-soft hover:bg-paper hover:text-ink");

export function Sidebar({ pending }: { pending: number }) {
  const counts = useCounts();
  const search = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(COLLAPSED) ?? "[]"); } catch { return []; } });
  const toggle = (k: string) => setCollapsed((xs) => {
    const next = xs.includes(k) ? xs.filter((x) => x !== k) : [...xs, k];
    localStorage.setItem(COLLAPSED, JSON.stringify(next));
    return next;
  });
  // Ctrl/Cmd+K jumps to the search box from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); search.current?.focus(); search.current?.select(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <nav className="hidden md:flex w-60 shrink-0 flex-col border-r border-line bg-panel" aria-label="Main">
      <div className="flex items-center gap-2.5 px-4 h-14 shrink-0">
        <img src="/icon.svg" alt="" className="size-6" />
        <span className="font-semibold flex-1">Japanese HQ</span>
        <HistoryButtons />
      </div>
      <div className="px-3 pb-3 flex flex-col gap-1">
        <SearchBox inputRef={search} className="mb-2" />
        <NavLink to="/review" className={({ isActive }) => cx("flex items-center gap-2.5 h-11 px-3 rounded-xl font-semibold text-sm",
          isActive ? "bg-ink text-paper" : "bg-accent text-white hover:brightness-110")}>
          <Icon name="review" />
          <span className="flex-1">Review</span>
          {counts.due > 0 && <span className="text-xs font-bold rounded-full px-2 py-0.5 bg-white/25 tabular-nums">{counts.due} due</span>}
        </NavLink>
        <NavLink to="/" end className={itemClass}><Icon name="home" /><span className="flex-1">Today</span></NavLink>
      </div>

      {/* Only the groups scroll on a short window; search, Review and the footer stay put. */}
      <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-width:thin]">
      {GROUPS.map((g) => {
        const shut = collapsed.includes(g.key);
        return (
          <div key={g.key} className="px-3 pb-1.5">
            <button type="button" onClick={() => toggle(g.key)} aria-expanded={!shut}
              className="w-full flex items-center gap-1.5 h-7 px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-faint hover:text-ink">
              <span className="flex-1 text-left">{g.name}</span>
              <span lang="ja" className="jp normal-case tracking-normal font-medium">{g.jp}</span>
              <Icon name="chevron" size={12} className={cx("transition-transform", shut && "-rotate-90")} />
            </button>
            {!shut && g.items.map((it) => (
              <NavLink key={it.to} to={it.to} end={it.end} className={itemClass}>
                <Icon name={it.icon} />
                <span className="flex-1 truncate">{it.label}</span>
                {it.count && counts[it.count] > 0 && <span className="text-[11px] font-semibold rounded-full px-1.5 bg-paper text-ink-soft tabular-nums">{counts[it.count]}</span>}
              </NavLink>
            ))}
          </div>
        );
      })}
      </div>

      <div className="shrink-0 p-3 border-t border-line flex flex-col gap-2">
        <SessionChip className="self-start" />
        {pending > 0 && <p className="text-[11px] text-m-learning px-1">{pending} review{pending > 1 ? "s" : ""} waiting to sync</p>}
        <button type="button" onClick={toggleNotepad} className={cx(itemClass({ isActive: false }), "w-full")} title="A note shared with your phone that Claude can read">
          <Icon name="note" size={17} />Notepad
        </button>
        <div className="flex gap-1">
          <NavLink to="/settings" className={(s) => cx(itemClass(s), "flex-1")}><Icon name="settings" size={17} />Settings</NavLink>
          <button type="button" onClick={toggleTheme} aria-label="Switch light or dark theme" title="Light / dark"
            className="size-9 rounded-lg border border-line text-ink-soft hover:text-ink flex items-center justify-center">
            <Icon name="moon" size={16} />
          </button>
        </div>
      </div>
    </nav>
  );
}

// Always at the top of the sidebar, on every page (Review and the drills included).
function HistoryButtons() {
  const can = useReachable();
  return (
    <div className="flex -mr-1.5" role="group" aria-label="Page history">
      {([[-1, "Back", "back", can.back, "Alt+Left"], [1, "Forward", "forward", can.forward, "Alt+Right"]] as const).map(([step, label, icon, on, keys]) => (
        <button key={label} type="button" aria-label={label} title={`${label} (${keys})`} disabled={!on} onClick={() => goStep(step)}
          className="size-8 rounded-lg flex items-center justify-center text-ink-soft hover:bg-paper hover:text-ink disabled:opacity-30 disabled:pointer-events-none">
          <Icon name={icon} size={17} />
        </button>
      ))}
    </div>
  );
}

const JAPANESE = /[぀-ヿ㐀-鿿]/;

// One box for everything: pages (by name or what they're about: "counters", "mock", "ocr") and the
// dictionary. Japanese text defaults to the dictionary; English to the best page, if any.
export function SearchBox({ inputRef, className, autoFocus }: { inputRef?: React.RefObject<HTMLInputElement | null>; className?: string; autoFocus?: boolean }) {
  const nav = useNavigate();
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const pages = matchPages(q);
  const text = q.trim();
  const rows = text ? [
    ...pages.map((p) => ({ key: p.to + p.label, label: p.label, hint: p.where, go: p.to, page: true })),
    { key: "dict", label: `Look up “${text}”`, hint: "Dictionary", go: `/dictionary?q=${encodeURIComponent(text)}`, page: false },
  ] : [];
  const preferred = JAPANESE.test(text) || !pages.length ? rows.length - 1 : 0;
  const active = Math.min(open && sel >= 0 ? sel : preferred, rows.length - 1);
  const go = (to: string) => { nav(to); setQ(""); setOpen(false); ref.current?.blur(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => { const cur = s < 0 ? preferred : s; return (cur + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length; });
    } else if (e.key === "Enter" && rows[active]) { e.preventDefault(); go(rows[active].go); }
    else if (e.key === "Escape") { setQ(""); setOpen(false); ref.current?.blur(); }
  };
  return (
    <div role="search" className={cx("relative", className)}>
      <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-line bg-paper text-ink-faint focus-within:border-ink-faint">
        <Icon name="search" size={16} />
        <input ref={ref} value={q} autoFocus={autoFocus} placeholder="Search words, kanji, pages" aria-label="Search words, kanji and pages"
          role="combobox" aria-expanded={open && rows.length > 0} aria-controls="jhq-search-results" aria-autocomplete="list"
          onChange={(e) => { setQ(e.target.value); setOpen(true); setSel(-1); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKey} className="flex-1 min-w-0 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint" />
        <kbd className="hidden lg:inline">Ctrl K</kbd>
      </label>
      {open && rows.length > 0 && (
        <ul id="jhq-search-results" role="listbox" className="absolute z-30 left-0 right-0 mt-1 rounded-lg border border-line bg-panel shadow-lg p-1">
          {rows.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => go(r.go)} onMouseEnter={() => setSel(i)}
                className={cx("w-full flex items-baseline gap-2 px-2.5 py-1.5 rounded-md text-left text-sm", i === active ? "bg-accent-soft text-ink" : "text-ink-soft")}>
                <span className={cx("flex-1 min-w-0 truncate", r.page && "font-medium text-ink")}>{r.label}</span>
                <span className="text-[11px] text-ink-faint shrink-0">{r.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function toggleTheme() {
  const dark = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", dark);
  localStorage.setItem("jhq.theme", dark ? "dark" : "light");
}

// Phone: five tabs; everything else on the grouped More page.
const TABS: Item[] = [
  { to: "/", label: "Today", icon: "home" },
  { to: "/review", label: "Review", icon: "review" },
  { to: "/dictionary", label: "Words", icon: "words" },
  { to: "/kanji", label: "Kanji", icon: "kanji" },
  { to: "/more", label: "More", icon: "more" },
];

export function TabBar() {
  const counts = useCounts();
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-20 grid grid-cols-5 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]" aria-label="Main">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.to === "/"}
          className={({ isActive }) => cx("relative flex flex-col items-center justify-center gap-0.5 h-14 text-[11px]", isActive ? "text-accent font-semibold" : "text-ink-soft")}>
          <Icon name={t.icon} size={21} />
          {t.label}
          {t.to === "/review" && counts.due > 0 && (
            <span className="absolute top-1.5 left-1/2 ml-1.5 rounded-full bg-accent text-white text-[10px] font-bold px-1.5 tabular-nums">{counts.due}</span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

export function MorePage() {
  const counts = useCounts();
  return (
    <div className="p-4 max-w-md mx-auto space-y-4">
      <SearchBox />
      {/* Pages already on the tab bar aren't repeated here. */}
      {GROUPS.map((g) => ({ ...g, items: g.items.filter((it) => !TABS.some((t) => t.to === it.to)) })).map((g) => (
        <section key={g.key}>
          <h2 className="flex items-baseline gap-2 px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            {g.name} <span lang="ja" className="jp normal-case tracking-normal font-medium">{g.jp}</span>
          </h2>
          <div className="grid grid-cols-4 gap-1.5">
            {g.items.map((it) => (
              <NavLink key={it.to} to={it.to} end={it.end} className="relative flex flex-col items-center justify-center gap-1.5 h-[76px] rounded-xl bg-panel border border-line text-ink">
                <Icon name={it.icon} size={22} />
                <span className="text-[11px] font-medium text-center leading-tight px-1">{it.label === "Practice & mock exams" ? "JLPT practice" : it.label}</span>
                {it.count && counts[it.count] > 0 && (
                  <span className="absolute top-1.5 right-2 rounded-full bg-accent text-white text-[10px] font-bold px-1.5">{counts[it.count]}</span>
                )}
              </NavLink>
            ))}
          </div>
        </section>
      ))}
      <div className="grid grid-cols-3 gap-1.5 pt-1">
        <button type="button" onClick={toggleNotepad} className="flex items-center justify-center gap-2 h-11 rounded-xl border border-line text-sm"><Icon name="note" size={17} />Notepad</button>
        <NavLink to="/settings" className="flex items-center justify-center gap-2 h-11 rounded-xl border border-line text-sm"><Icon name="settings" size={17} />Settings</NavLink>
        <button type="button" onClick={toggleTheme} className="flex items-center justify-center gap-2 h-11 rounded-xl border border-line text-sm"><Icon name="moon" size={16} />Light / dark</button>
      </div>
    </div>
  );
}
