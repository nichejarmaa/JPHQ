// A mock exam in progress, as it is kept on the device.
import type { ExamForm, ExamId } from "./types.ts";

export interface Attempt {
  id: string; exam: ExamId; mock: number; seed: number; startedAt: number;
  part: number; partAt: number | null; // null: waiting to start a part that has its own clock
  screen: number; answers: Record<string, number>; ms: Record<string, number>; plays: Record<string, number>; flags: string[];
}

/** On to the next part. `from` is the part being ended, so ending it twice (a double tap, or the clock and a tap) moves on once. */
export const nextPart = (a: Attempt, f: ExamForm, from: number): Attempt =>
  a.part !== from || from + 1 >= f.parts.length ? a : { ...a, part: from + 1, screen: 0, partAt: f.parts[from + 1].minutes ? null : a.partAt };

/** When time runs out: this part's own clock, or the whole exam's. */
export function deadline(a: Attempt, f: ExamForm): number | null {
  const own = f.parts[a.part].minutes;
  return own ? (a.partAt === null ? null : a.partAt + own * 60_000) : a.startedAt + f.minutes * 60_000;
}
