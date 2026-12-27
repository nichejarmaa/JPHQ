// Basics: the foundations hub and its drills (particles, conjugation, numbers & time, keigo, sound
// pairs, loanwords, verb pairs, look-alike kanji, unscramble, word choice, sound words).
import { Route, Routes } from "react-router-dom";
import { BasicsHub } from "./basics/Hub.tsx";
import { ParticleDrill } from "./basics/Particles.tsx";
import { ConjugationDrill } from "./basics/Conjugation.tsx";
import { NumbersDrill } from "./basics/Numbers.tsx";
import { KeigoDrill } from "./basics/Keigo.tsx";
import { SoundsDrill } from "./basics/Sounds.tsx";
import { LoanwordsDrill } from "./basics/Loanwords.tsx";
import { VerbPairsDrill } from "./basics/VerbPairs.tsx";
import { LookalikeDrill } from "./basics/Lookalike.tsx";
import { UnscrambleDrill } from "./basics/Unscramble.tsx";
import { UsageDrill } from "./basics/Usage.tsx";

export function Basics() {
  return (
    <Routes>
      <Route index element={<BasicsHub />} />
      <Route path="particles" element={<ParticleDrill />} />
      <Route path="conjugation" element={<ConjugationDrill />} />
      <Route path="numbers" element={<NumbersDrill />} />
      <Route path="keigo" element={<KeigoDrill />} />
      <Route path="sounds" element={<SoundsDrill />} />
      <Route path="loanwords" element={<LoanwordsDrill />} />
      <Route path="verbpairs" element={<VerbPairsDrill />} />
      <Route path="lookalike" element={<LookalikeDrill />} />
      <Route path="unscramble" element={<UnscrambleDrill />} />
      <Route path="wordchoice" element={<UsageDrill key="wordchoice" drill="wordchoice" />} />
      <Route path="soundwords" element={<UsageDrill key="soundword" drill="soundword" />} />
      <Route path="*" element={<div className="p-6">Not found.</div>} />
    </Routes>
  );
}
