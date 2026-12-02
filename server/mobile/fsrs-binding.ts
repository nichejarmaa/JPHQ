// Phone stand-in for @open-spaced-repetition/binding (native fsrs-rs, desktop only). Everything in
// server/optimizer.ts that only reads the database works as on the desktop (status, readiness,
// reset); fitting new weights is refused with an explanation. Fitted weights live in fsrs_params,
// so they reach the phone through sync.
import { HttpError } from "../srs.ts";

const DESKTOP_ONLY = "Personal FSRS parameters are fitted in the desktop app (the optimiser is native code). Once fitted there, they reach the phone through sync.";

export class FSRSBindingReview {
  constructor(_rating: number, _deltaT: number) {}
}
export class FSRSBindingItem {
  constructor(_reviews: FSRSBindingReview[]) {}
}
export class FSRSBinding {
  constructor(_weights: number[]) {}
  evaluate(_items: FSRSBindingItem[]): { logLoss: number; rmseBins: number } {
    throw new HttpError(501, DESKTOP_ONLY);
  }
}
export async function computeParameters(_items: FSRSBindingItem[], _o: unknown): Promise<number[]> {
  throw new HttpError(501, DESKTOP_ONLY);
}
export async function evaluateWithTimeSeriesSplits(_items: FSRSBindingItem[], _o: unknown): Promise<{ logLoss: number; rmseBins: number }> {
  throw new HttpError(501, DESKTOP_ONLY);
}
