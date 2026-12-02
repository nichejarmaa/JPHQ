// Cross-device sync: two (or three) devices, each with its own in-memory database, exchanging op
// files through an in-memory repo. See docs/SYNC.md.
import { describe, expect, it } from "vitest";
import { fixtureDb, uid, WORDS } from "./fixture.ts";
import type { DB } from "../server/core/db.ts";
import { itemCards, refreshScheduler, removeItem, setCardStatus, submitReview } from "../server/srs.ts";
import { studyKanji, studyWord } from "../server/learn.ts";
import { updateSettings } from "../server/settings.ts";
import { rescheduleCard, resetCard } from "../server/progress.ts";
import { addText, mineSentence, saveProgress } from "../server/reader.ts";
import { ensureExampleTemplate, saveTemplate, setPlan } from "../server/study.ts";
import { logPractice } from "../server/basics/log.ts";
import { addToInbox } from "../server/routes/inbox.ts";
import { syncRoutes } from "../server/routes/sync.ts";
import { applyOps } from "../server/sync/apply.ts";
import { setSyncConfig, startAutoSync, syncNow, syncStatus, type SyncResult } from "../server/sync/engine.ts";
import { memoryTransport, opFileSchema, type Op } from "../server/sync/ops.ts";

const DAY = 86_400_000;
const T0 = Date.now() - 120 * DAY;
const KAZAN = Number(WORDS.kazan.id);
const sleep = (ms = 5) => new Promise((r) => setTimeout(r, ms));

async function device(id: string) {
  const db = fixtureDb();
  db.prepare(`INSERT INTO settings (key, value) VALUES ('sync.deviceId', ?)`).run(JSON.stringify(id));
  await refreshScheduler(db);
  return db;
}

const card = (db: DB, kind: "kanji" | "vocab", ref: string, dim: string) => itemCards(db, kind, ref).find((c) => c.dimension === dim)!;
const review = (db: DB, c: { id: number }, rating: 1 | 2 | 3 | 4, at: number, mode: "scheduled" | "practice" = "scheduled") =>
  submitReview(db, { id: uid(), cardId: c.id, rating, reviewedAt: at, mode });

// Everything the learner would notice, keyed by natural keys (local ids differ per device).
function state(db: DB) {
  const all = (sql: string) => (db.prepare(sql).all() as Record<string, any>[]).map((r) => ({ ...r }));
  return {
    items: all(`SELECT kind, ref, notes, created_at FROM items ORDER BY kind, ref`),
    cards: all(`SELECT i.kind, i.ref, c.dimension, c.status, c.state, c.due_at, c.created_at, c.fsrs FROM cards c JOIN items i ON i.id = c.item_id
                ORDER BY i.kind, i.ref, c.dimension`).map((c): Record<string, any> => ({ ...c, fsrs: JSON.parse(c.fsrs) })),
    reviews: all(`SELECT r.id, i.kind, i.ref, c.dimension, r.rating, r.reviewed_at, r.mode, r.state_before, r.stability_after, r.due_after, r.params_at
                  FROM review_logs r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id ORDER BY r.id`),
    settings: all(`SELECT key, value FROM settings WHERE key NOT LIKE 'sync.%' ORDER BY key`),
    texts: all(`SELECT uid, title, body, position, finished_at, last_read_at FROM texts ORDER BY uid`),
    mined: all(`SELECT text, entry_ids FROM mined_sentences ORDER BY text`).map((m) => ({ ...m, entry_ids: (JSON.parse(m.entry_ids as string) as number[]).sort() })),
    templates: all(`SELECT name, weekdays, blocks FROM study_templates ORDER BY name`),
    plans: all(`SELECT day, blocks FROM study_plans ORDER BY day`),
    practice: all(`SELECT drill, key, correct, answer, at FROM practice_log ORDER BY at, drill, key`),
    inbox: all(`SELECT uid, text, handled_at FROM lookup_inbox ORDER BY uid`),
    fsrs: all(`SELECT created_at, weights, active FROM fsrs_params ORDER BY created_at`),
    cardEvents: all(`SELECT card_key, at, type, due FROM sync_card_events ORDER BY card_key, at`),
  };
}

const pending = (db: DB) => (db.prepare(`SELECT count(*) n FROM sync_outbox`).get() as { n: number }).n;

async function sync(db: DB, repo: ReturnType<typeof memoryTransport>) {
  const r = await syncNow(db, { transport: repo });
  expect(r.error).toBeNull();
  expect(r.opErrors).toEqual([]);
  return r;
}

// A and B start from the same synced state, then study separately ("offline": no sync) and sync
// in the given order. Both review the same card, change the same note and setting, etc.
async function divergeAndSync(order: ("A" | "B")[]) {
  const repo = memoryTransport();
  const A = await device("device-a");
  const B = await device("device-b");

  studyWord(A, KAZAN, { now: T0 });                       // 火山 + kanji 火 and 山
  const meaning = card(A, "vocab", String(KAZAN), "vocab_meaning");
  review(A, meaning, 3, T0 + 1 * DAY);
  review(A, meaning, 3, T0 + 2 * DAY);
  review(A, meaning, 3, T0 + 8 * DAY);
  review(A, card(A, "kanji", "火", "kanji_meaning"), 3, T0 + 1 * DAY);
  review(A, card(A, "kanji", "火", "kanji_meaning"), 3, T0 + 2 * DAY);
  await sync(A, repo);
  await sync(B, repo);
  expect(state(B)).toEqual(state(A));

  // ---- apart ----
  review(A, card(A, "vocab", String(KAZAN), "vocab_meaning"), 3, T0 + 40 * DAY);
  review(B, card(B, "vocab", String(KAZAN), "vocab_meaning"), 1, T0 + 41 * DAY);
  review(B, card(B, "vocab", String(KAZAN), "vocab_meaning"), 3, T0 + 41 * DAY + 10 * 60_000);
  review(B, card(B, "kanji", "山", "kanji_meaning"), 4, T0 + 42 * DAY, "practice");   // practice: never reschedules
  review(B, card(B, "kanji", "山", "kanji_meaning"), 3, T0 + 43 * DAY);
  review(B, card(B, "kanji", "山", "kanji_meaning"), 3, T0 + 45 * DAY);
  rescheduleCard(B, card(B, "kanji", "山", "kanji_meaning").id, Date.now() + 3 * DAY);
  resetCard(A, card(A, "kanji", "火", "kanji_meaning").id);
  setCardStatus(A, card(A, "vocab", String(KAZAN), "vocab_reading").id, "suspended");
  studyKanji(B, "木", { now: Date.now() });
  studyKanji(A, "木", { now: Date.now() - 1000 });         // the same item added on both: union
  A.prepare(`UPDATE items SET notes = 'from A' WHERE kind = 'kanji' AND ref = '火'`).run();
  updateSettings(B, { newPerDay: 30 });
  await sleep();
  B.prepare(`UPDATE items SET notes = 'from B (later)' WHERE kind = 'kanji' AND ref = '火'`).run();
  updateSettings(A, { newPerDay: 25 });
  const text = addText(A, { title: "散歩", body: "今日は山に行きます。" });
  saveProgress(A, text, { position: 3 });
  mineSentence(B, { text: "火山が噴火した。", entryIds: [KAZAN] });
  logPractice(A, { drill: "particle", key: "は", correct: true, answer: "は", expected: "は" });
  setPlan(B, "2026-12-03", [{ subject: "kanji", minutes: 15 }]);
  addToInbox(B, "噴火", "owocr");

  for (const d of order) await sync(d === "A" ? A : B, repo);
  return { A, B, repo };
}

describe("sync between two devices", () => {
  for (const order of [["A", "B", "A"], ["B", "A", "B"]] as ("A" | "B")[][]) {
    it(`converges after studying apart (sync order ${order.join(" → ")})`, async () => {
      const { A, B } = await divergeAndSync(order);
      const a = state(A), b = state(B);
      expect(b).toEqual(a);

      // The shared card has every scheduled review from both devices, replayed in time order.
      const key = String(KAZAN);
      const shared = a.reviews.filter((r) => r.ref === key && r.dimension === "vocab_meaning");
      expect(shared.map((r) => r.rating)).toEqual(expect.arrayContaining([3, 3, 3, 3, 1, 3]));
      const meaning = a.cards.find((c) => c.ref === key && c.dimension === "vocab_meaning")!;
      expect(meaning.fsrs.reps).toBe(6);
      expect(meaning.fsrs.lapses).toBe(1);
      expect(meaning.fsrs.cardId).toBe(`vocab:${key}:vocab_meaning`);
      // Practice reviews are kept but never moved the schedule; the reschedule after them applies.
      const yama = a.cards.find((c) => c.ref === "山" && c.dimension === "kanji_meaning")!;
      expect(yama.fsrs.reps).toBe(2);
      expect(a.reviews.some((r) => r.ref === "山" && r.mode === "practice")).toBe(true);
      expect(Math.abs((yama.due_at as number) - (Date.now() + 3 * DAY))).toBeLessThan(60_000);
      // The reset on A came after its reviews: a new card everywhere.
      expect(a.cards.find((c) => c.ref === "火" && c.dimension === "kanji_meaning")!.state).toBe(0);
      expect(a.cards.find((c) => c.dimension === "vocab_reading")!.status).toBe("suspended");
      // Last writer wins for values.
      expect(a.items.find((i) => i.ref === "火")!.notes).toBe("from B (later)");
      expect(a.settings.find((s) => s.key === "newPerDay")!.value).toBe("25");
      expect(a.items.filter((i) => i.ref === "木")).toHaveLength(1);
      expect(a.texts[0]).toMatchObject({ title: "散歩", position: 3 });
      expect(a.mined).toHaveLength(1);
      expect(a.plans).toHaveLength(1);
      expect(a.practice).toHaveLength(1);
      expect(a.inbox).toHaveLength(1);
    });
  }

  it("replays to exactly what the reviewing device computed (deterministic fuzz)", async () => {
    const repo = memoryTransport();
    const A = await device("device-a");
    await sync(A, repo);                             // capture on: these reviews travel as ops, not as a starting state
    studyWord(A, KAZAN, { now: T0 });
    const c = card(A, "vocab", String(KAZAN), "vocab_meaning");
    for (const [i, d] of [1, 3, 9, 25, 60, 100].entries()) review(A, c, i === 3 ? 1 : 3, T0 + d * DAY);
    expect(A.prepare(`SELECT count(*) n FROM sync_card_base`).get()).toEqual({ n: 0 });
    const before = A.prepare(`SELECT fsrs, due_at FROM cards WHERE id = ?`).get(c.id);
    const r = await sync(A, repo);
    // Pushing rebuilds A's reviewed cards from history; nothing may move.
    expect(r.rescheduledCards).toBe(0);
    expect(A.prepare(`SELECT fsrs, due_at FROM cards WHERE id = ?`).get(c.id)).toEqual(before);
    const B = await device("device-b");
    await sync(B, repo);
    expect(state(B).cards).toEqual(state(A).cards);
    // Long intervals are fuzzed, and the fuzz is the same on both devices.
    expect(JSON.parse((before as { fsrs: string }).fsrs).scheduledDays).toBeGreaterThan(3);
  });

  it("deletes are tombstones that only win over older adds", async () => {
    const repo = memoryTransport();
    const A = await device("device-a");
    const B = await device("device-b");
    studyKanji(A, "木");
    await sync(A, repo);
    await sync(B, repo);
    expect(itemCards(B, "kanji", "木")).toHaveLength(1);

    removeItem(B, "kanji", "木");
    await sync(B, repo);
    await sync(A, repo);
    expect(itemCards(A, "kanji", "木")).toHaveLength(0);

    await sleep();
    studyKanji(A, "木");                 // added again, after the delete
    await sync(A, repo);
    await sync(B, repo);
    expect(itemCards(B, "kanji", "木")).toHaveLength(1);

    // Older add (A) vs newer add + delete (B): the delete wins on both.
    studyKanji(A, "本");
    await sleep();
    studyKanji(B, "本");
    await sleep();
    removeItem(B, "kanji", "本");
    await sync(A, repo);
    await sync(B, repo);
    await sync(A, repo);
    expect(itemCards(A, "kanji", "本")).toHaveLength(0);
    expect(itemCards(B, "kanji", "本")).toHaveLength(0);
    expect(state(B)).toEqual(state(A));
  });

  it("applying the same ops again changes nothing", async () => {
    const { A, B, repo } = await divergeAndSync(["A", "B", "A"]);
    const before = state(B);
    const reviews = before.reviews.length;
    const ops: Op[] = [...repo.files.values()].flatMap((text) => {
      const f = opFileSchema.parse(JSON.parse(text));
      return f.ops.map((op) => ({ ...op, device: f.device }));
    });
    expect(applyOps(B, ops, { me: "device-b" }).applied).toBe(0); // all recorded as applied
    // Even forgetting what was applied and pulling everything again is harmless.
    B.exec(`DELETE FROM sync_applied; DELETE FROM sync_seen`);
    const r = await sync(B, repo);
    expect(r.pulledFiles).toBeGreaterThan(0);
    expect(state(B)).toEqual(before);
    expect(state(B).reviews).toHaveLength(reviews);
    expect(state(B)).toEqual(state(A));
  });

  it("doesn't capture what it applies, but captures local changes", async () => {
    const repo = memoryTransport();
    const A = await device("device-a");
    const B = await device("device-b");
    studyWord(A, KAZAN);
    expect(pending(A)).toBe(0);                     // capture starts with the first sync
    await sync(A, repo);
    await sync(B, repo);
    expect(pending(B)).toBe(0);                     // nothing echoed back
    expect(B.prepare(`SELECT applying, enabled FROM sync_control`).get()).toEqual({ applying: 0, enabled: 1 });
    review(B, card(B, "kanji", "火", "kanji_meaning"), 3, Date.now());
    expect(B.prepare(`SELECT type FROM sync_outbox`).all()).toEqual([{ type: "review" }]);
    updateSettings(B, { furigana: "never" });
    setSyncConfig(B, { deviceName: "Phone" });      // device-local: not captured
    expect(pending(B)).toBe(2);
  });

  it("restores everything on a brand-new device", async () => {
    const { A, repo } = await divergeAndSync(["A", "B", "A"]);
    const C = await device("device-c");
    const r = await sync(C, repo);
    expect(r.pulledFiles).toBeGreaterThan(0);
    expect(state(C)).toEqual(state(A));
    expect(pending(C)).toBe(0);
  });

  it("a fresh install doesn't overwrite the repo with its defaults", async () => {
    const repo = memoryTransport();
    const A = await device("device-a");
    ensureExampleTemplate(A);
    saveTemplate(A, { id: 1, name: "Default", weekdays: [0, 1, 2, 3, 4, 5, 6], blocks: [{ subject: "reading", minutes: 45 }] });
    updateSettings(A, { newPerDay: 7 });
    await sync(A, repo);
    await sleep();
    const B = await device("device-b");
    ensureExampleTemplate(B);                       // the new install's own example template (newer)
    updateSettings(B, { newPerDay: 20 });
    await sync(B, repo);
    await sync(A, repo);
    for (const d of [A, B]) {
      expect(JSON.parse(state(d).templates[0].blocks as string)).toMatchObject([{ subject: "reading", minutes: 45 }]);
      expect(state(d).settings.find((s) => s.key === "newPerDay")!.value).toBe("7");
    }
    expect(state(B)).toEqual(state(A));
  });

  it("keeps changes queued while offline", async () => {
    const repo = memoryTransport();
    const A = await device("device-a");
    await sync(A, repo);
    studyKanji(A, "木");
    const queued = pending(A);
    expect(queued).toBeGreaterThan(0);
    repo.offline = true;
    const r = await syncNow(A, { transport: repo });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/offline/i);
    expect(pending(A)).toBe(queued);
    expect(syncStatus(A).lastError).toMatch(/offline/i);
    repo.offline = false;
    expect((await sync(A, repo)).pushedOps).toBe(queued);
    expect(pending(A)).toBe(0);
    expect(syncStatus(A).lastError).toBeNull();
  });

  it("never lets the token leave the device", async () => {
    const repo = memoryTransport();
    const A = await device("device-a");
    const secret = "github_pat_SECRET0123456789";
    setSyncConfig(A, { token: secret, deviceName: "Desk" });
    studyWord(A, KAZAN);
    await sync(A, repo);
    setSyncConfig(A, { token: secret + "x" });       // a changed token isn't sent either
    updateSettings(A, { newPerDay: 11 });
    await sync(A, repo);
    const everything = [...repo.files.values()].join("\n");
    expect(everything).not.toContain("SECRET");
    expect(everything).not.toMatch(/"sync\./);
    expect(JSON.stringify(syncStatus(A))).not.toContain("SECRET");
    expect(syncStatus(A).tokenSaved).toBe(true);
    // A remote op that tries to set a device-local key is ignored.
    applyOps(A, [{ id: "evil:1", device: "evil", seq: 1, at: Date.now() + DAY, type: "setting", data: { key: "sync.token", value: '"stolen"' } }], { me: "device-a" });
    expect(JSON.parse((A.prepare(`SELECT value FROM settings WHERE key = 'sync.token'`).get() as { value: string }).value)).toBe(secret + "x");
  });

  it("syncs in the background once a token is set", async () => {
    const repo = memoryTransport();
    const A = await device("device-a");
    studyKanji(A, "木");
    const results: SyncResult[] = [];
    const idle = startAutoSync(A, 60_000, { firstDelayMs: 0, onResult: (r) => results.push(r) });
    await sleep(20);
    idle();
    expect(results).toEqual([]);                    // no token: nothing happens
    const stop = startAutoSync(A, 60_000, { firstDelayMs: 0, transport: () => repo, onResult: (r) => results.push(r) });
    for (let i = 0; i < 50 && !results.length; i++) await sleep(10);
    stop();
    expect(results[0]).toMatchObject({ ok: true });
    expect(repo.files.size).toBe(1);
  });

  it("serves status, config and sync over /api/sync", async () => {
    const repo = memoryTransport();
    const A = await device("device-a");
    const app = syncRoutes(A, { transport: () => repo });
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await app.request(path, { method, body: body ? JSON.stringify(body) : undefined, headers: { "content-type": "application/json" } });
      return { status: res.status, body: await res.json() };
    };
    let s = await call("GET", "/status");
    expect(s.body).toMatchObject({ repo: "nichejarmaa/jphq-sync", deviceId: "device-a", tokenSaved: false, pending: 0, started: false, lastSync: null });
    s = await call("PUT", "/config", { token: "github_pat_abc", deviceName: "Desk PC" });
    expect(s.body).toMatchObject({ tokenSaved: true, deviceName: "Desk PC" });
    expect(JSON.stringify(s.body)).not.toContain("github_pat_abc");
    expect((await call("PUT", "/config", { repo: "not a repo" })).status).toBe(400);
    studyKanji(A, "木");
    const r = await call("POST", "/now");
    expect(r.body).toMatchObject({ ok: true, error: null, status: { pending: 0, started: true } });
    expect(r.body.pushedOps).toBeGreaterThan(0);
    // Pointing at another repo starts over: a new device id, everything uploaded again.
    s = await call("PUT", "/config", { repo: "someone/other-repo" });
    expect(s.body).toMatchObject({ repo: "someone/other-repo", started: false, lastSync: null });
    expect(s.body.deviceId).not.toBe("device-a");
  });
});
