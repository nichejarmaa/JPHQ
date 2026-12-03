// Native word recordings from Wikimedia Commons: title parsing, matching to JMdict entries
// (kanji vs kana titles, ambiguity skipped, Tofugu / WaniKani names), the import, lookups and offline saving.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DB } from "../server/db.ts";
import type { JmdictWord } from "../shared/model.ts";
import { addItem } from "../server/srs.ts";
import { buildMatcher, commonsFileUrl, importWordAudio, parseFile, parseTofuguPath, type CommonsFile } from "../server/import/wordAudio.ts";
import { wordAudioFor, wordAudioUrl } from "../server/audio.ts";
import { wantedWordAudio } from "../server/offlineAudio.ts";
import { wordDetail, getWord } from "../server/dict.ts";
import { audioStoreRoutes } from "../server/audioStore.ts";
import { fixtureDb } from "./fixture.ts";

type Kana = [text: string, common?: boolean, tags?: string[], appliesTo?: string[]];
const entry = (id: number, kanji: [string, boolean?, string[]?][], kana: Kana[]): JmdictWord => ({
  id: String(id),
  kanji: kanji.map(([text, common = true, tags = []]) => ({ text, common, tags })),
  kana: kana.map(([text, common = true, tags = [], appliesToKanji = ["*"]]) => ({ text, common, tags, appliesToKanji })),
  sense: [{ partOfSpeech: ["n"], appliesToKanji: ["*"], appliesToKana: ["*"], misc: [], info: [], field: [], dialect: [], gloss: [{ text: "x" }] }] as JmdictWord["sense"],
});

// Modelled on the real JMdict entries.
const DICT = [
  entry(1371260, [["水"]], [["みず"]]),
  entry(2153780, [["水", false]], [["すい", false]]), // "Wednesday" (abbr.), not common
  entry(1206730, [["学校"], ["學校", false, ["sK"]]], [["がっこう"]]),
  entry(2850879, [["楽校", false]], [["がっこう", false]]),
  entry(1358280, [["食べる"]], [["たべる"]]),
  entry(1579110, [["今日"]], [["きょう", true, ["gikun"]], ["こんにち"], ["こんち", false]]),
  entry(1237410, [["橋"]], [["はし"]]),
  entry(1476410, [["箸"]], [["はし"]]),
  entry(1353320, [["上手"]], [["じょうず"], ["じょうて", false, ["ok"]]]),
  entry(1580400, [["上手", false]], [["うわて", false], ["かみて", false]]),
  entry(1000010, [["珈琲", false]], [["コーヒー"]]),
];

describe("word recording titles", () => {
  const ll = (title: string): CommonsFile => ({ pageid: 1, title, source: "lingualibre", license: "CC BY 4.0" });
  const speakers = new Set(["Fukujinzuke", "A-B"]);

  it("reads speaker and word from Lingua Libre titles", () => {
    expect(parseFile(ll("LL-Q5287 (jpn)-Fukujinzuke-水.wav"), speakers)).toEqual({ text: "水", reading: null, speaker: "Fukujinzuke" });
    expect(parseFile(ll("LL-Q5287 (jpn)-Fukujinzuke-がっこう.wav"), speakers)).toEqual({ text: "がっこう", reading: null, speaker: "Fukujinzuke" });
    // A reading in brackets narrows the match; other qualifiers make the title unusable.
    expect(parseFile(ll("LL-Q5287 (jpn)-X-今日 (きょう).wav"), speakers)).toEqual({ text: "今日", reading: "きょう", speaker: "X" });
    expect(parseFile(ll("LL-Q5287 (jpn)-X-今日 (noun).wav"), speakers)).toBeNull();
  });

  it("splits hyphenated names only at a known speaker", () => {
    expect(parseFile(ll("LL-Q5287 (jpn)-A-B-水.wav"), speakers)?.speaker).toBe("A-B");
    expect(parseFile(ll("LL-Q5287 (jpn)-C-D-水.wav"), speakers)).toBeNull();
  });

  it("skips romaji, English and sentences", () => {
    expect(parseFile(ll("LL-Q5287 (jpn)-Drogonscale-asshita.wav"), speakers)).toBeNull();
    expect(parseFile(ll("LL-Q5287 (jpn)-Fukujinzuke-NHK.wav"), speakers)).toBeNull();
    expect(parseFile(ll("LL-Q5287 (jpn)-Fukujinzuke-静かで、いいところですよ。.wav"), speakers)).toBeNull();
  });

  it("reads spelling and reading from other Commons descriptions, never from romaji titles", () => {
    const f = (title: string, description: string): CommonsFile => ({ pageid: 2, title, source: "commons", license: "CC BY-SA 4.0", speaker: "Tofugu and WaniKani", description });
    expect(parseFile(f("Ja-gakkō.oga", 'Pronunciation of the Japanese word 「学校」 ( がっこう, gakkō, "school"), by a voice actor'), speakers))
      .toEqual({ text: "学校", reading: "がっこう", speaker: "Tofugu and WaniKani" });
    expect(parseFile(f("Ja-hana-flower or nose etc.ogg", "A Japanese soundbite: hana"), speakers)).toBeNull();
  });
});

describe("matching recordings to dictionary entries", () => {
  const match = buildMatcher(DICT);

  it("links a kanji title to the entry and its one reading", () => {
    expect(match("学校", null)).toEqual({ entryId: 1206730, reading: "がっこう" });
    expect(match("食べる", null)).toMatchObject({ entryId: 1358280, reading: "たべる" });
  });

  it("takes the only common candidate when the others are rare (水 → みず, not すい)", () => {
    expect(match("水", null)).toMatchObject({ entryId: 1371260, reading: "みず" });
    expect(match("上手", null)).toMatchObject({ entryId: 1353320, reading: "じょうず" }); // じょうて is outdated
  });

  it("matches a kana title only to entries with that reading", () => {
    expect(match("たべる", null)).toMatchObject({ entryId: 1358280, reading: "たべる" });
    expect(match("がっこう", null)).toMatchObject({ entryId: 1206730 }); // 楽校 is not common
    expect(match("コーヒー", null)).toMatchObject({ entryId: 1000010, reading: "コーヒー" });
    expect(match("こーひー", null)).toEqual({ skip: "none" }); // no script guessing
    expect(match("みず", null)).toMatchObject({ entryId: 1371260 });
    expect(match("すい", null)).toMatchObject({ entryId: 2153780 }); // only entry read すい
  });

  it("skips ambiguous words instead of guessing", () => {
    expect(match("はし", null)).toEqual({ skip: "ambiguous" }); // 橋 / 箸: different pitch
    expect(match("今日", null)).toEqual({ skip: "ambiguous" }); // きょう or こんにち
  });

  it("uses a given reading to resolve a kanji spelling", () => {
    expect(match("今日", "きょう")).toMatchObject({ entryId: 1579110, reading: "きょう" });
    expect(match("水", "すい")).toMatchObject({ entryId: 2153780 });
    expect(match("水", "みつ")).toEqual({ skip: "none" });
  });

  it("ignores search-only spellings and unknown words", () => {
    expect(match("學校", null)).toEqual({ skip: "none" });
    expect(match("安心する", null)).toEqual({ skip: "none" });
  });
});

describe("Commons file addresses", () => {
  it("builds the upload.wikimedia.org path from the MD5 of the name", () => {
    // Checked against the Commons API (imageinfo url) for this file.
    expect(commonsFileUrl("LL-Q5287 (jpn)-Fukujinzuke-水.wav"))
      .toBe("https://upload.wikimedia.org/wikipedia/commons/8/83/LL-Q5287_(jpn)-Fukujinzuke-%E6%B0%B4.wav");
    expect(commonsFileUrl("Ja-gakkō.oga")).toBe("https://upload.wikimedia.org/wikipedia/commons/5/54/Ja-gakk%C5%8D.oga");
  });
});

describe("Tofugu / WaniKani file names", () => {
  it("reads spelling and reading, dropping a leading 〜", () => {
    expect(parseTofuguPath("lib/mp3/学校【がっこう】.mp3")).toEqual({ text: "学校", reading: "がっこう" });
    expect(parseTofuguPath("lib/mp3/〜人【にん】.mp3")).toEqual({ text: "人", reading: "にん" });
    expect(parseTofuguPath("lib/mp3/じゃが芋【じゃがいも】.mp3")).toEqual({ text: "じゃが芋", reading: "じゃがいも" });
    expect(parseTofuguPath("lib/mp3/README.mp3")).toBeNull();
    expect(parseTofuguPath("lib/mp3/AB【えーびー】.mp3")).toBeNull();
  });

  it("matches exactly, so homographs resolve and homophones never collide", () => {
    const match = buildMatcher(DICT);
    const m = (path: string) => { const p = parseTofuguPath(path)!; return match(p.text, p.reading); };
    expect(m("lib/mp3/今日【きょう】.mp3")).toEqual({ entryId: 1579110, reading: "きょう" });
    expect(m("lib/mp3/橋【はし】.mp3")).toEqual({ entryId: 1237410, reading: "はし" });
    expect(m("lib/mp3/箸【はし】.mp3")).toEqual({ entryId: 1476410, reading: "はし" });
    expect(m("lib/mp3/上手【うわて】.mp3")).toEqual({ entryId: 1580400, reading: "うわて" });
  });
});

describe("import and lookup", () => {
  let db: DB;
  let raw: string;
  const COMMIT = "9725e0e7d628ab616e8b14e126d3daa33eba8d36";
  const REPO = "tofugu/japanese-vocabulary-pronunciation-audio";
  beforeEach(() => {
    db = fixtureDb(); // has 山 (1000001, やま), 火 (1000002, ひ) and 火山 (1193910, かざん) among others
    raw = mkdtempSync(join(tmpdir(), "jhq-wordaudio-"));
    const files: CommonsFile[] = [
      { pageid: 300, title: "LL-Q5287 (jpn)-Alice-山.wav", source: "lingualibre", license: "CC BY-SA 4.0" },
      { pageid: 200, title: "LL-Q5287 (jpn)-Bob-やま.wav", source: "lingualibre", license: "CC0" },
      { pageid: 400, title: "LL-Q5287 (jpn)-Bob-hi.wav", source: "lingualibre", license: "CC0" },
      { pageid: 500, title: "LL-Q5287 (jpn)-Bob-UNKNOWN語.wav", source: "lingualibre", license: "CC0" },
    ];
    writeFileSync(join(raw, "commons-word-audio.json"), JSON.stringify({ fetchedAt: "2026-12-01T00:00:00Z", files }));
    writeFileSync(join(raw, "tofugu-word-audio.json"), JSON.stringify({
      repo: REPO, commit: COMMIT, fetchedAt: "2026-12-03T00:00:00Z",
      files: [
        { path: "lib/mp3/山【やま】.mp3", sha: "0123456789abcdef0123456789abcdef01234567" },
        { path: "lib/mp3/火山【かざん】.mp3", sha: "fedcba9876543210fedcba9876543210fedcba98" },
        { path: "lib/mp3/山【さん】.mp3", sha: "1111111111111111111111111111111111111111" }, // no such reading
      ],
    }));
    const words = (db.prepare(`SELECT data FROM dict_entries`).all() as { data: string }[]).map((r) => JSON.parse(r.data) as JmdictWord);
    importWordAudio(db, raw, words, () => {});
  });
  afterEach(() => rmSync(raw, { recursive: true, force: true }));

  it("stores matched recordings from both sources with credit and provenance", () => {
    const rows = db.prepare(`SELECT entry_id, reading, audio_key, speaker, license, source, text FROM word_audio ORDER BY audio_key`).all();
    expect(rows).toEqual([
      { entry_id: 1000001, reading: "やま", audio_key: "t0123456789ab", speaker: "Tofugu / WaniKani", license: "CC BY-SA 4.0", source: "tofugu", text: "山" },
      { entry_id: 1193910, reading: "かざん", audio_key: "tfedcba987654", speaker: "Tofugu / WaniKani", license: "CC BY-SA 4.0", source: "tofugu", text: "火山" },
      { entry_id: 1000001, reading: "やま", audio_key: "w200", speaker: "Bob", license: "CC0", source: "lingualibre", text: "やま" },
      { entry_id: 1000001, reading: "やま", audio_key: "w300", speaker: "Alice", license: "CC BY-SA 4.0", source: "lingualibre", text: "山" },
    ]);
    expect(db.prepare(`SELECT kind, version FROM sources WHERE id = 'commons-word-audio'`).get()).toEqual({ kind: "dataset", version: "2026-12-01" });
    expect(db.prepare(`SELECT version, url, license FROM sources WHERE id = 'tofugu-word-audio'`).get()).toMatchObject({
      version: COMMIT.slice(0, 12), url: `https://github.com/${REPO}`, license: expect.stringContaining("CC BY-SA 4.0, attribution Tofugu / WaniKani"),
    });
  });

  it("prefers the Tofugu recording, streamed from the pinned commit, with its GitHub page", () => {
    const a = wordAudioFor(db, 1000001, "やま")!;
    expect(a).toMatchObject({ key: "t0123456789ab", speaker: "Tofugu / WaniKani", source: "tofugu", reading: "やま" });
    expect(a.url).toBe(`https://raw.githubusercontent.com/${REPO}/${COMMIT}/lib/mp3/%E5%B1%B1%E3%80%90%E3%82%84%E3%81%BE%E3%80%91.mp3`);
    expect(a.page).toBe(`https://github.com/${REPO}/blob/${COMMIT}/lib/mp3/%E5%B1%B1%E3%80%90%E3%82%84%E3%81%BE%E3%80%91.mp3`);
    expect(wordAudioFor(db, 1000002)).toBeNull();
    const w = getWord(db, 1000001)!;
    expect(wordDetail(db, 1000001, w.word, w.common).wordAudio?.key).toBe("t0123456789ab");
    expect(wordAudioUrl(db, "w300")).toContain("Alice");
  });

  it("falls back to Commons without a Tofugu recording, and keeps the Commons page link", () => {
    db.prepare(`DELETE FROM word_audio WHERE source = 'tofugu'`).run();
    const a = wordAudioFor(db, 1000001, "やま")!;
    expect(a).toMatchObject({ key: "w200", speaker: "Bob", license: "CC0", source: "lingualibre" });
    expect(a.url).toMatch(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/[0-9a-f]\/[0-9a-f]{2}\//);
    expect(a.page).toBe("https://commons.wikimedia.org/wiki/File:LL-Q5287_(jpn)-Bob-%E3%82%84%E3%81%BE.wav");
  });

  it("puts the reading shown first before the source", () => {
    db.prepare(`UPDATE word_audio SET reading = 'さん' WHERE source = 'tofugu' AND entry_id = 1000001`).run();
    expect(wordAudioFor(db, 1000001, "やま")?.key).toBe("w200");
  });

  it("is wanted offline for studied words only", () => {
    expect(wantedWordAudio(db)).toEqual([]);
    addItem(db, "vocab", "1000001");
    addItem(db, "vocab", "1000002");
    expect(wantedWordAudio(db)).toEqual([{ key: "t0123456789ab", url: wordAudioFor(db, 1000001)!.url }]);
  });

  it("treats a reference file without the table, or with its first shape, as having no recordings", () => {
    const none = new DatabaseSync(":memory:") as unknown as DB;
    expect(wordAudioFor(none, 1000001)).toBeNull();
    expect(wordAudioUrl(none, "w1")).toBeNull();
    const first = new DatabaseSync(":memory:") as unknown as DB;
    first.exec(`CREATE TABLE word_audio (entry_id INTEGER, reading TEXT, page_id INTEGER, file TEXT, url TEXT, speaker TEXT, license TEXT, source TEXT, text TEXT)`);
    expect(wordAudioFor(first, 1000001)).toBeNull();
  });
});

describe("desktop audio store: word recordings", () => {
  let dir: string;
  let calls: string[];
  const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2]);
  const URL_200 = "https://upload.wikimedia.org/wikipedia/commons/a/ab/LL-Q5287_(jpn)-Bob-x.wav";
  const URL_T = "https://raw.githubusercontent.com/tofugu/japanese-vocabulary-pronunciation-audio/9725e0e7d628ab616e8b14e126d3daa33eba8d36/lib/mp3/x.mp3";
  const fakeFetch = (async (url: string) => {
    calls.push(String(url));
    return new Response(wav, { headers: { "content-type": String(url).endsWith(".mp3") ? "audio/mpeg" : "audio/wav" } });
  }) as typeof fetch;
  const URLS: Record<string, string> = {
    w200: URL_200, t0123456789ab: URL_T,
    w666: "https://evil.example/x.wav", t666666666666: "https://raw.githubusercontent.com/someone-else/repo/main/x.mp3",
  };
  const wordUrl = (key: string) => URLS[key] ?? null;
  beforeEach(() => { dir = join(mkdtempSync(join(tmpdir(), "jhq-audio-")), "audio"); calls = []; });
  afterEach(() => rmSync(join(dir, ".."), { recursive: true, force: true }));

  it("downloads from the address in the reference data, lists, serves and keeps the file type", async () => {
    const r = audioStoreRoutes(dir, fakeFetch, wordUrl);
    expect(await (await r.request("/w200", { method: "POST" })).json()).toEqual({ id: "w200", bytes: 6 });
    await r.request("/w200", { method: "POST" }); // already saved
    expect(await (await r.request("/t0123456789ab", { method: "POST" })).json()).toEqual({ id: "t0123456789ab", bytes: 6 });
    expect(calls).toEqual([URL_200, URL_T]);
    expect(readdirSync(dir).sort()).toEqual(["t0123456789ab.mp3", "w200.wav"]);
    expect(await (await r.request("/")).json()).toEqual({ ids: ["t0123456789ab", "w200"], bytes: 12 });
    const got = await r.request("/w200");
    expect(got.headers.get("content-type")).toBe("audio/wav");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(wav);
    expect((await r.request("/t0123456789ab")).headers.get("content-type")).toBe("audio/mpeg");
    expect((await r.request("/w201")).status).toBe(404);
  });

  it("refuses recordings it can't place on Wikimedia or the Tofugu repository", async () => {
    const r = audioStoreRoutes(dir, fakeFetch, wordUrl);
    expect((await r.request("/w999", { method: "POST" })).status).toBe(404);
    expect((await r.request("/w666", { method: "POST" })).status).toBe(404);
    expect((await r.request("/t666666666666", { method: "POST" })).status).toBe(404);
    expect((await r.request("/wx", { method: "POST" })).status).toBe(400);
    expect((await r.request("/t123", { method: "POST" })).status).toBe(400);
    expect(calls).toEqual([]);
  });
});
