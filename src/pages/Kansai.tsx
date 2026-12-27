// Kansai-ben: a separate track with its own phrases, schedule and progress (server/kansai/).
// Nothing done on these pages changes the normal course, and nothing there changes these.
import { Route, Routes } from "react-router-dom";
import { KansaiHome } from "./kansai/Home.tsx";
import { KansaiUnitPage } from "./kansai/Unit.tsx";
import { KansaiCards } from "./kansai/Cards.tsx";
import { KansaiConvert } from "./kansai/Convert.tsx";
import { KansaiTalkList, KansaiTalkPage } from "./kansai/Talk.tsx";
import { KansaiGuide } from "./kansai/Guide.tsx";

export function Kansai() {
  return (
    <Routes>
      <Route index element={<KansaiHome />} />
      <Route path="unit/:id" element={<KansaiUnitPage />} />
      <Route path="cards" element={<KansaiCards />} />
      <Route path="convert" element={<KansaiConvert />} />
      <Route path="talk" element={<KansaiTalkList />} />
      <Route path="talk/:id" element={<KansaiTalkPage />} />
      <Route path="guide" element={<KansaiGuide />} />
      <Route path="*" element={<div className="p-6">Not found.</div>} />
    </Routes>
  );
}
