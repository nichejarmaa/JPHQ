// Basics: the foundations hub and its drills (particles, conjugation, numbers & time, keigo).
import { Route, Routes } from "react-router-dom";
import { BasicsHub } from "./basics/Hub.tsx";
import { ParticleDrill } from "./basics/Particles.tsx";
import { ConjugationDrill } from "./basics/Conjugation.tsx";
import { NumbersDrill } from "./basics/Numbers.tsx";
import { KeigoDrill } from "./basics/Keigo.tsx";

export function Basics() {
  return (
    <Routes>
      <Route index element={<BasicsHub />} />
      <Route path="particles" element={<ParticleDrill />} />
      <Route path="conjugation" element={<ConjugationDrill />} />
      <Route path="numbers" element={<NumbersDrill />} />
      <Route path="keigo" element={<KeigoDrill />} />
      <Route path="*" element={<div className="p-6">Not found.</div>} />
    </Routes>
  );
}
