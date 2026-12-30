// Kana listening cards: which recorded words the server offers for a kana, which one a device plays,
// and that a recording that doesn't start gives way to the synthetic voice in time.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureDb } from "./fixture.ts";
import type { DB } from "../server/db.ts";
import { api } from "../server/api.ts";
import { addItem } from "../server/srs.ts";
import { heardWords, unclearStart, withoutRecording, wordMorae, type HeardWord } from "../server/kanaListen.ts";
import { wantedWordAudio } from "../server/offlineAudio.ts";
import { KANA, NO_LISTENING, kanaInfo } from "../shared/kana.ts";
import { homophones, listeningOptions, looksAlike, soundsAlike } from "../src/components/kana/logic.ts";
import { firstHearing, pickHeard, startWithin, type Player } from "../src/components/kana/heard.ts";

let db: DB, n = 0;
// A recorded word. text: what the file is titled with (Commons); defaults to the reading.
function rec(reading: string, o: { kanji?: string; common?: boolean; source?: string; text?: string; misc?: string[]; gloss?: string; also?: string[]; id?: number; speaker?: string } = {}) {
  const id = o.id ?? 5_000_000 + ++n, common = o.common ?? true;
  if (!o.id) {
    const kana = [reading, ...(o.also ?? [])];
    db.prepare(`INSERT INTO dict_entries (id, common, data) VALUES (?,?,?)`).run(id, common ? 1 : 0, JSON.stringify({
      id: String(id), kanji: o.kanji ? [{ text: o.kanji, common, tags: [] }] : [], kana: kana.map((text) => ({ text, common, tags: [], appliesToKanji: ["*"] })),
      sense: [{ partOfSpeech: ["n"], appliesToKanji: ["*"], appliesToKana: ["*"], misc: o.misc ?? [], info: [], field: [], dialect: [], gloss: [{ text: o.gloss ?? `meaning of ${reading}` }] }],
    }));
    const form = db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,?,1,?)`);
    if (o.kanji) form.run(id, o.kanji, "kanji", 0);
    kana.forEach((k, i) => form.run(id, k, "kana", i));
  }
  const key = `w${++n}`;
  db.prepare(`INSERT INTO word_audio (entry_id, reading, audio_key, file, url, page, speaker, license, source, text) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(id, reading, key, `${key}.mp3`, `https://upload.wikimedia.org/${key}.mp3`, "https://commons.wikimedia.org/x", o.speaker ?? "S", "CC0", o.source ?? "tofugu", o.text ?? o.kanji ?? reading);
  return id;
}
const readings = (kana: string) => heardWords(db, kana).words.map((w) => w.reading);
beforeEach(() => { db = fixtureDb(); });

describe("words for a kana", () => {
  it("match by first mora, so き is not きゃ, and share both scripts", () => {
    for (const r of ["きのう", "きいろ", "きゃく", "キャベツ", "きん", "ティラミス", "テレビ"]) rec(r);
    expect(readings("き").sort()).toEqual(["きいろ", "きのう", "きん"].sort());
    expect(readings("キ").sort()).toEqual(readings("き").sort());
    expect(readings("きゃ")).toEqual(["きゃく", "キャベツ"]); // the card's own script first
    expect(readings("キャ")).toEqual(["キャベツ", "きゃく"]);
    expect([readings("ティ"), readings("テ")]).toEqual([["ティラミス"], ["テレビ"]]);
    expect(wordMorae("きょう")).toEqual(["きょ", "う"]);
    expect(heardWords(db, "きゃ").words[0]).toMatchObject({ part: "きゃ", text: "きゃく" });
  });

  it("avoid starts that are whispered, unless there is little else", () => {
    for (const r of ["すき", "した", "きた", "ひと", "つき", "きって", "しゅくだい", "うま"]) expect(unclearStart(r), r).toBe(true);
    for (const r of ["すごい", "しろ", "しゅうまつ", "ひま", "つなみ", "きんこ", "かた", "うた", "ピーク"]) expect(unclearStart(r), r).toBe(false);
    for (const r of ["すき", "すごい", "すむ", "すな"]) rec(r);
    expect(readings("す")).not.toContain("すき");
    db = fixtureDb();
    for (const r of ["つき", "つなみ"]) rec(r);
    expect(readings("つ")).toEqual(["つなみ", "つき"]); // clear one first
  });

  it("leave out what would mislead or upset", () => {
    rec("いう", { kanji: "言う" }); // said "yuu"
    rec("いみ"); rec("い"); // one kana alone is what this replaces
    rec("いや", { misc: ["vulg"] }); rec("いん", { gloss: "rape" });
    rec("いちにち", { kanji: "一日", source: "commons", also: ["ついたち"] }); // the speaker may have said ついたち
    rec("いえ", { kanji: "家", source: "commons", text: "いえ", also: ["うち"] }); // titled in kana: certain
    rec("いぬ", { kanji: "犬", also: ["わんこ"] }); // Tofugu names the reading
    expect(readings("い").sort()).toEqual(["いえ", "いぬ", "いみ"]);
  });

  it("come from the end for ん, and never from another kana that sounds the same", () => {
    for (const r of ["じかん", "ずつう", "おかね", "ほん", "んだ", "づけ"]) rec(r);
    expect([...NO_LISTENING, "を"].flatMap(readings)).toEqual([]); // never a borrowed word
    expect(heardWords(db, "ん")).toMatchObject({ at: "end", words: [{ reading: "じかん", part: "ん" }, { reading: "ほん", part: "ん" }] });
    expect(heardWords(db, "ぴゃ").words).toEqual([]);
    expect(heardWords(db, "ー").words).toEqual([]);
    expect(withoutRecording(db)).toContain("ぴゃ");
    expect(withoutRecording(db)).not.toContain("ジ");
    // The twin itself is never an option, so one answer is right.
    for (const k of KANA.filter((x) => x.kana !== "ー")) for (let i = 0; i < 5; i++) {
      const o = listeningOptions(k.kana);
      expect(o).toHaveLength(4);
      if (k.romaji === "n") expect(o.every((x) => x === k.kana || looksAlike(x, k.kana) || soundsAlike(kanaInfo(x)!, k)), o.join("")).toBe(true);
      else expect(o.some((x) => kanaInfo(x)!.romaji === "n")).toBe(false);
      expect(o.filter((x) => homophones(kanaInfo(x)!, k))).toEqual([k.kana]);
    }
  });

  it("prefer everyday short words, and other speakers of the same word only when there are few", () => {
    for (let i = 0; i < 20; i++) rec(`か${"いえおけこさすせそたちつてとなにぬねのは"[i]}`);
    rec("からくりにんぎょうし", { common: false });
    expect(readings("か")).toHaveLength(16);
    expect(readings("か")).not.toContain("からくりにんぎょうし");
    db = fixtureDb();
    const id = rec("ぎゅうにゅう"); rec("ぎゅうにゅう", { id, source: "commons" });
    expect(readings("ぎゅ")).toEqual(["ぎゅうにゅう", "ぎゅうにゅう"]);
  });

  it("mix in some Commons voices, so that a voice never gives away ぱ", () => {
    const rest = [..."いえおけこさすせそたちつてとなにぬね"];
    for (const [i, x] of rest.entries()) for (const k of ["か", "ば"]) { rec(k + x); if (i < 10) rec(k + x + "ん", { source: "lingualibre" }); }
    for (const x of rest) rec("ぱ" + x, { source: "lingualibre" });
    const commons = (k: string) => heardWords(db, k).words.filter((w) => w.audio.source !== "tofugu").length;
    expect(["か", "ば", "ぱ"].map((k) => [readings(k).length, commons(k)])).toEqual([[16, 4], [16, 8], [16, 16]]);
  });

  it("mix voices in the ば row even when few of its words are on Commons alone", () => {
    for (const x of "いえおけこさすせそた") { const id = rec("べ" + x); rec("べ" + x, { id, source: "lingualibre" }); }
    expect(heardWords(db, "べ").words.filter((w) => w.audio.source !== "tofugu")).toHaveLength(8);
    expect(readings("べ")).toHaveLength(16);
  });

  it("use the poor recordings of one speaker only when there is little else, at the end of a word too", () => {
    const poor = { source: "lingualibre", speaker: "葵心" }, speakers = (k: string) => heardWords(db, k).words.map((w) => w.audio.speaker);
    rec("パン", poor);
    expect([readings("ン"), readings("パ")]).toEqual([["パン"], ["パン"]]); // nothing else: still a real word
    db = fixtureDb(); // the words are worked out once per database
    rec("パン", poor);
    for (const r of ["ほん", "さん"]) rec(r, { common: false });
    expect([readings("ン").at(-1), readings("ん").at(-1)]).toEqual(["パン", "パン"]); // last, after rarer words
    db = fixtureDb();
    rec("パン", poor);
    for (const r of ["ほん", "さん", "ペン", "パス", "パイ", "パリ"]) rec(r, { common: false });
    const id = rec("カメラ", poor); rec("カメラ", { id }); rec("カード"); rec("カレー");
    expect(["ン", "ん", "パ", "ぱ"].flatMap(speakers)).not.toContain("葵心");
    // Another speaker's take of the same word is still used.
    expect([readings("カ").sort(), speakers("カ")]).toEqual([["カメラ", "カレー", "カード"].sort(), ["S", "S", "S"]]);
    for (const k of ["ン", "パ", "カ"]) addItem(db, "kana", k);
    const kept = new Set(wantedWordAudio(db).map((w) => w.key));
    expect(db.prepare("SELECT audio_key FROM word_audio WHERE speaker = '葵心'").all().filter((r) => kept.has((r as { audio_key: string }).audio_key))).toEqual([]);
  });

  it("are served, and a few per studied kana are kept for offline use", async () => {
    for (const r of ["べつ", "べんり", "べんとう", "ベッド", "ペン"]) rec(r);
    const r = await api(db).request(`/kana/heard?kana=${encodeURIComponent("べ")}`);
    expect(((await r.json()) as { words: HeardWord[] }).words.map((w) => w.reading)).toEqual(readings("べ"));
    expect(((await (await api(db).request("/kana/heard?kana=x")).json()) as { words: HeardWord[] }).words).toEqual([]);
    expect(wantedWordAudio(db)).toEqual([]);
    addItem(db, "kana", "べ");
    expect(wantedWordAudio(db).map((w) => w.key).sort()).toEqual(heardWords(db, "べ").words.slice(0, 3).map((w) => w.audio.key).sort());
  });

  it("are none without the recordings table", () => {
    db.exec("DROP TABLE word_audio");
    expect(heardWords(db, "か")).toEqual({ at: "start", words: [] });
  });
});

describe("which word plays", () => {
  const words = ["a", "b", "c"].map((key) => ({ audio: { key } }) as HeardWord);
  const key = (w: HeardWord | null) => w?.audio.key;
  it("changes between reviews", () => {
    expect(key(pickHeard(words, { recent: ["a", "c"] }))).toBe("b");
    expect(key(pickHeard(words, { recent: ["b", "a", "c"] }))).toBe("b"); // all heard: the longest ago
    expect(new Set(Array.from({ length: 60 }, () => key(pickHeard(words)))).size).toBe(3);
    expect(pickHeard([])).toBeNull();
    const mixed = [["a", "commons"], ["b", "tofugu"]].map(([key, source]) => ({ audio: { key, source } }) as HeardWord);
    expect(key(pickHeard(mixed, { recent: ["b"], tofuguFirst: true }))).toBe("b");
    expect(key(pickHeard(mixed.slice(0, 1), { tofuguFirst: true }))).toBe("a");
  });
  it("is one saved on the device when offline", () => {
    expect(key(pickHeard(words, { online: false, saved: new Set(["c"]) }))).toBe("c");
    expect(pickHeard(words, { online: false, saved: new Set() })).toBeNull();
    expect(pickHeard(words, { online: false })).toBeNull();
  });
});

describe("a card never waits for sound", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const player = (play: () => Promise<void>) => ({ currentTime: 3, play: vi.fn(play), pause: vi.fn() }) satisfies Player;
  const fail = (name: string) => () => Promise.reject(Object.assign(new Error(name), { name }));
  const never = () => new Promise<never>(() => {});

  const from = <T,>(...list: (() => Promise<T | null>)[]) => { const next = vi.fn(() => (list.shift() ?? (async () => null))()); return next; };

  it("plays the word when it can", async () => {
    const el = player(async () => {}), next = from(async () => ({ el }));
    expect(await firstHearing(next, () => true)).toEqual({ heard: { el }, started: "playing" });
    expect(el.currentTime).toBe(0);
    expect(el.pause).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("tries a second word when the first one fails", async () => {
    const bad = player(fail("NotSupportedError")), el = player(async () => {}), failed = vi.fn();
    expect((await firstHearing(from(async () => ({ el: bad }), async () => ({ el })), () => true, failed)).heard).toEqual({ el });
    expect(failed.mock.calls).toEqual([[{ el: bad }]]);
  });

  it("falls back when there is none, both fail, or the lookup fails", async () => {
    const bad = async () => ({ el: player(fail("NotSupportedError")) });
    for (const next of [from<{ el: Player }>(), from<{ el: Player }>(bad, bad, bad), from<{ el: Player }>(() => Promise.reject(new Error("no server")))]) {
      expect((await firstHearing(next, () => true)).heard).toBeNull();
      expect(next.mock.calls.length).toBeLessThanOrEqual(2);
    }
  });

  it("gives up after five seconds in all, and late recordings stay silent", async () => {
    const lookup = firstHearing(never, () => true);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await lookup).heard).toBeNull();
    const a = player(never), b = player(never), begin = vi.fn(() => true);
    const slow = firstHearing(from(() => new Promise<{ el: Player }>((r) => setTimeout(() => r({ el: a }), 2000)), async () => ({ el: b })), begin);
    await vi.advanceTimersByTimeAsync(4999);
    expect(begin).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect((await slow).heard).toBeNull();
    expect([a.pause.mock.calls.length, b.pause.mock.calls.length]).toEqual([1, 1]);
  });

  it("keeps the word when only a tap is missing, and does nothing for a card that is gone", async () => {
    const blocked = player(fail("NotAllowedError"));
    expect(await firstHearing(async () => ({ el: blocked }), () => true)).toEqual({ heard: { el: blocked }, started: "blocked" });
    const gone = player(async () => {});
    await firstHearing(async () => ({ el: gone }), () => false);
    expect(gone.play).not.toHaveBeenCalled();
    expect(await startWithin(player(fail("AbortError")))).toBe("stopped");
  });
});
