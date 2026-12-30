// Exams other than the JLPT: JFT-Basic and the SSW1 car mechanic exam. Loaded only when opened.
import { Route, Routes } from "react-router-dom";
import { EXAM_SECTIONS } from "../lib/examSections.ts";
import { Auto } from "./exams/Auto.tsx";
import { Jft } from "./exams/Jft.tsx";

export function Exams() {
  return (
    <Routes>
      {EXAM_SECTIONS.auto && <Route path="auto/*" element={<Auto />} />}
      {EXAM_SECTIONS.jft && <Route path="jft/*" element={<Jft />} />}
      <Route path="*" element={<div className="p-6">Not found.</div>} />
    </Routes>
  );
}
