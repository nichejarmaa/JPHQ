import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { FSRS6_DEFAULT_WEIGHTS, clipFSRS6Parameters } from "ts-fsrs/models/fsrs-6";
import type { DB } from "../server/db.ts";
import { addItem, itemCards, refreshScheduler, schedulerWeights, submitReview } from "../server/srs.ts";
import { fsrsStatus, optimize, resetParams, trainingItems, MIN_TRAINING_REVIEWS } from "../server/optimizer.ts";
import { fixtureDb, uid } from "./fixture.ts";

const DAY = 86_400_000;
const MIN = 60_000;

let db: DB;
beforeEach(() => { db = fixtureDb(); });
afterEach(async () => { await refreshScheduler(fixtureDb()); }); // back to the default scheduler

// A simulated learner who remembers far better than the FSRS defaults expect (97% at every due
// date), reviewing each card when it falls due over `days` days.
function simulate(cards: number, days: number, recall = 0.97) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const end = Date.now() - DAY;
  const start = end - days * DAY;
  for (let i = 0; i < cards; i++) {
    const t0 = start + (i % 10) * DAY;
    addItem(db, "grammar", `g${i}`, { dimensions: ["grammar_meaning"], now: t0 });
    const cardId = itemCards(db, "grammar", `g${i}`)[0].id;
    let t = t0;
    let lastState = 0;
    while (t < end) {
      const rating = lastState === 2 ? (rnd() < recall ? 3 : 1) : 3;
      const r = submitReview(db, { id: uid(), cardId, rating, reviewedAt: t });
      if (r.duplicate) throw new Error("duplicate");
      lastState = r.state;
      t = Math.max(r.dueAt, t + MIN);
    }
  }
}

describe("FSRS optimiser", () => {
  it("refuses with too little history and says what is missing", async () => {
    simulate(5, 20);
    const r = await optimize(db);
    expect(r.status).toBe("insufficient");
    expect(r.message).toMatch(/more reviews/);
    expect(r.message).toMatch(/at least 50 cards/);
    expect((db.prepare(`SELECT count(*) n FROM fsrs_params`).get() as { n: number }).n).toBe(0);
    expect(fsrsStatus(db)).toMatchObject({ source: "default", readiness: { ready: false } });
  });

  it("builds FSRS items: first review at delta 0, only long-term reviews are predicted", () => {
    simulate(3, 30);
    const t = trainingItems(db);
    expect(t.items.length).toBe(t.count);
    for (const item of t.items) {
      expect(item.reviews[0].deltaT).toBe(0);
      expect(item.reviews.at(-1)!.deltaT).toBeGreaterThan(0);
    }
    // Same-day learning steps are kept (delta 0), not merged.
    expect(t.items[0].reviews.filter((r) => r.deltaT === 0).length).toBeGreaterThanOrEqual(2);
  });

  it("fits valid FSRS-6 weights on a large enough history, activates them when better, and resets", async () => {
    simulate(160, 90);
    expect(trainingItems(db, { build: false }).count).toBeGreaterThanOrEqual(MIN_TRAINING_REVIEWS);
    const r = await optimize(db);
    expect(r.status).not.toBe("insufficient");
    if (r.status === "insufficient") return;
    expect(r.weights).toHaveLength(21);
    expect(r.weights.every(Number.isFinite)).toBe(true);
    expect(clipFSRS6Parameters([...r.weights], 1, true)).toEqual(r.weights); // within model bounds
    expect(r.metrics.current.source).toBe("default");
    // This learner beats the defaults by a wide margin, so the fit should win.
    expect(r.status).toBe("activated");
    expect(r.metrics.fitted.logLoss).toBeLessThan(r.metrics.current.logLoss);
    expect(schedulerWeights()).toEqual(r.weights);
    expect(fsrsStatus(db)).toMatchObject({ source: "personal", active: { reviews: r.reviews } });

    // Nothing new to learn from: the active parameters are kept, and the attempt is recorded.
    const again = await optimize(db);
    expect(again.status).toBe("kept");
    expect(again.message).toMatch(/^Kept your current personal parameters/);
    expect(schedulerWeights()).toEqual(r.weights);

    const back = await resetParams(db);
    expect(back.source).toBe("default");
    expect(schedulerWeights()).toEqual(FSRS6_DEFAULT_WEIGHTS);
    expect(back.lastAttempt?.weights).toEqual(r.weights); // kept as a record, inactive
  }, 60_000);
});

describe("scheduler weights", () => {
  it("uses the active personal weights for new reviews, and the defaults otherwise", async () => {
    const w = [...FSRS6_DEFAULT_WEIGHTS];
    w[2] = 6; // initial stability after a first "Good"
    addItem(db, "kanji", "火", { dimensions: ["kanji_meaning", "kanji_onyomi"] });
    const [a, b] = itemCards(db, "kanji", "火");
    const first = (cardId: number) => {
      submitReview(db, { id: uid(), cardId, rating: 3, reviewedAt: Date.now() });
      return (db.prepare(`SELECT stability_after s FROM review_logs WHERE card_id = ?`).get(cardId) as { s: number }).s;
    };
    expect(first(a.id)).toBeCloseTo(FSRS6_DEFAULT_WEIGHTS[2], 4);

    db.prepare(`INSERT INTO fsrs_params (weights, reviews, active, created_at) VALUES (?, 500, 1, ?)`).run(JSON.stringify(w), Date.now());
    await refreshScheduler(db);
    expect(schedulerWeights()).toEqual(w);
    const cardBefore = itemCards(db, "kanji", "火").find((c) => c.id === a.id)!.fsrs;
    expect(first(b.id)).toBeCloseTo(6, 4);
    // Existing cards keep their memory state.
    expect(itemCards(db, "kanji", "火").find((c) => c.id === a.id)!.fsrs).toBe(cardBefore);

    db.prepare(`UPDATE fsrs_params SET active = 0`).run();
    await refreshScheduler(db);
    expect(schedulerWeights()).toEqual(FSRS6_DEFAULT_WEIGHTS);
  });
});
