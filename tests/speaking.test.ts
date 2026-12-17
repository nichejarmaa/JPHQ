// Speaking drills: which words come up, the say-the-word check and log (never the schedule), and the
// pitch accent judge on synthetic voices with a known pitch per mora.
import { describe, it, expect, beforeEach } from "vitest";
import type { DB } from "../server/db.ts";
import { addItem, itemCards, submitReview } from "../server/srs.ts";
import { answerSay, logPitch, logShadow, pitchWords, readingFor, speakWords } from "../server/speaking.ts";
import { practiceStats } from "../server/basics/log.ts";
import { accentKind, contour, fillLevels, findDrop, heardDrop, judgeAccent } from "../src/lib/pitch.ts";
import { accentKana } from "../src/components/Pitch.tsx";
import { fixtureDb, uid, WORDS } from "./fixture.ts";

describe("speaking drills (server)", () => {
  let db: DB;
  beforeEach(() => {
    db = fixtureDb();
    db.prepare(`INSERT INTO pitch (form, reading, patterns) VALUES ('山', 'やま', '2'), ('火', 'ひ', '1')`).run();
  });
  const fixed = () => 0.5;

  it("picks studied words, weak and due ones first, with reading, gloss and pitch", () => {
    for (const w of [WORDS.yama, WORDS.hi, WORDS.kaji]) addItem(db, "vocab", w.id);
    // 火事: seen and answered Again, so it's weak.
    const card = itemCards(db, "vocab", WORDS.kaji.id)[0];
    submitReview(db, { id: uid(), cardId: card.id, rating: 1, reviewedAt: Date.now() });
    const words = speakWords(db, { rand: fixed });
    expect(words.map((w) => w.text)).toEqual(["火事", "山", "火"]);
    expect(words.find((w) => w.text === "山")).toMatchObject({ reading: "やま", gloss: "mountain", patterns: [2], studied: true, audio: null });
  });

  it("checks a spoken word by reading, logs only the first try, and leaves the schedule alone", async () => {
    addItem(db, "vocab", WORDS.yama.id);
    const before = JSON.stringify(itemCards(db, "vocab", WORDS.yama.id));
    const right = await answerSay(db, { wordId: Number(WORDS.yama.id), heard: ["山。"], mode: "en", log: true });
    expect(right).toMatchObject({ correct: true, score: 100, reading: "やま" });
    const wrong = await answerSay(db, { wordId: Number(WORDS.yama.id), heard: ["浜"], mode: "ja", log: true });
    expect(wrong.correct).toBe(false);
    await answerSay(db, { wordId: Number(WORDS.yama.id), heard: ["山"], mode: "ja", log: false });
    const log = db.prepare(`SELECT drill, key, correct, answer, expected FROM practice_log ORDER BY id`).all();
    expect(log).toEqual([
      { drill: "sayword", key: "山", correct: 1, answer: "from English: 山。", expected: "やま" },
      { drill: "sayword", key: "山", correct: 0, answer: "浜", expected: "やま" },
    ]);
    expect(JSON.stringify(itemCards(db, "vocab", WORDS.yama.id))).toBe(before);
    expect((db.prepare(`SELECT count(*) n FROM review_logs`).get() as { n: number }).n).toBe(0);
    expect(practiceStats(db).drills.sayword).toMatchObject({ n: 2, correct: 1 });
  });

  it("pitch drill: studied words with pitch data first, topped up from N5", () => {
    addItem(db, "vocab", WORDS.yasumi.id); // no pitch data
    addItem(db, "vocab", WORDS.yama.id);
    db.prepare(`UPDATE dict_entries SET jlpt = 5, freq_rank = 10 WHERE id = ?`).run(Number(WORDS.hi.id));
    expect(pitchWords(db, { rand: fixed }).map((w) => [w.text, w.studied])).toEqual([["山", true], ["火", false]]);
    expect(pitchWords(db, { rand: fixed, withoutPitch: true }).map((w) => w.text)).toEqual(["山", "休み", "火"]);
    logPitch(db, { wordId: Number(WORDS.yama.id), expected: [2], heardDrop: 2, verdict: "match" });
    logShadow(db, { kind: "word", id: Number(WORDS.hi.id), ok: false, score: 40 });
    expect(db.prepare(`SELECT drill, key, correct, answer FROM practice_log ORDER BY id`).all()).toEqual([
      { drill: "pitch", key: "山", correct: 1, answer: "drop after mora 2" },
      { drill: "shadow", key: "火", correct: 0, answer: "pitch match 40%" },
    ]);
  });

  it("takes the reading that belongs to the headword", () => {
    const w = { ...WORDS.yama, kana: [{ common: true, text: "さん", tags: [], appliesToKanji: ["X"] }, { common: true, text: "やま", tags: [], appliesToKanji: ["山"] }] };
    expect(readingFor(w, "山")).toBe("やま");
  });
});

// A buzzy voice holding one pitch per mora (Hz), each `mora` seconds, with silence around it.
function voice(hz: number[], mora = 0.16, rate = 44100) {
  const pad = Math.round(0.15 * rate), per = Math.round(mora * rate);
  const x = new Float32Array(hz.length * per + 2 * pad);
  let phase = 0;
  for (let i = 0; i < hz.length * per; i++) {
    phase += (2 * Math.PI * hz[Math.floor(i / per)]) / rate;
    x[pad + i] = 0.5 * Math.sin(phase) + 0.25 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase);
  }
  return contour(x, rate);
}

describe("pitch accent judge", () => {
  it("names the four patterns", () => {
    expect([accentKind(0, 2), accentKind(1, 2), accentKind(2, 3), accentKind(2, 2)]).toEqual(["heiban", "atamadaka", "nakadaka", "odaka"]);
  });

  it("finds the drop in each pattern, said with a particle", () => {
    // やまが (odaka, 2): L H | L
    expect(judgeAccent(voice([170, 215, 160]), 2, [2])).toMatchObject({ drop: 2, verdict: "match" });
    // さかなが (heiban): L H H | H, with the usual slight drift down
    expect(judgeAccent(voice([170, 215, 210, 205]), 3, [0])).toMatchObject({ drop: 0, verdict: "match" });
    // いのちが (atamadaka): H L L | L
    expect(judgeAccent(voice([230, 175, 170, 165]), 3, [1])).toMatchObject({ drop: 1, verdict: "match" });
    // たまごが (nakadaka, 2): L H L | L
    expect(judgeAccent(voice([170, 220, 165, 160]), 3, [2])).toMatchObject({ drop: 2, verdict: "match" });
  });

  it("says when the drop is elsewhere, one mora off, or there's too little voice", () => {
    expect(judgeAccent(voice([170, 215, 210]), 2, [2])).toMatchObject({ drop: 0, verdict: "different" }); // flat said for odaka
    expect(judgeAccent(voice([170, 220, 215, 160]), 3, [2])).toMatchObject({ drop: 3, verdict: "close" });
    expect(judgeAccent(voice([200, 170, 165]), 2, [0, 2])).toMatchObject({ drop: 1, verdict: "different" });
    expect(judgeAccent({ frames: [], duration: 0, medianHz: null }, 2, [2]).verdict).toBe("unclear");
  });

  it("fills voiceless morae and ignores small falls", () => {
    expect(fillLevels([0, null, 2])).toEqual([0, 1, 2]);
    expect(fillLevels([0, null, null, null])).toBeNull();
    expect(findDrop([0, 2, 1.2, 0.6])).toBe(0);
    expect(findDrop([0, 3, 1, 0.6])).toBe(2);
  });
  it("hears atamadaka with a late peak (no rise from the first mora), and a fall after a rise where it is", () => {
    expect(heardDrop([0.4, 0.2, -4.3])).toBe(1);   // おうじ, a native recording
    expect(heardDrop([1.6, 1.5, -2.5])).toBe(1);   // おろか
    expect(heardDrop([-1.8, 2.2, -0.1])).toBe(2);  // 橋が: rises, then falls onto が
    expect(heardDrop([-2.5, 2.7, 1.9])).toBe(0);   // a flat word drifting down
  });
});

describe("accent kana for VOICEVOX", () => {
  it("marks where the pitch falls, at the end for heiban, with long vowels spelled out", () => {
    expect(accentKana("やま", 2, "が")).toBe("ヤマ'ガ");
    expect(accentKana("あめ", 1, "が")).toBe("ア'メガ");
    expect(accentKana("みず", 0, "が")).toBe("ミズガ'");
    expect(accentKana("みず", 0)).toBe("ミズ'");
    expect(accentKana("きょう", 1)).toBe("キョ'ウ");
    expect(accentKana("せんせい", 3, "が")).toBe("センセ'イガ");
    expect(accentKana("コーヒー", 3)).toBe("コオヒ'イ");
  });
  it("gives up on what it can't mark", () => {
    expect(accentKana("山", 2)).toBeNull();
    expect(accentKana("やま", 3, "が")).toBeNull();
    expect(accentKana("やま", undefined)).toBeNull();
    expect(accentKana("ーあ", 1)).toBeNull();
  });
});
