import { Route, Routes, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { api, useOutboxCount } from "./lib/api.ts";
import { Button, cx } from "./components/ui.tsx";
import { SessionChip } from "./components/SessionChip.tsx";
import { MorePage, Sidebar, TabBar, toggleTheme } from "./components/Nav.tsx";
import { Dashboard } from "./pages/Dashboard.tsx";
import { Review } from "./pages/Review.tsx";
import { KanjiBrowser } from "./pages/KanjiBrowser.tsx";
import { KanjiPage } from "./pages/KanjiPage.tsx";
import { lazy, Suspense } from "react";
// Cytoscape is most of the bundle; load it only when the graph is opened.
const GraphPage = lazy(() => import("./pages/GraphPage.tsx").then((m) => ({ default: m.GraphPage })));
// OCR (tesseract.js) likewise loads only when Scan text is opened.
const Scan = lazy(() => import("./pages/Scan.tsx").then((m) => ({ default: m.Scan })));
const Exams = lazy(() => import("./pages/Exams.tsx").then((m) => ({ default: m.Exams })));
const Kansai = lazy(() => import("./pages/Kansai.tsx").then((m) => ({ default: m.Kansai })));
import { Dictionary } from "./pages/Dictionary.tsx";
import { WordPage } from "./pages/WordPage.tsx";
import { Settings } from "./pages/Settings.tsx";
import { GrammarList, GrammarPage } from "./pages/Grammar.tsx";
import { Reader } from "./pages/Reader.tsx";
import { Listen } from "./pages/Listen.tsx";
import { Speak } from "./pages/Speak.tsx";
import { Convo } from "./pages/Convo.tsx";
import { Flash } from "./pages/Flash.tsx";
import { SavedDrills } from "./pages/SavedDrills.tsx";
import { Practice } from "./pages/Practice.tsx";
import { Planner } from "./pages/Planner.tsx";
import { Dictionaries } from "./pages/Dictionaries.tsx";
import { Inbox } from "./pages/Inbox.tsx";
import { Kana } from "./pages/Kana.tsx";
import { Basics } from "./pages/Basics.tsx";
import { Writing } from "./pages/Writing.tsx";
import { Radicals } from "./pages/Radicals.tsx";
import { Cards } from "./pages/Cards.tsx";
import { startOfflineAudioSync } from "./lib/offlineAudio.ts";
import { startReminders } from "./lib/reminders.ts";
import { startDesktopNav } from "./lib/historyNav.ts";
import { Progress } from "./pages/Progress.tsx";
import { NotepadPanel, NotepadWindow } from "./components/Notepad.tsx";


export function App() {
  const pending = useOutboxCount();
  const { pathname } = useLocation();
  const focus = pathname.startsWith("/review");
  const [signedOut, setSignedOut] = useState(false);
  // Saves native recordings for new words in the background when that option is on (Settings).
  useEffect(() => startOfflineAudioSync(), []);
  // Study reminders (Settings): keeps the next week scheduled.
  useEffect(() => startReminders(), []);
  // Alt+Left/Right and the mouse's side buttons, in the desktop window.
  useEffect(() => startDesktopNav(), []);
  useEffect(() => {
    const on = () => setSignedOut(true);
    window.addEventListener("jhq-signed-out", on);
    return () => window.removeEventListener("jhq-signed-out", on);
  }, []);
  if (signedOut) return <SignIn />;
  if (pathname === "/notepad") return <NotepadWindow />;

  return (
    <div className="flex h-full">
      <Sidebar pending={pending} />

      <main className={cx("flex-1 min-w-0 overflow-y-auto", !focus && "pb-[calc(4.25rem+env(safe-area-inset-bottom))] md:pb-0")}>
        <SessionChip className="md:hidden fixed right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 shadow-sm" />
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
          <Route path="/more" element={<MorePage />} />
          <Route path="/reader/*" element={<Reader />} />
          <Route path="/listen" element={<Listen />} />
          <Route path="/speak/*" element={<Speak />} />
          <Route path="/convo" element={<Convo />} />
          <Route path="/flash" element={<Flash />} />
          <Route path="/drills" element={<SavedDrills />} />
          <Route path="/practice/*" element={<Practice />} />
          <Route path="/planner" element={<Planner />} />
          <Route path="/dictionaries" element={<Dictionaries />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/scan" element={<Suspense fallback={null}><Scan /></Suspense>} />
          <Route path="/kana/*" element={<Kana />} />
          <Route path="/basics/*" element={<Basics />} />
          <Route path="/kansai/*" element={<Suspense fallback={null}><Kansai /></Suspense>} />
          <Route path="/exams/*" element={<Suspense fallback={null}><Exams /></Suspense>} />
          <Route path="/writing" element={<Writing />} />
          <Route path="/radicals/*" element={<Radicals />} />
          <Route path="/cards" element={<Cards />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="*" element={<div className="p-6">Not found.</div>} />
        </Routes>
      </main>

      {!focus && <TabBar />}
      <NotepadPanel />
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
  return (
    <button onClick={toggleTheme} className="hover:text-ink">
      Toggle light / dark
    </button>
  );
}
