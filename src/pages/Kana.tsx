import { NavLink, Route, Routes } from "react-router-dom";
import { Page, cx } from "../components/ui.tsx";
import { KanaChart } from "./kana/KanaChart.tsx";
import { SpeedDrill } from "./kana/SpeedDrill.tsx";
import { WordDrill } from "./kana/WordDrill.tsx";

// Kana: the chart (study + mastery), a timed reading drill and reading real words.
export function Kana() {
  const tab = (to: string, label: string, end = false) => (
    <NavLink to={to} end={end} className={({ isActive }) => cx("px-3 h-8 inline-flex items-center rounded-md text-sm", isActive ? "bg-panel border border-line font-medium" : "text-ink-soft hover:bg-panel")}>
      {label}
    </NavLink>
  );
  return (
    <Page title={<>Kana <span className="jp text-ink-faint font-normal text-base">ひらがな・カタカナ</span></>}
      actions={<div className="flex gap-1">{tab("/kana", "Chart", true)}{tab("/kana/drill", "Speed drill")}{tab("/kana/words", "Read words")}</div>}>
      <Routes>
        <Route index element={<KanaChart />} />
        <Route path="drill" element={<SpeedDrill />} />
        <Route path="words" element={<WordDrill />} />
      </Routes>
    </Page>
  );
}
