import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { api, useOutboxCount } from "./lib/api.ts";
import { Button, cx } from "./components/ui.tsx";
import { SessionChip } from "./components/SessionChip.tsx";
import { Dashboard } from "./pages/Dashboard.tsx";
import { Review } from "./pages/Review.tsx";
import { KanjiBrowser } from "./pages/KanjiBrowser.tsx";
import { KanjiPage } from "./pages/KanjiPage.tsx";
import { lazy, Suspense } from "react";
// Cytoscape is most of the bundle; load it only when the graph is opened.
const GraphPage = lazy(() => import("./pages/GraphPage.tsx").then((m) => ({ default: m.GraphPage })));
// OCR (tesseract.js) likewise loads only when Scan text is opened.
const Scan = lazy(() => import("./pages/Scan.tsx").then((m) => ({ default: m.Scan })));
import { Dictionary } from "./pages/Dictionary.tsx";
import { WordPage } from "./pages/WordPage.tsx";
import { Settings } from "./pages/Settings.tsx";
import { GrammarList, GrammarPage } from "./pages/Grammar.tsx";
import { Reader } from "./pages/Reader.tsx";
import { Listen } from "./pages/Listen.tsx";
import { Speak } from "./pages/Speak.tsx";
import { Practice } from "./pages/Practice.tsx";
import { Planner } from "./pages/Planner.tsx";
import { Dictionaries } from "./pages/Dictionaries.tsx";
import { Inbox } from "./pages/Inbox.tsx";
import { Kana } from "./pages/Kana.tsx";
import { Basics } from "./pages/Basics.tsx";
import { startOfflineAudioSync } from "./lib/offlineAudio.ts";
import { startReminders } from "./lib/reminders.ts";
import { Progress } from "./pages/Progress.tsx";

// "mobile" marks the five entries in the phone bottom bar; the rest live under More.
const NAV = [
  { to: "/", label: "Today", jp: "今日", end: true, mobile: true },
  { to: "/review", label: "Review", jp: "復習", mobile: true },
  { to: "/dictionary", label: "Words", jp: "単語", mobile: true },
  { to: "/kanji", label: "Kanji", jp: "漢字", mobile: true },
  { to: "/basics", label: "Basics", jp: "基礎" },
  { to: "/kana", label: "Kana", jp: "仮名" },
  { to: "/grammar", label: "Grammar", jp: "文法" },
  { to: "/reader", label: "Reader", jp: "読書" },
  { to: "/listen", label: "Listening", jp: "聴解" },
  { to: "/speak", label: "Speaking", jp: "発音" },
  { to: "/practice", label: "JLPT practice", jp: "模試" },
  { to: "/planner", label: "Study plan", jp: "計画" },
  { to: "/inbox", label: "Lookup inbox", jp: "受信" },
  { to: "/scan", label: "Scan text", jp: "読取" },
  { to: "/dictionaries", label: "Dictionaries", jp: "辞書" },
  { to: "/graph", label: "Graph", jp: "関係" },
  { to: "/progress", label: "Progress", jp: "進歩" },
  { to: "/settings", label: "Settings", jp: "設定" },
];

export function App() {
  const pending = useOutboxCount();
  const { pathname } = useLocation();
  const focus = pathname.startsWith("/review");
  const [signedOut, setSignedOut] = useState(false);
  // Saves native recordings for new words in the background when that option is on (Settings).
  useEffect(() => startOfflineAudioSync(), []);
  // Study reminders (Settings): keeps the next week scheduled.
  useEffect(() => startReminders(), []);
  useEffect(() => {
    const on = () => setSignedOut(true);
    window.addEventListener("jhq-signed-out", on);
    return () => window.removeEventListener("jhq-signed-out", on);
  }, []);
  if (signedOut) return <SignIn />;

  return (
    <div className="flex h-full">
      <nav className="hidden md:flex w-48 shrink-0 flex-col border-r border-line bg-panel" aria-label="Main">
        <div className="flex items-center gap-2 px-4 h-14 border-b border-line">
          <img src="/icon.svg" alt="" className="size-6" />
          <span className="font-semibold">Japanese HQ</span>
        </div>
        <ul className="p-2 space-y-0.5">
          {NAV.map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cx("flex items-center justify-between rounded-md px-3 h-9 text-sm", isActive ? "bg-paper font-medium text-ink" : "text-ink-soft hover:bg-paper")
                }
              >
                {n.label}
                <span className="jp text-xs text-ink-faint">{n.jp}</span>
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="mt-auto p-3 text-[11px] text-ink-faint space-y-2">
          <SessionChip />
          {pending > 0 && <p className="text-m-learning">{pending} review{pending > 1 ? "s" : ""} waiting to sync</p>}
          <ThemeToggle />
        </div>
      </nav>

      <main className={cx("flex-1 min-w-0 overflow-y-auto", !focus && "pb-16 md:pb-0")}>
        <SessionChip className="md:hidden fixed right-3 bottom-[4.5rem] z-20 shadow-sm" />
        {pending > 0 && (
          <div className="md:hidden bg-m-learning/15 text-[12px] px-4 py-1">{pending} review{pending > 1 ? "s" : ""} waiting to sync</div>
        )}
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/review" element={<Review />} />
          <Route path="/kanji" element={<KanjiBrowser />} />
          <Route path="/kanji/:literal" element={<KanjiPage />} />
          <Route path="/graph" element={<Suspense fallback={null}><GraphPage /></Suspense>} />
          <Route path="/dictionary" element={<Dictionary />} />
          <Route path="/word/:id" element={<WordPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/grammar" element={<GrammarList />} />
          <Route path="/grammar/:id" element={<GrammarPage />} />
          <Route path="/more" element={<More />} />
          <Route path="/reader/*" element={<Reader />} />
          <Route path="/listen" element={<Listen />} />
          <Route path="/speak" element={<Speak />} />
          <Route path="/practice/*" element={<Practice />} />
          <Route path="/planner" element={<Planner />} />
          <Route path="/dictionaries" element={<Dictionaries />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/scan" element={<Suspense fallback={null}><Scan /></Suspense>} />
          <Route path="/kana/*" element={<Kana />} />
          <Route path="/basics/*" element={<Basics />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="*" element={<div className="p-6">Not found.</div>} />
        </Routes>
      </main>

      {!focus && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-20 grid grid-cols-5 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]" aria-label="Main">
          {[...NAV.filter((n) => n.mobile), { to: "/more", label: "More", jp: "他", end: false }].map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => cx("flex flex-col items-center justify-center h-14 text-[11px]", isActive ? "text-accent" : "text-ink-soft")}
            >
              <span className="jp text-[17px] leading-tight">{n.jp}</span>
              {n.label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}

function More() {
  return (
    <div className="p-4 max-w-md mx-auto">
      <h1 className="text-xl font-semibold mb-3">More</h1>
      <ul className="rounded-lg border border-line bg-panel divide-y divide-line">
        {NAV.filter((n) => !n.mobile).map((n) => (
          <li key={n.to}>
            <NavLink to={n.to} className="flex items-center justify-between px-4 h-12">
              {n.label}<span className="jp text-ink-faint">{n.jp}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Shown only when the server was started with JHQ_TOKEN and this device has no session cookie.
function SignIn() {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/login", { body: { token } });
      location.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <form onSubmit={submit} className="max-w-xs mx-auto mt-24 px-4 space-y-3">
      <h1 className="text-lg font-semibold">Japanese HQ</h1>
      <p className="text-sm text-ink-soft">Enter the access token set on the server (JHQ_TOKEN).</p>
      <input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoFocus aria-label="Access token"
        className="w-full h-10 rounded-md border border-line bg-panel px-3 outline-none focus:border-ink-faint" />
      {error && <p className="text-sm text-accent">{error}</p>}
      <Button variant="primary" type="submit" className="w-full h-10">Sign in</Button>
    </form>
  );
}

export function ThemeToggle() {
  const toggle = () => {
    const dark = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("jhq.theme", dark ? "dark" : "light");
  };
  return (
    <button onClick={toggle} className="hover:text-ink">
      Toggle light / dark
    </button>
  );
}
