// Personal FSRS weights: fitted to the learner's own scheduled reviews with the FSRS optimizer
// (fsrs-rs via @open-spaced-repetition/binding), checked against the weights in use, and only
// activated when they predict the learner's recalls better. Model: FSRS-6 with short-term
// (same-day) reviews, matching the scheduler in srs.ts.
import { computeParameters, evaluateWithTimeSeriesSplits, FSRSBinding, FSRSBindingItem, FSRSBindingReview } from "@open-spaced-repetition/binding";
import { clipFSRS6Parameters, FSRS6_DEFAULT_WEIGHTS } from "ts-fsrs/models/fsrs-6";
import { json, tx, type DB } from "./core/db.ts";
import { dayStart, HttpError, refreshScheduler, SCHEDULER_OPTIONS } from "./srs.ts";
import { getSettings } from "./settings.ts";

const DAY = 86_400_000;
const OPTIONS = {
  modelVersion: "FSRS-6" as const,
  enableShortTerm: SCHEDULER_OPTIONS.enableShortTerm,
  numRelearningSteps: SCHEDULER_OPTIONS.relearningSteps.length,
};

// How much history is needed before a personal fit is attempted. FSRS guidance: with fewer than a
// few hundred reviews the defaults (fitted on millions of Anki reviews) predict better than a fit;
// the history also has to span enough days to contain real intervals, not just learning steps.
export const MIN_TRAINING_REVIEWS = 400; // reviews after at least one day's gap (what FSRS learns from)
export const MIN_HISTORY_DAYS = 14;
export const MIN_CARDS = 50;

export interface Metrics { logLoss: number; rmse: number }
export interface FitMetrics {
  current: Metrics & { source: "default" | "personal" };
  defaults: Metrics;        // the FSRS-6 defaults on the same reviews
  fitted: Metrics;          // fitted weights on the same reviews (in-sample)
  outOfSample: Metrics;     // time-series splits: fit on earlier reviews, predict later ones
  cards: number;
  totalReviews: number;
  spanDays: number;
}

// One FSRSItem per review to be predicted: the card's earlier reviews plus that review, with
// delta_t in whole study days (the rollover hour starts a day). Same-day reviews are kept with
// delta_t = 0 (short-term memory), not merged. A card's sequence starts at its first review as a
// new card (state_before = 0); a reset ("forget") starts a new sequence. Items whose last review
// is on the same day as the previous one aren't long-term predictions and are left out.
export function trainingItems(db: DB, o: { build?: boolean } = {}) {
  const build = o.build ?? true; // false: only count (no native objects), for the status view
  const { rolloverHour } = getSettings(db);
  const logs = db.prepare(
    `SELECT card_id, rating, reviewed_at, state_before FROM review_logs WHERE mode = 'scheduled' ORDER BY card_id, reviewed_at, created_at`,
  ).all() as { card_id: number; rating: number; reviewed_at: number; state_before: number | null }[];

  const items: FSRSBindingItem[] = [];
  let count = 0;
  let cards = 0, totalReviews = 0, first = Infinity, last = -Infinity;
  const flush = (seq: typeof logs) => {
    if (seq.length < 2) return;
    let prevDay = 0;
    let usable = false;
    const deltas = seq.map((r, i) => {
      const day = dayStart(r.reviewed_at, rolloverHour);
      const delta = i === 0 ? 0 : Math.max(0, Math.round((day - prevDay) / DAY));
      prevDay = day;
      return delta;
    });
    const reviews = build ? seq.map((r, i) => new FSRSBindingReview(r.rating, deltas[i])) : [];
    for (let i = 1; i < seq.length; i++) {
      if (deltas[i] === 0) continue;
      count++;
      usable = true;
      if (build) items.push(new FSRSBindingItem(reviews.slice(0, i + 1)));
    }
    if (usable) {
      cards++;
      totalReviews += seq.length;
      first = Math.min(first, seq[0].reviewed_at);
      last = Math.max(last, seq[seq.length - 1].reviewed_at);
    }
  };
  let seq: typeof logs = [];
  for (const r of logs) {
    if (seq.length && seq[0].card_id !== r.card_id) { flush(seq); seq = []; }
    if (r.state_before === 0) { flush(seq); seq = [r]; continue; } // new card (or reset): a fresh sequence
    if (seq.length) seq.push(r); // reviews without their start (shouldn't happen) are skipped
  }
  flush(seq);
  return { items, count, cards, totalReviews, spanDays: count ? (last - first) / DAY : 0 };
}

function readiness(t: { count: number; cards: number; spanDays: number }) {
  const missing: string[] = [];
  if (t.count < MIN_TRAINING_REVIEWS) missing.push(`${MIN_TRAINING_REVIEWS - t.count} more reviews made a day or more after the card's previous review (${t.count} of ${MIN_TRAINING_REVIEWS})`);
  if (t.spanDays < MIN_HISTORY_DAYS) missing.push(`history over at least ${MIN_HISTORY_DAYS} days (${Math.floor(t.spanDays)} so far)`);
  if (t.cards < MIN_CARDS) missing.push(`reviews on at least ${MIN_CARDS} cards (${t.cards} so far)`);
  return { ready: missing.length === 0, trainingReviews: t.count, cards: t.cards, spanDays: Math.floor(t.spanDays), missing };
}

interface ParamsRow { id: number; weights: string; reviews: number; metrics: string | null; active: number; created_at: number }

export function activeParams(db: DB) {
  return db.prepare(`SELECT * FROM fsrs_params WHERE active = 1 ORDER BY id DESC LIMIT 1`).get() as ParamsRow | undefined;
}

const shape = (r: ParamsRow) => ({
  id: r.id, weights: json<number[]>(r.weights), reviews: r.reviews, metrics: json<(FitMetrics & { decision?: string }) | null>(r.metrics),
  active: !!r.active, createdAt: r.created_at,
});

// What the scheduler uses now, the last optimisation attempt, and whether there's enough history.
export function fsrsStatus(db: DB) {
  const active = activeParams(db);
  const last = db.prepare(`SELECT * FROM fsrs_params ORDER BY id DESC LIMIT 1`).get() as ParamsRow | undefined;
  return {
    source: active ? ("personal" as const) : ("default" as const),
    weights: active ? json<number[]>(active.weights) : [...FSRS6_DEFAULT_WEIGHTS],
    active: active ? shape(active) : null,
    lastAttempt: last && last.id !== active?.id ? shape(last) : null,
    readiness: readiness(trainingItems(db, { build: false })),
    thresholds: { reviews: MIN_TRAINING_REVIEWS, days: MIN_HISTORY_DAYS, cards: MIN_CARDS },
    model: "FSRS-6",
  };
}

let running = false;

export type OptimizeResult =
  | { status: "insufficient"; message: string; readiness: ReturnType<typeof readiness> }
  | { status: "activated" | "kept"; message: string; weights: number[]; metrics: FitMetrics; reviews: number };

// Fits weights to the review history and activates them only if they beat the weights in use on
// log loss over the same reviews without a worse RMSE, and fitting also beats the defaults out of
// sample (time-series splits: fit on earlier reviews, score the later ones).
export async function optimize(db: DB, now = Date.now()): Promise<OptimizeResult> {
  if (running) throw new HttpError(409, "An optimisation is already running.");
  running = true;
  try {
    const t = trainingItems(db);
    const ready = readiness(t);
    if (!ready.ready) {
      return { status: "insufficient", readiness: ready, message: `Not enough review history yet to fit personal parameters: needs ${ready.missing.join("; ")}. The default FSRS-6 parameters stay in use.` };
    }
    const fitted = clipFSRS6Parameters(await computeParameters(t.items, OPTIONS), OPTIONS.numRelearningSteps, OPTIONS.enableShortTerm);
    if (fitted.length !== FSRS6_DEFAULT_WEIGHTS.length || !fitted.every(Number.isFinite)) throw new Error("The optimizer returned invalid weights.");
    const active = activeParams(db);
    const currentWeights = active ? json<number[]>(active.weights) : [...FSRS6_DEFAULT_WEIGHTS];
    const ev = (w: number[]) => { const e = new FSRSBinding(w).evaluate(t.items); return { logLoss: e.logLoss, rmse: e.rmseBins }; };
    const oos = await evaluateWithTimeSeriesSplits(t.items, OPTIONS);
    const defaults = ev([...FSRS6_DEFAULT_WEIGHTS]);
    const metrics: FitMetrics = {
      current: { ...(active ? ev(currentWeights) : defaults), source: active ? "personal" : "default" },
      defaults,
      fitted: ev(fitted),
      outOfSample: { logLoss: oos.logLoss, rmse: oos.rmseBins },
      cards: t.cards, totalReviews: t.totalReviews, spanDays: Math.floor(t.spanDays),
    };
    // Same reviews: fitted vs current. Out of sample: does fitting at all beat the defaults when
    // predicting later reviews from earlier ones? (Compared with the defaults, not with earlier
    // personal weights, which were fitted on much of this same history and would look too good.)
    const reasons: string[] = [];
    if (!(metrics.fitted.logLoss < metrics.current.logLoss)) reasons.push("the fitted parameters don't predict your answers better than the current ones (log loss)");
    if (metrics.fitted.rmse > metrics.current.rmse) reasons.push("calibration (RMSE) would get worse");
    if (!(metrics.outOfSample.logLoss < metrics.defaults.logLoss)) reasons.push("parameters fitted on your earlier reviews didn't predict your later ones better than the defaults (time-series check), so a fit isn't reliable yet");
    const better = reasons.length === 0;
    const current = active ? "your current personal parameters" : "the default parameters";
    const message = better
      ? `Activated personal parameters fitted on ${t.items.length} reviews of ${t.cards} cards. Existing cards keep their memory state; your next reviews use the new parameters.`
      : `Kept ${current}: ${reasons.join("; ")}.`;
    tx(db, () => {
      if (better) db.prepare(`UPDATE fsrs_params SET active = 0 WHERE active = 1`).run();
      db.prepare(`INSERT INTO fsrs_params (weights, reviews, metrics, active, created_at) VALUES (?,?,?,?,?)`)
        .run(JSON.stringify(fitted), t.items.length, JSON.stringify({ ...metrics, decision: message }), better ? 1 : 0, now);
    });
    if (better) await refreshScheduler(db);
    return { status: better ? "activated" : "kept", message, weights: fitted, metrics, reviews: t.items.length };
  } finally {
    running = false;
  }
}

// Back to the FSRS-6 defaults. Fitted rows stay (inactive) as a record.
export async function resetParams(db: DB) {
  db.prepare(`UPDATE fsrs_params SET active = 0 WHERE active = 1`).run();
  await refreshScheduler(db);
  return fsrsStatus(db);
}
