// Numbers, dates, times and counters: a table of known readings (standard first, then accepted
// variants), plus a cross-check against JMdict when the real database is present.
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  COUNTERS, NUMBER_CATEGORIES, clockReading, counterReading, dayReading, hourReading, itemReading, kanjiNumeral, minuteReading,
  monthReading, numberReading, parseDigits, pickItem, weekdayReading, type Counter, type Reading,
} from "../server/basics/numbers.ts";
import { rng } from "../server/basics/log.ts";

// [value, standard reading, ...other accepted readings]
type Row = [number, string, ...string[]];
const check = (r: Reading, [, main, ...alts]: Row) => {
  expect(r.main).toBe(main);
  expect(new Set(r.accepted)).toEqual(new Set([main, ...alts]));
};

describe("numbers", () => {
  const table: Row[] = [
    [0, "ゼロ", "れい"], [1, "いち"], [2, "に"], [3, "さん"], [4, "よん", "し"], [5, "ご"], [6, "ろく"], [7, "なな", "しち"], [8, "はち"],
    [9, "きゅう", "く"], [10, "じゅう"], [11, "じゅういち"], [14, "じゅうよん", "じゅうし"], [17, "じゅうなな", "じゅうしち"],
    [19, "じゅうきゅう", "じゅうく"], [20, "にじゅう"], [40, "よんじゅう", "しじゅう"], [44, "よんじゅうよん", "よんじゅうし", "しじゅうよん", "しじゅうし"],
    [70, "ななじゅう", "しちじゅう"], [90, "きゅうじゅう"], [99, "きゅうじゅうきゅう", "きゅうじゅうく"],
    [100, "ひゃく"], [101, "ひゃくいち"], [104, "ひゃくよん"], [110, "ひゃくじゅう"], [200, "にひゃく"], [300, "さんびゃく"], [400, "よんひゃく"],
    [500, "ごひゃく"], [600, "ろっぴゃく"], [700, "ななひゃく"], [800, "はっぴゃく"], [900, "きゅうひゃく"],
    [1000, "せん"], [2000, "にせん"], [3000, "さんぜん"], [4000, "よんせん"], [6000, "ろくせん"], [7000, "ななせん"], [8000, "はっせん"],
    [9000, "きゅうせん"], [1234, "せんにひゃくさんじゅうよん"], [1600, "せんろっぴゃく"], [3600, "さんぜんろっぴゃく"], [8800, "はっせんはっぴゃく"],
    [10000, "いちまん"], [10001, "いちまんいち"], [20000, "にまん"], [36000, "さんまんろくせん"], [100000, "じゅうまん"],
    [1000000, "ひゃくまん"], [3000000, "さんびゃくまん"], [10000000, "いっせんまん", "せんまん"], [11000000, "せんひゃくまん", "いっせんひゃくまん"],
    [30000000, "さんぜんまん"], [80000000, "はっせんまん"], [12345678, "せんにひゃくさんじゅうよんまんごせんろっぴゃくななじゅうはち", "いっせんにひゃくさんじゅうよんまんごせんろっぴゃくななじゅうはち"],
    [99999999, "きゅうせんきゅうひゃくきゅうじゅうきゅうまんきゅうせんきゅうひゃくきゅうじゅうきゅう"],
  ];
  it.each(table)("%i", (...row) => check(numberReading(row[0]), row));
  it("never accepts wrong sound changes", () => {
    expect(numberReading(300).accepted).not.toContain("さんひゃく");
    expect(numberReading(600).accepted).not.toContain("ろくひゃく");
    expect(numberReading(3000).accepted).not.toContain("さんせん");
    expect(numberReading(104).accepted).not.toContain("ひゃくし"); // し/く variants only under 100
  });
  it("rejects out-of-range numbers", () => {
    expect(() => numberReading(100_000_000)).toThrow();
    expect(() => numberReading(-1)).toThrow();
    expect(() => numberReading(1.5)).toThrow();
  });
  it.each([
    [15, "十五"], [20, "二十"], [100, "百"], [1000, "千"], [1100, "千百"], [3600, "三千六百"], [10000, "一万"], [10000000, "一千万"],
    [25000000, "二千五百万"], [99999999, "九千九百九十九万九千九百九十九"],
  ])("kanji numeral %i = %s", (n, k) => expect(kanjiNumeral(n)).toBe(k));
});

describe("counters", () => {
  const table: Record<Counter, Row[]> = {
    つ: [[1, "ひとつ"], [2, "ふたつ"], [3, "みっつ"], [4, "よっつ"], [5, "いつつ"], [6, "むっつ"], [7, "ななつ"], [8, "やっつ"], [9, "ここのつ"], [10, "とお"]],
    人: [[1, "ひとり"], [2, "ふたり"], [3, "さんにん"], [4, "よにん"], [5, "ごにん"], [6, "ろくにん"], [7, "しちにん", "ななにん"], [8, "はちにん"],
      [9, "きゅうにん", "くにん"], [10, "じゅうにん"], [11, "じゅういちにん"], [12, "じゅうににん"], [14, "じゅうよにん"], [20, "にじゅうにん"],
      [24, "にじゅうよにん"], [100, "ひゃくにん"]],
    本: [[1, "いっぽん"], [2, "にほん"], [3, "さんぼん"], [4, "よんほん"], [5, "ごほん"], [6, "ろっぽん"], [7, "ななほん"], [8, "はっぽん", "はちほん"],
      [9, "きゅうほん"], [10, "じゅっぽん", "じっぽん"], [11, "じゅういっぽん"], [13, "じゅうさんぼん"], [16, "じゅうろっぽん"],
      [20, "にじゅっぽん", "にじっぽん"], [100, "ひゃっぽん"], [300, "さんびゃっぽん"], [1000, "せんぼん"], [10000, "いちまんぼん"]],
    匹: [[1, "いっぴき"], [2, "にひき"], [3, "さんびき"], [4, "よんひき"], [5, "ごひき"], [6, "ろっぴき"], [7, "ななひき"], [8, "はっぴき", "はちひき"],
      [9, "きゅうひき"], [10, "じゅっぴき", "じっぴき"], [100, "ひゃっぴき"], [1000, "せんびき"]],
    杯: [[1, "いっぱい"], [2, "にはい"], [3, "さんばい"], [4, "よんはい"], [6, "ろっぱい"], [8, "はっぱい", "はちはい"], [10, "じゅっぱい", "じっぱい"],
      [100, "ひゃっぱい"]],
    枚: [[1, "いちまい"], [2, "にまい"], [3, "さんまい"], [4, "よんまい"], [6, "ろくまい"], [7, "ななまい"], [8, "はちまい"], [9, "きゅうまい"],
      [10, "じゅうまい"], [100, "ひゃくまい"]],
    個: [[1, "いっこ"], [2, "にこ"], [3, "さんこ"], [4, "よんこ"], [6, "ろっこ"], [7, "ななこ"], [8, "はっこ", "はちこ"], [9, "きゅうこ"],
      [10, "じゅっこ", "じっこ"], [100, "ひゃっこ"]],
    回: [[1, "いっかい"], [2, "にかい"], [3, "さんかい"], [4, "よんかい"], [6, "ろっかい"], [8, "はっかい", "はちかい"], [10, "じゅっかい", "じっかい"],
      [11, "じゅういっかい"], [100, "ひゃっかい"]],
    階: [[1, "いっかい"], [2, "にかい"], [3, "さんがい", "さんかい"], [4, "よんかい"], [6, "ろっかい"], [8, "はっかい", "はちかい"],
      [10, "じゅっかい", "じっかい"], [13, "じゅうさんがい", "じゅうさんかい"]],
    冊: [[1, "いっさつ"], [2, "にさつ"], [3, "さんさつ"], [4, "よんさつ"], [6, "ろくさつ"], [7, "ななさつ"], [8, "はっさつ", "はちさつ"],
      [10, "じゅっさつ", "じっさつ"], [100, "ひゃくさつ"]],
    歳: [[1, "いっさい"], [2, "にさい"], [3, "さんさい"], [6, "ろくさい"], [8, "はっさい"], [10, "じゅっさい", "じっさい"],
      [20, "はたち", "にじゅっさい", "にじっさい"], [21, "にじゅういっさい"], [100, "ひゃくさい"]],
  };
  for (const [c, rows] of Object.entries(table) as [Counter, Row[]][]) {
    it.each(rows)(`%i${c}`, (...row) => check(counterReading(row[0], c), row));
  }
  it("covers every counter", () => expect(Object.keys(table).sort()).toEqual(Object.keys(COUNTERS).sort()));
  it("つ only counts to 10", () => expect(() => counterReading(11, "つ")).toThrow());
  it("explains sound changes", () => {
    expect(counterReading(3, "本").notes.join(" ")).toMatch(/ぼん/);
    expect(counterReading(20, "歳").notes.join(" ")).toMatch(/はたち/);
  });
});

describe("dates and times", () => {
  it.each([
    [1, "いちがつ"], [2, "にがつ"], [3, "さんがつ"], [4, "しがつ"], [5, "ごがつ"], [6, "ろくがつ"], [7, "しちがつ"], [8, "はちがつ"], [9, "くがつ"],
    [10, "じゅうがつ"], [11, "じゅういちがつ"], [12, "じゅうにがつ"],
  ] as Row[])("%i月", (...row) => check(monthReading(row[0]), row));
  it.each([
    [1, "ついたち"], [2, "ふつか"], [3, "みっか"], [4, "よっか"], [5, "いつか"], [6, "むいか"], [7, "なのか", "なぬか"], [8, "ようか"], [9, "ここのか"],
    [10, "とおか"], [11, "じゅういちにち"], [12, "じゅうににち"], [13, "じゅうさんにち"], [14, "じゅうよっか"], [15, "じゅうごにち"],
    [16, "じゅうろくにち"], [17, "じゅうしちにち"], [18, "じゅうはちにち"], [19, "じゅうくにち"], [20, "はつか"], [21, "にじゅういちにち"],
    [22, "にじゅうににち"], [23, "にじゅうさんにち"], [24, "にじゅうよっか"], [25, "にじゅうごにち"], [26, "にじゅうろくにち"],
    [27, "にじゅうしちにち"], [28, "にじゅうはちにち"], [29, "にじゅうくにち"], [30, "さんじゅうにち"], [31, "さんじゅういちにち"],
  ] as Row[])("%i日", (...row) => check(dayReading(row[0]), row));
  it("weekdays", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => weekdayReading(i).main)).toEqual(["にちようび", "げつようび", "かようび", "すいようび", "もくようび", "きんようび", "どようび"]);
  });
  it.each([
    [0, "れいじ"], [1, "いちじ"], [2, "にじ"], [3, "さんじ"], [4, "よじ"], [5, "ごじ"], [6, "ろくじ"], [7, "しちじ", "ななじ"], [8, "はちじ"], [9, "くじ"],
    [10, "じゅうじ"], [11, "じゅういちじ"], [12, "じゅうにじ"], [14, "じゅうよじ"], [17, "じゅうしちじ", "じゅうななじ"], [19, "じゅうくじ"],
    [20, "にじゅうじ"], [24, "にじゅうよじ", "にじゅうよんじ"],
  ] as Row[])("%i時", (...row) => check(hourReading(row[0]), row));
  it.each([
    [1, "いっぷん"], [2, "にふん"], [3, "さんぷん"], [4, "よんぷん"], [5, "ごふん"], [6, "ろっぷん"], [7, "ななふん", "しちふん"],
    [8, "はっぷん", "はちふん"], [9, "きゅうふん"], [10, "じゅっぷん", "じっぷん"], [11, "じゅういっぷん"], [13, "じゅうさんぷん"],
    [15, "じゅうごふん"], [16, "じゅうろっぷん"], [20, "にじゅっぷん", "にじっぷん"], [30, "さんじゅっぷん", "さんじっぷん"],
    [45, "よんじゅうごふん"], [59, "ごじゅうきゅうふん"],
  ] as Row[])("%i分", (...row) => check(minuteReading(row[0]), row));
  it("clock times", () => {
    expect(clockReading(4, 30).accepted).toEqual(expect.arrayContaining(["よじさんじゅっぷん", "よじはん"]));
    expect(clockReading(9, 15).main).toBe("くじじゅうごふん");
    expect(clockReading(7, 0).main).toBe("しちじ");
  });
});

describe("picking and parsing", () => {
  it("every category produces a readable item", () => {
    const rand = rng(42);
    for (const c of NUMBER_CATEGORIES) for (let i = 0; i < 200; i++) expect(itemReading(pickItem(c, rand)).main).toMatch(/^[ぁ-ゖー]+$/);
  });
  it.each([
    ["3600", false, { n: 3600 }], ["3,600", false, { n: 3600 }], ["３６００", false, { n: 3600 }], ["2500万", false, { n: 25_000_000 }],
    ["4:15", true, { n: 4, m: 15 }], ["4時15分", true, { n: 4, m: 15 }], ["4時半", true, { n: 4, m: 30 }], ["4時", true, { n: 4, m: 0 }],
    ["four", false, null],
  ] as const)("parses %s", (raw, clock, out) => expect(parseDigits(raw, clock)).toEqual(out));
});

// Generated readings must agree with JMdict wherever it lists the same written form (一日 ついたち,
// 二十日 はつか, 三階 さんがい...). Uses the real database read-only; skipped if it isn't there.
const REAL_DB = join(import.meta.dirname, "..", "data", "reference.db"); // the dictionary lives in the reference database
describe.skipIf(!existsSync(REAL_DB))("JMdict cross-check", () => {
  // Same spelling, different word: 百歳 ひゃくねん (a century), 千歳 ちとせ, 十二分 じゅうにぶん (ample).
  const HOMOGRAPHS = new Set(["百歳", "千歳", "十二分"]);
  it("standard readings match JMdict's", () => {
    const db = new DatabaseSync(REAL_DB, { readOnly: true });
    const q = db.prepare(`SELECT json_extract(e.data, '$.kana') kana FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id WHERE f.text = ? AND f.kind = 'kanji'`);
    const k = kanjiNumeral;
    const items: [string, Reading][] = [];
    for (const c of Object.keys(COUNTERS) as Counter[]) for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 100, 1000]) {
      if (c !== "つ" || n <= 10) items.push([k(n) + c, counterReading(n, c)]);
    }
    for (let m = 1; m <= 12; m++) items.push([k(m) + "月", monthReading(m)]);
    for (let d = 1; d <= 31; d++) items.push([k(d) + "日", dayReading(d)]);
    for (let h = 1; h <= 24; h++) items.push([k(h) + "時", hourReading(h)]);
    for (let m = 1; m <= 59; m++) items.push([k(m) + "分", minuteReading(m)]);
    for (const n of [1, 2, 3, 4, 7, 9, 10, 14, 40, 70, 100, 300, 600, 800, 1000, 3000, 8000, 10000, 10000000]) items.push([k(n), numberReading(n)]);
    let compared = 0;
    const problems: string[] = [];
    for (const [written, r] of items) {
      if (HOMOGRAPHS.has(written)) continue;
      const rows = q.all(written) as { kana: string }[];
      if (!rows.length) continue;
      compared++;
      const jm = new Set(rows.flatMap((x) => (JSON.parse(x.kana) as { text: string }[]).map((t) => t.text)));
      if (!r.accepted.some((a) => jm.has(a))) problems.push(`${written}: ours ${r.accepted.join("/")}, JMdict ${[...jm].join("/")}`);
    }
    db.close();
    expect(problems).toEqual([]);
    expect(compared).toBeGreaterThan(100);
  });
});
