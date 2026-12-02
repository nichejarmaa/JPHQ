// JLPT practice (/practice/*): start screen with readiness and history, test-taking, results.
import { Route, Routes } from "react-router-dom";
import { PracticeHome } from "./practice/Home.tsx";
import { TakeTest } from "./practice/TakeTest.tsx";
import { Results } from "./practice/Results.tsx";

export function Practice() {
  return (
    <Routes>
      <Route path="test/:id" element={<TakeTest />} />
      <Route path="test/:id/results" element={<Results />} />
      <Route path="*" element={<PracticeHome />} />
    </Routes>
  );
}
