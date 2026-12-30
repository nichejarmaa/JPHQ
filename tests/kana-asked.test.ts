// Listening cards that aren't asked: ぢ, づ, ヂ, ヅ and ヲ (they sound the same as じ, ず and オ), and を
// without a recorded phrase. The cards themselves, their history and their sync stay as they were.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { fixtureDb, uid } from "./fixture.ts";
import type { DB } from "../server/core/db.ts";
import { api } from "../server/api.ts";
import { browseCards } from "../server/browse.ts";
import { PARTICLE_RECORDINGS, unaskedKana } from "../server/kanaAsked.ts";
import { heardWords } from "../server/kanaListen.ts";
import { kanaProgress, studyKana } from "../server/kana.ts";
import { lesson } from "../server/lesson.ts";
import { wantedWordAudio } from "../server/offlineAudio.ts";
import { progress } from "../server/progress.ts";
import { reminderCounts } from "../server/reminders.ts";
import { updateSettings } from "../server/settings.ts";
import { addItem, itemCards, knownCards, queue, submitReview, weakCards } from "../server/srs.ts";
import { dashboard } from "../server/stats.ts";
import { applyOps } from "../server/sync/apply.ts";
import type { Op } from "../server/sync/ops.ts";
import { prepareSchedulers } from "../server/sync/replay.ts";
import { enqueueSnapshot } from "../server/sync/snapshot.ts";
import { KANA, NO_LISTENING, PARTICLE_OPTIONS, kanaInfo } from "../shared/kana.ts";
import { homophones, listeningOptions } from "../src/components/kana/logic.ts";

const DAY = 86_400_000, NOW = Date.now();
let db: DB;
beforeEach(() => { db = fixtureDb(); });

function phrase(reading: string, key: string, id: number) {
  db.prepare(`INSERT INTO dict_entries (id, common, data) VALUES (?,0,?)`).run(id, JSON.stringify({
    id: String(id), kanji: [], kana: [{ text: reading, common: false, tags: [], appliesToKanji: ["*"] }],
    sense: [{ partOfSpeech: ["exp"], appliesToKanji: ["*"], appliesToKana: ["*"], misc: [], info: [], field: [], dialect: [], gloss: [{ text: "g" }] }],
  }));
  db.prepare(`INSERT INTO word_audio (entry_id, reading, audio_key, file, url, page, speaker, license, source, text) VALUES (?,?,?,'f','https://upload.wikimedia.org/x','p','S','CC0','tofugu',?)`)
    .run(id, reading, key, reading);
}

// A listening card as an earlier version made it: studied, failed twice and due.
function oldCard(kana: string) {
  const item = addItem(db, "kana", kana, { now: NOW - 30 * DAY });
  const fsrs = (db.prepare(`SELECT fsrs FROM cards WHERE item_id = ?`).get(item) as { fsrs: string }).fsrs;
  db.prepare(`INSERT OR IGNORE INTO cards (item_id, dimension, state, due_at, fsrs, created_at, updated_at) VALUES (?,'kana_listening',0,?,?,?,?)`)
    .run(item, NOW - 30 * DAY, fsrs, NOW - 30 * DAY, NOW - 30 * DAY);
  const id = itemCards(db, "kana", kana).find((c) => c.dimension === "kana_listening")!.id;
  for (const [rating, ago] of [[3, 20], [3, 19], [1, 10], [1, 9]] as const) submitReview(db, { id: uid(), cardId: id, rating, reviewedAt: NOW - ago * DAY });
  return id;
}
const rows = () => ["cards", "review_logs"].map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY id`).all());
// Everywhere a card is offered or counted.
const counted = () => {
  const d = dashboard(db, NOW), p = progress(db, 90, NOW);
  return {
    queue: queue(db, { now: NOW }).cards.map((c) => `${c.ref}:${c.dimension}`), due: queue(db, { now: NOW, limit: 0 }).dueTotal,
    section: queue(db, { now: NOW, kind: "katakana" }).cards.length, known: knownCards(db).length, weak: weakCards(db).length,
    lesson: lesson(db, "kana", NOW).cards.filter((c) => c.dimension === "kana_listening").length,
    dims: d.dimensions.filter((x) => x.dimension === "kana_listening").length, forecast: d.forecast.reduce((a, b) => a + b, 0),
    reminders: reminderCounts(db, [NOW + DAY], NOW).at[0].due, browse: browseCards(db, { now: NOW }).cards.filter((c) => c.dimension === "kana_listening").length,
    maturity: p.maturity.length, leeches: p.leeches.length,
  };
};
const nothing = { queue: [], due: 0, section: 0, known: 0, weak: 0, lesson: 0, dims: 0, forecast: 0, reminders: 0, browse: 0, maturity: 0, leeches: 0 };

describe("ぢ, づ, ヂ, ヅ and ヲ", () => {
  it("are never asked by ear nor counted, and nothing of an existing card is lost", () => {
    updateSettings(db, { newPerDay: 0 });
    for (const k of NO_LISTENING) oldCard(k);
    const before = rows();
    expect(before.map((r) => r.length)).toEqual([10, 20]);
    expect(NO_LISTENING).toEqual(["ぢ", "づ", "ヂ", "ヅ", "ヲ"]);
    expect(counted()).toEqual(nothing);
    expect(NO_LISTENING.map((k) => kanaProgress(db).kana[k])).toEqual(NO_LISTENING.map(() => ({ reading: "new", listening: undefined, drill: undefined })));
    expect(rows().map((r, i) => r.slice(0, before[i].length))).toEqual(before);
  });

  it("the same checks do see an asked card", () => {
    updateSettings(db, { newPerDay: 0 });
    oldCard("オ");
    expect(counted()).toEqual({ queue: ["オ:kana_listening"], due: 1, section: 1, known: 1, weak: 1, lesson: 1, dims: 1, forecast: 1, reminders: 1, browse: 1, maturity: 1, leeches: 1 });
  });

  it("get a reading card only, and can't be given a listening card", async () => {
    studyKana(db, ["わ", ...NO_LISTENING]);
    const dims = (k: string) => itemCards(db, "kana", k).map((c) => c.dimension).sort();
    expect(["わ", ...NO_LISTENING].map(dims)).toEqual([["kana_listening", "kana_reading"], ...NO_LISTENING.map(() => ["kana_reading"])]);
    expect(queue(db, { limit: 50 }).cards.map((c) => c.ref)).toContain("ヲ");
    const r = await api(db).request(`/items/kana/${encodeURIComponent("づ")}/cards`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dimension: "kana_listening" }) });
    expect([r.status, await r.text()]).toEqual([400, expect.stringContaining("same as ず")]);
    expect(wantedWordAudio(db)).toEqual([]);
  });

  it("are never an option beside a kana that sounds the same", () => {
    for (const k of KANA.filter((x) => x.kana !== "ー" && !NO_LISTENING.includes(x.kana))) for (let i = 0; i < 40; i++) {
      const o = listeningOptions(k.kana);
      expect(o.filter((x) => homophones(kanaInfo(x)!, k)), `${k.kana}: ${o.join("")}`).toEqual([k.kana]);
      for (const [a, b] of [["オ", "ヲ"], ["ジ", "ヂ"], ["ズ", "ヅ"], ["お", "を"], ["じ", "ぢ"], ["ず", "づ"]]) expect(o.includes(a) && o.includes(b), o.join("")).toBe(false);
    }
  });
});

describe("を", () => {
  it("is asked as the particle in a recorded phrase", () => {
    phrase("はをみがく", PARTICLE_RECORDINGS[0], 6_000_001);
    phrase("きをつけて", "tb6eaf5cc6dd5", 6_000_002); // its を is hard to hear
    phrase("おかね", "w1", 6_000_003);
    expect(heardWords(db, "を")).toMatchObject({ at: "particle", words: [{ reading: "はをみがく", part: "を" }] });
    expect(unaskedKana(db)).toEqual(NO_LISTENING);
    oldCard("を");
    expect(queue(db, { now: NOW }).cards.map((c) => `${c.ref}:${c.dimension}`)).toContain("を:kana_listening");
    expect(wantedWordAudio(db).map((w) => w.key)).toEqual([PARTICLE_RECORDINGS[0]]);
    for (let i = 0; i < 40; i++) {
      const o = listeningOptions("を");
      expect([o.length, new Set(o).size, o.includes("を")]).toEqual([4, 4, true]);
      expect(o.every((x) => x === "を" || PARTICLE_OPTIONS.includes(x))).toBe(true);
    }
  });

  it("isn't asked or counted when the data has no such phrase, or no recordings at all", () => {
    updateSettings(db, { newPerDay: 0 });
    phrase("おかね", "w1", 6_000_003);
    oldCard("を");
    expect(counted()).toEqual(nothing);
    db = fixtureDb();
    db.exec("DROP TABLE word_audio");
    expect(unaskedKana(db)).toContain("を");
    expect(queue(db).cards).toEqual([]);
  });

  const REAL = join(import.meta.dirname, "..", "data", "reference.db");
  it.skipIf(!existsSync(REAL))("has its phrases in the app's own data, and no other option is in them", () => {
    const real = new DatabaseSync(REAL, { readOnly: true }) as unknown as DB;
    const { at, words } = heardWords(real, "を");
    expect([at, words.map((w) => w.audio.key).sort()]).toEqual(["particle", [...PARTICLE_RECORDINGS].sort()]);
    for (const w of words) {
      expect(w.reading.split("を"), w.reading).toHaveLength(2);
      expect(PARTICLE_OPTIONS.filter((p) => w.reading.includes(p)), w.reading).toEqual([]);
    }
    real.close();
  }, 30_000); // the whole dictionary file, from a cold disk
});

describe("sync with a device on an earlier version", () => {
  let seq = 0;
  const op = (type: string, data: Record<string, unknown>, at: number) => ({ id: `old:${++seq}`, device: "old", seq, at, type, data }) as unknown as Op;

  it("takes its ヲ listening card and answers, and doesn't ask them here", async () => {
    updateSettings(db, { newPerDay: 0 });
    const at = NOW - 5 * DAY, c = { kind: "kana", ref: "ヲ", dim: "kana_listening" };
    await prepareSchedulers(db);
    const res = applyOps(db, [
      op("item.add", { kind: "kana", ref: "ヲ", notes: "", origin: "app", created_at: at }, at),
      op("card.add", { ...c, dim: "kana_reading", status: "active", created_at: at }, at),
      op("card.add", { ...c, status: "active", created_at: at }, at),
      op("review", { id: uid(), ...c, rating: 3, reviewed_at: at + 1000, mode: "scheduled", duration_ms: 900, state_before: 0, stability_before: 0, stability_after: 2, due_after: at + DAY, origin: "app", created_at: at + 1000 }, at + 1000),
    ], { me: "new" });
    expect([res.errors, res.applied]).toEqual([[], 4]);
    expect(itemCards(db, "kana", "ヲ").map((x) => [x.dimension, x.state !== 0]).sort()).toEqual([["kana_listening", true], ["kana_reading", false]]);
    expect(db.prepare(`SELECT count(*) n FROM review_logs`).get()).toEqual({ n: 1 });
    expect(queue(db, { now: NOW }).cards).toEqual([]);
  });

  it("still sends an existing card on, in the ops there have always been", () => {
    oldCard("ヲ");
    enqueueSnapshot(db);
    const sent = (db.prepare(`SELECT type, data FROM sync_outbox`).all() as { type: string; data: string }[]).map((r) => ({ type: r.type, d: JSON.parse(r.data) as { dim?: string } })).filter((r) => r.d.dim === "kana_listening");
    expect(sent.map((r) => r.type)).toEqual(["card.add", "card.base", "review", "review", "review", "review"]);
  });
});
