// Kansai-ben: a separate track. Above all it must never touch the normal course; then its schedule
// (rebuilt from the log), syncing, the converter's rules and the content itself.
import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { api } from "../server/api.ts";
import { addItem, dayStart, itemCards, queue } from "../server/srs.ts";
import { progress } from "../server/progress.ts";
import { practiceStats } from "../server/basics/log.ts";
import { getSettings } from "../server/settings.ts";
import { answer, dueCount, finishTalk, NEW_CHOICES, newPerDay, overview, session, setNewPerDay, unitDetail } from "../server/kansai/track.ts";
import { check, converted, formsOf, KFORMS, KWORDS, normalize, question } from "../server/kansai/convert.ts";
import { KANSAI_MELODY, KANSAI_TALKS, KANSAI_UNITS } from "../shared/kansai.ts";
import { fixtureDb, WORDS } from "./fixture.ts";

const DAY = 86_400_000, MIN = 60_000;
const T0 = new Date(2026, 0, 10, 12).getTime(); // noon, so a few minutes later is the same study day
const cards = KANSAI_UNITS.flatMap((u) => u.cards);

describe("Kansai-ben stays apart", () => {
  it("leaves cards, reviews, the queue, settings and every normal progress view as they were", async () => {
    const db = fixtureDb();
    for (const w of [WORDS.yama, WORDS.hi]) addItem(db, "vocab", w.id);
    const now = Date.now();
    const tables = ["items", "cards", "review_logs", "fsrs_params", "audit_log", "practice_tests", "study_plans", "study_sessions"];
    const look = () => JSON.stringify({
      rows: tables.map((t) => db.prepare(`SELECT * FROM ${t}`).all()),
      queue: queue(db, { now, rng: () => 0.5 }), progress: progress(db, 90, now), stats: practiceStats(db, 30, now), settings: getSettings(db),
    });
    const before = look();

    for (const p of session(db, { now }).queue) answer(db, { key: p.key, rating: 3, now });
    answer(db, { key: "u:nen-nemui", action: "known", now });
    setNewPerDay(db, 12);
    await check(db, { word: "taberu", form: "neg", answers: ["食べへん"] }, now);
    finishTalk(db, "lunch", now);

    expect(overview(db, now).understand.started).toBeGreaterThan(0);
    expect(look()).toBe(before);
    // Everything it wrote: its own log rows and one setting.
    expect((db.prepare(`SELECT DISTINCT drill FROM practice_log ORDER BY drill`).all() as { drill: string }[]).map((r) => r.drill)).toEqual(["kansai", "kansai-convert", "kansai-talk"]);
    expect((db.prepare(`SELECT key FROM settings WHERE key LIKE 'kansai%'`).all() as { key: string }[]).map((r) => r.key)).toEqual(["kansai.newPerDay"]);
  });

  it("isn't changed by normal studying either", () => {
    const db = fixtureDb();
    const before = JSON.stringify(overview(db, T0));
    addItem(db, "vocab", WORDS.yama.id);
    db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES ('particle','は',1,'は','は',10,?)`).run(T0);
    expect(itemCards(db, "vocab", WORDS.yama.id).length).toBeGreaterThan(0);
    expect(JSON.stringify(overview(db, T0))).toBe(before);
  });
});

describe("its schedule", () => {
  let db: DB;
  beforeEach(() => { db = fixtureDb(); });
  const settle = (key: string, at = T0) => { answer(db, { key, rating: 3, now: at }); return answer(db, { key, rating: 3, now: at + 11 * MIN }); };

  it("introduces phrases in teaching order, a few a day", () => {
    const s = session(db, { now: T0 });
    expect(s.queue.map((p) => p.key)).toEqual(KANSAI_UNITS[0].cards.slice(0, 5).map((c) => `u:${c.id}`));
    expect(s.queue.every((p) => p.isNew)).toBe(true);
    for (const p of s.queue) settle(p.key);
    expect(session(db, { now: T0 + 20 * MIN }).queue.filter((p) => p.skill === "u")).toEqual([]);
    expect(session(db, { now: T0 + 20 * MIN, more: true }).queue.filter((p) => p.skill === "u")).toHaveLength(5);
    expect(session(db, { now: dayStart(T0) + DAY + MIN }).queue.filter((p) => p.skill === "u" && p.isNew)).toHaveLength(5);
  });

  it("asks you to say a phrase only once you understand it, and never the understand-only ones", () => {
    const heard = KANSAI_UNITS.find((u) => u.id === "akan")!.cards.find((c) => c.use === "hear")!;
    answer(db, { key: "u:akan", rating: 3, now: T0 });
    const says = (at: number) => session(db, { now: at, unit: "akan" }).queue.filter((p) => p.skill === "s").map((p) => p.key);
    expect(says(T0 + MIN)).toEqual([]);
    answer(db, { key: "u:akan", rating: 3, now: T0 + 11 * MIN });
    settle(`u:${heard.id}`);
    expect(says(T0 + 12 * MIN)).toEqual(["s:akan"]);
    expect(() => answer(db, { key: `s:${heard.id}`, rating: 3 })).toThrow("No such phrase");
  });

  it("keeps the two skills separate", () => {
    settle("u:akan");
    answer(db, { key: "s:akan", rating: 1, now: T0 + 20 * MIN });
    const c = unitDetail(db, "akan").cards.find((x) => x.id === "akan")!;
    expect([c.understand, c.say]).toEqual(["young", "learning"]);
  });

  it("spaces reviews out, brings back what you forget, and undoes a slip", () => {
    const first = settle("u:akan");
    expect(first.dueAt!).toBeGreaterThan(T0 + DAY);
    expect(session(db, { now: first.dueAt! }).queue[0].key).toBe("u:akan");
    const good = answer(db, { key: "u:akan", rating: 3, now: first.dueAt! });
    expect(good.dueAt! - first.dueAt!).toBeGreaterThan(first.dueAt! - T0);
    const slip = answer(db, { key: "u:akan", rating: 1, now: good.dueAt! });
    expect(slip.mastery).toBe("learning");
    expect(answer(db, { key: "u:akan", action: "undo", now: good.dueAt! + 1000 })).toEqual(good);
  });

  it("known skips a phrase, forget starts it over", () => {
    expect(answer(db, { key: "u:akan", action: "known", now: T0 }).mastery).toBe("known");
    expect(session(db, { now: T0, unit: "akan" }).queue.map((p) => p.key)).not.toContain("u:akan");
    expect(answer(db, { key: "u:akan", action: "forget", now: T0 + 1 }).mastery).toBe("none");
    expect(session(db, { now: T0 + 2, unit: "akan" }).queue.map((p) => p.key)).toContain("u:akan");
  });

  it("comes out the same on another device that has the same log, whatever order it arrived in", () => {
    settle("u:akan"); settle("u:chau", T0 + MIN); answer(db, { key: "s:akan", rating: 2, now: T0 + 30 * MIN });
    answer(db, { key: "u:chau", rating: 1, now: T0 + 5 * DAY }); answer(db, { key: "u:chau", action: "undo", now: T0 + 5 * DAY + 5 });
    const rows = db.prepare(`SELECT drill, key, correct, answer, expected, ms, at FROM practice_log`).all() as Record<string, string | number | null>[];
    const other = fixtureDb();
    const ins = other.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES (?,?,?,?,?,?,?)`);
    for (const r of rows.reverse()) { ins.run(...Object.values(r)); overview(other, T0); } // read in between: the cache must cope
    for (const at of [T0 + DAY, T0 + 10 * DAY]) expect(overview(other, at)).toEqual(overview(db, at));
    expect(unitDetail(other, "chau")).toEqual(unitDetail(db, "chau"));
  });

  it("notices log rows that disappear (a restored backup)", () => {
    settle("u:akan");
    expect(overview(db, T0).understand.started).toBe(1);
    db.exec(`DELETE FROM practice_log`);
    expect(overview(db, T0).understand.started).toBe(0);
  });

  it("has its own new-per-day setting", () => {
    expect(newPerDay(db)).toBe(5);
    setNewPerDay(db, 0);
    expect(dueCount(db, T0)).toEqual({ due: 0, fresh: 0 });
    expect(() => setNewPerDay(db, 7)).toThrow(NEW_CHOICES.join(", "));
  });
});

describe("the converter", () => {
  const to = (w: string, f: string) => { const c = converted(w, f); return [c.kansai, c.reading]; };
  it("makes the Osaka forms", () => {
    expect(to("iku", "neg")).toEqual(["行かへん", "いかへん"]);
    expect(to("kuru", "neg")).toEqual(["来えへん", "けえへん"]);
    expect(to("suru", "neg")).toEqual(["せえへん", "せえへん"]);
    expect(to("miru", "neg")).toEqual(["見いひん", "みいひん"]);
    expect(to("neru", "neg")).toEqual(["寝えへん", "ねえへん"]);
    expect(to("kau", "neg")).toEqual(["買わへん", "かわへん"]);
    expect(to("iku", "cant")).toEqual(["行かれへん", "いかれへん"]);
    expect(to("kuru", "cant")).toEqual(["来られへん", "こられへん"]);
    expect(to("taberu", "nen")).toEqual(["食べんねん", "たべんねん"]);
    expect(to("nomu", "ten")).toEqual(["飲んでん", "のんでん"]);
    expect(to("yomu", "taru")).toEqual(["読んだる", "よんだる"]);
    expect(to("nomu", "taraakan")).toEqual(["飲んだらあかん", "のんだらあかん"]);
    expect(to("suru", "naakan")).toEqual(["せなあかん", "せなあかん"]);
    expect(to("iu", "teharu")).toEqual(["言うてはる", "いうてはる"]);
    expect(to("takai", "adjneg")).toEqual(["高ない", "たかない"]);
    expect(to("gakusei", "yanen")).toEqual(["学生やねん", "がくせいやねん"]);
  });

  it("accepts the usual variants, in kanji or kana, but not the standard form or a wrong one", async () => {
    const db = fixtureDb();
    const ok = async (word: string, form: string, a: string) => (await check(db, { word, form, answers: [a], log: false })).correct;
    for (const a of ["行かへん", "いかへん", "行けへん", "行かん", "行かへん。"]) expect(await ok("iku", "neg", a), a).toBe(true);
    for (const a of ["けえへん", "けーへん", "きいひん", "こーへん", "こうへん", "来えへん"]) expect(await ok("kuru", "neg", a), a).toBe(true);
    for (const a of ["こうてん", "買うてん", "買ってん"]) expect(await ok("kau", "ten", a), a).toBe(true);
    expect(await ok("iu", "ten", "ゆうてん")).toBe(true);
    expect(await ok("oishii", "adjneg", "おいしゅうない")).toBe(true);
    for (const a of ["行かない", "行かひん", "行くへん", ""]) expect(await ok("iku", "neg", a), a).toBe(false);
    expect((db.prepare(`SELECT count(*) n FROM practice_log`).get() as { n: number }).n).toBe(0);
  });

  it("never counts the question itself as the answer", () => {
    for (const w of KWORDS) for (const f of formsOf(w)) {
      const c = converted(w.id, f);
      expect(c.accepted.has(normalize(c.standard)), `${w.id} ${f}`).toBe(false);
      expect(c.accepted.has(normalize(c.standardReading)), `${w.id} ${f}`).toBe(false);
      expect(c.accepted.has(normalize(c.kansai)) && c.accepted.has(normalize(c.reading))).toBe(true);
    }
  });

  it("asks every form, and only the ones chosen", () => {
    const db = fixtureDb();
    const seen = new Set(Array.from({ length: 600 }, (_, i) => question(db, { seed: i * 7919 }).form));
    expect([...seen].sort()).toEqual([...KFORMS].sort());
    for (let i = 0; i < 20; i++) expect(question(db, { seed: i, forms: ["neg"], last: "iku" })).toMatchObject({ form: "neg" });
  });
});

describe("the content", () => {
  it("has unique ids and complete, consistent entries", () => {
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
    expect(new Set(KANSAI_UNITS.map((u) => u.id)).size).toBe(KANSAI_UNITS.length);
    const kana = /^[ぁ-ゖー]+$/;
    for (const c of [...cards, ...KANSAI_TALKS.flatMap((t) => t.lines)]) {
      for (const x of [c.k, c.s, c.e]) expect(x.trim(), c.k).toBeTruthy();
      expect(c.r, c.k).toMatch(kana);
      // The kana in the phrase appears in its reading, in order (catches a reading left behind by an edit).
      let at = 0;
      const kanaOf = (x: string) => normalize(x).replace(/[^ぁ-ゖ]/g, "").replace(/う/g, "お"); // 買うて = こうて
      for (const ch of kanaOf(c.k)) { at = kanaOf(c.r).indexOf(ch, at) + 1; expect(at, `${c.k} / ${c.r}`).toBeGreaterThan(0); }
    }
    for (const m of KANSAI_MELODY) for (const [, r] of m.words) expect([...r].length + 1).toBe(m.osaka.length);
  });

  it("marks another area's or rough phrases as understand only", () => {
    expect(KANSAI_UNITS.find((u) => u.id === "nearby")!.cards.every((c) => c.use === "hear")).toBe(true);
    for (const id of ["b-shibaku", "end-yanke", "ten-nenq", "p-jibun"]) expect(cards.find((c) => c.id === id)!.use).toBe("hear");
  });
});

describe("/api/kansai", () => {
  it("serves the pages and refuses nonsense", async () => {
    const db = fixtureDb();
    const app = api(db);
    const get = (p: string) => app.request(p);
    const post = (p: string, body: unknown) => app.request(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    for (const p of ["/kansai", "/kansai/due", "/kansai/guide", "/kansai/session", "/kansai/unit/hen", "/kansai/convert/forms", "/kansai/convert?forms=neg", "/kansai/talk/lunch"]) expect((await get(p)).status, p).toBe(200);
    for (const p of ["/kansai/unit/x", "/kansai/talk/x", "/kansai/session?unit=x"]) expect((await get(p)).status, p).toBe(404);
    expect((await post("/kansai/answer", { key: "u:akan", rating: 5 })).status).toBe(400);
    expect((await post("/kansai/answer", { key: "u:akan" })).status).toBe(400);
    expect((await post("/kansai/answer", { key: "u:akan", rating: 3 })).status).toBe(200);
    const h = await (await post("/kansai/hear", { card: "hen-wakaru", heard: ["わからへん"] })).json() as { score: number };
    expect(h.score).toBe(100);
    expect((db.prepare(`SELECT count(*) n FROM practice_log`).get() as { n: number }).n).toBe(1);
  });
});
