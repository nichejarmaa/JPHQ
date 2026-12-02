// Rule-based readings of numbers, dates, times and counters, with every sound change spelled out.
// Pure (no database). `accepted` lists the standard reading first, then documented variants
// (e.g. はちふん next to はっぷん, じっぷん next to じゅっぷん). Covered by tests/basics-numbers.test.ts.

export interface Reading { main: string; accepted: string[]; notes: string[] }

const UNIT = ["", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"];
const HUNDRED = ["", "ひゃく", "にひゃく", "さんびゃく", "よんひゃく", "ごひゃく", "ろっぴゃく", "ななひゃく", "はっぴゃく", "きゅうひゃく"];
const THOUSAND = ["", "せん", "にせん", "さんぜん", "よんせん", "ごせん", "ろくせん", "ななせん", "はっせん", "きゅうせん"];

const uniq = (xs: string[]) => [...new Set(xs)];
function product(parts: string[][]): string[] {
  let out = [""];
  for (const p of parts) out = out.flatMap((a) => p.map((b) => a + b));
  return uniq(out);
}
const reading = (parts: string[][], notes: string[] = []): Reading => {
  const accepted = product(parts);
  return { main: accepted[0], accepted, notes: uniq(notes) };
};

// Parts of a 1..9999 chunk. `small` = the whole number is under 100, where 4/7/9 and 40/70 have
// their traditional alternatives (じゅうし, しじゅう, じゅうく); `final` = no まん follows.
function chunkParts(c: number, o: { inMan: boolean; small: boolean; strict: boolean }, notes: string[]): string[][] {
  const th = Math.floor(c / 1000), h = Math.floor(c / 100) % 10, t = Math.floor(c / 10) % 10, u = c % 10;
  const parts: string[][] = [];
  const alt = !o.strict && o.small;
  if (th) {
    if (th === 1 && o.inMan) parts.push(c === 1000 ? ["いっせん", "せん"] : ["せん", "いっせん"]);
    else parts.push([THOUSAND[th]]);
    if (th === 3) notes.push("3000 is さんぜん (せ → ぜ after ん).");
    if (th === 8) notes.push("8000 is はっせん (はち → はっ).");
    if (th === 1 && o.inMan) notes.push("Before まん, 1000 is usually いっせん: 1000万 = いっせんまん.");
  }
  if (h) {
    parts.push([HUNDRED[h]]);
    if (h === 3) notes.push("300 is さんびゃく (ひ → び after ん).");
    if (h === 6) notes.push("600 is ろっぴゃく (ろく → ろっ, ひ → ぴ).");
    if (h === 8) notes.push("800 is はっぴゃく (はち → はっ, ひ → ぴ).");
  }
  if (t) {
    if (t === 1) parts.push(["じゅう"]);
    else if (t === 4) parts.push(alt ? ["よんじゅう", "しじゅう"] : ["よんじゅう"]);
    else if (t === 7) parts.push(alt ? ["ななじゅう", "しちじゅう"] : ["ななじゅう"]);
    else parts.push([UNIT[t] + "じゅう"]);
  }
  if (u) {
    if (alt && u === 4) parts.push(["よん", "し"]);
    else if (alt && u === 7) parts.push(["なな", "しち"]);
    else if (alt && u === 9) parts.push(["きゅう", "く"]);
    else parts.push([UNIT[u]]);
  }
  return parts;
}

export const MAX_NUMBER = 99_999_999;

export function numberParts(n: number, strict = false, notes: string[] = []): string[][] {
  if (!Number.isInteger(n) || n < 0 || n > MAX_NUMBER) throw new RangeError(`number out of range: ${n}`);
  if (n === 0) return [strict ? ["ゼロ"] : ["ゼロ", "れい"]];
  const man = Math.floor(n / 10000), rest = n % 10000;
  const parts: string[][] = [];
  if (man) {
    parts.push(...chunkParts(man, { inMan: true, small: false, strict: true }, notes), ["まん"]);
    if (man === 1) notes.push("10,000 is いちまん (always with いち).");
  }
  if (rest) parts.push(...chunkParts(rest, { inMan: false, small: n < 100, strict }, notes));
  return parts;
}

export function numberReading(n: number): Reading {
  const notes: string[] = [];
  const parts = numberParts(n, false, notes);
  if (n < 100 && [4, 7, 9].includes(n % 10)) notes.push("4, 7 and 9 are usually よん, なな and きゅう when counting; し, しち and く are also used.");
  return reading(parts, notes);
}

// ---------- Kanji numerals ----------

const KD = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
function kanjiChunk(c: number, inMan: boolean) {
  const th = Math.floor(c / 1000), h = Math.floor(c / 100) % 10, t = Math.floor(c / 10) % 10, u = c % 10;
  return (th ? (th === 1 && !inMan ? "" : KD[th]) + "千" : "") + (h ? (h === 1 ? "" : KD[h]) + "百" : "") + (t ? (t === 1 ? "" : KD[t]) + "十" : "") + (u ? KD[u] : "");
}
export function kanjiNumeral(n: number): string {
  if (n === 0) return "零";
  const man = Math.floor(n / 10000), rest = n % 10000;
  return (man ? kanjiChunk(man, true) + "万" : "") + (rest ? kanjiChunk(rest, false) : "");
}

// ---------- Counters ----------

export const COUNTERS = {
  つ: { reading: "つ", use: "general things (native numbers, up to 10)" },
  人: { reading: "にん", use: "people" },
  本: { reading: "ほん", use: "long, thin things (pens, bottles, trees)" },
  匹: { reading: "ひき", use: "small animals, fish, insects" },
  杯: { reading: "はい", use: "cups, glasses, bowls (and their contents)" },
  枚: { reading: "まい", use: "flat things (paper, tickets, shirts)" },
  個: { reading: "こ", use: "small objects" },
  回: { reading: "かい", use: "times, occurrences" },
  冊: { reading: "さつ", use: "books, notebooks" },
  階: { reading: "かい", use: "floors of a building" },
  歳: { reading: "さい", use: "age (years old)" },
} as const;
export type Counter = keyof typeof COUNTERS;

const TSU = ["", "ひとつ", "ふたつ", "みっつ", "よっつ", "いつつ", "むっつ", "ななつ", "やっつ", "ここのつ", "とお"];

// The last spoken element of n decides the sound change: 13本 = じゅう + さんぼん, 20本 = にじゅっぽん.
interface Final { prefix: number; kind: "unit" | "ten" | "hundred" | "thousand" | "man"; digit: number; elem: string }
function splitFinal(n: number): Final {
  const u = n % 10, t = Math.floor(n / 10) % 10, h = Math.floor(n / 100) % 10, th = Math.floor(n / 1000) % 10;
  if (u) return { prefix: n - u, kind: "unit", digit: u, elem: UNIT[u] };
  if (t) return { prefix: n - t * 10, kind: "ten", digit: t, elem: (t === 1 ? "" : UNIT[t]) + "じゅう" };
  if (h) return { prefix: n - h * 100, kind: "hundred", digit: h, elem: HUNDRED[h] };
  if (th) return { prefix: n - th * 1000, kind: "thousand", digit: th, elem: THOUSAND[th] };
  return { prefix: 0, kind: "man", digit: 0, elem: numberReading(Math.floor(n / 10000)).main + "まん" };
}
const prefixParts = (p: number) => (p ? numberParts(p, true) : []);
// "に" of にじゅう, "" of じゅう: what comes before the じゅう that turns into じゅっ / じっ.
const tensStem = (f: Final) => f.elem.slice(0, -"じゅう".length);

type Row = { plain: string; voiced: string; half: string }; // ほん/ぼん/ぽん
const H_ROW: Record<string, Row> = {
  本: { plain: "ほん", voiced: "ぼん", half: "ぽん" },
  匹: { plain: "ひき", voiced: "びき", half: "ぴき" },
  杯: { plain: "はい", voiced: "ばい", half: "ぱい" },
  分: { plain: "ふん", voiced: "ぷん", half: "ぷん" },
};

// h-row counters (本 匹 杯) and 分: 1, 6, 8, 10, 100 geminate and take p; 3 and ～ん take b (分: p).
function hRow(n: number, c: keyof typeof H_ROW, notes: string[]): string[][] {
  const r = H_ROW[c];
  const f = splitFinal(n);
  const pre = prefixParts(f.prefix);
  const isMin = c === "分";
  let last: string[];
  if (f.kind === "unit") {
    const d = f.digit;
    if (d === 1) { last = ["いっ" + r.half]; notes.push(`1: いち → いっ, and ${r.plain} → ${r.half}.`); }
    else if (d === 3) { last = ["さん" + r.voiced]; notes.push(`3: after さん, ${r.plain} → ${r.voiced}.`); }
    else if (d === 4 && isMin) { last = ["よんぷん"]; notes.push("4分 is よんぷん."); }
    else if (d === 6) { last = ["ろっ" + r.half]; notes.push(`6: ろく → ろっ, and ${r.plain} → ${r.half}.`); }
    else if (d === 7 && isMin) { last = ["ななふん", "しちふん"]; }
    else if (d === 8) { last = ["はっ" + r.half, "はち" + r.plain]; notes.push(`8: はっ${r.half} (はち${r.plain} is also used).`); }
    else last = [UNIT[d] + r.plain];
  } else if (f.kind === "ten") {
    const stem = tensStem(f);
    last = [stem + "じゅっ" + r.half, stem + "じっ" + r.half];
    notes.push(`10: じゅう → じゅっ (or じっ), and ${r.plain} → ${r.half}.`);
  } else if (f.kind === "hundred") {
    last = [f.elem.slice(0, -1) + "っ" + r.half];
    notes.push(`100: ひゃく → ひゃっ, and ${r.plain} → ${r.half}.`);
  } else {
    last = [f.elem + r.voiced];
    notes.push(`After ～ん (せん, まん), ${r.plain} → ${r.voiced}.`);
  }
  return [...pre, last];
}

// k-row counters (個 回 階): 1, 6, 8, 10, 100 geminate; 3階 is さんがい (さんかい also used).
function kRow(n: number, c: "個" | "回" | "階", notes: string[]): string[][] {
  const base = COUNTERS[c].reading;
  const f = splitFinal(n);
  const pre = prefixParts(f.prefix);
  let last: string[];
  if (f.kind === "unit") {
    const d = f.digit;
    if (d === 1) { last = ["いっ" + base]; notes.push("1: いち → いっ."); }
    else if (d === 6) { last = ["ろっ" + base]; notes.push("6: ろく → ろっ."); }
    else if (d === 8) { last = ["はっ" + base, "はち" + base]; notes.push(`8: はっ${base} (はち${base} is also used).`); }
    else if (d === 3 && c === "階") { last = ["さんがい", "さんかい"]; notes.push("3階 is さんがい (かい → がい after ん; さんかい is also heard)."); }
    else last = [UNIT[d] + base];
  } else if (f.kind === "ten") {
    const stem = tensStem(f);
    last = [stem + "じゅっ" + base, stem + "じっ" + base];
    notes.push("10: じゅう → じゅっ (or じっ).");
  } else if (f.kind === "hundred") {
    last = [f.elem.slice(0, -1) + "っ" + base];
    notes.push("100: ひゃく → ひゃっ.");
  } else last = [f.elem + base];
  return [...pre, last];
}

// s-row counters (冊 歳): 1, 8, 10 geminate; 6 and 100 don't (ろくさつ, ひゃくさい).
function sRow(n: number, c: "冊" | "歳", notes: string[]): string[][] {
  const base = COUNTERS[c].reading;
  if (c === "歳" && n === 20) {
    notes.push("20 years old is はたち (にじゅっさい is also correct).");
    return [["はたち", "にじゅっさい", "にじっさい"]];
  }
  const f = splitFinal(n);
  const pre = prefixParts(f.prefix);
  let last: string[];
  if (f.kind === "unit") {
    const d = f.digit;
    if (d === 1) { last = ["いっ" + base]; notes.push("1: いち → いっ."); }
    else if (d === 8) { last = c === "冊" ? ["はっさつ", "はちさつ"] : ["はっさい"]; notes.push("8: はち → はっ."); }
    else last = [UNIT[d] + base];
  } else if (f.kind === "ten") {
    const stem = tensStem(f);
    last = [stem + "じゅっ" + base, stem + "じっ" + base];
    notes.push("10: じゅう → じゅっ (or じっ).");
  } else last = [f.elem + base];
  return [...pre, last];
}

function people(n: number, notes: string[]): string[][] {
  if (n === 1) { notes.push("1 person is ひとり (native number)."); return [["ひとり"]]; }
  if (n === 2) { notes.push("2 people is ふたり (native number)."); return [["ふたり"]]; }
  const f = splitFinal(n);
  const pre = prefixParts(f.prefix);
  let last: string[];
  if (f.kind === "unit" && f.digit === 4) { last = ["よにん"]; notes.push("4 people is よにん (not よんにん)."); }
  else if (f.kind === "unit" && f.digit === 7) { last = ["しちにん", "ななにん"]; notes.push("7 people: しちにん or ななにん."); }
  else if (f.kind === "unit" && f.digit === 9) { last = ["きゅうにん", "くにん"]; notes.push("9 people: きゅうにん (くにん is also used)."); }
  else last = [f.elem + "にん"];
  if (n > 10 && n % 10 === 1) notes.push("From 11 on, people use Sino-Japanese numbers: じゅういちにん, not じゅうひとり.");
  return [...pre, last];
}

export function counterReading(n: number, c: Counter): Reading {
  const notes: string[] = [];
  if (c === "つ") {
    if (n < 1 || n > 10) throw new RangeError("～つ counts 1 to 10");
    notes.push("～つ uses the native Japanese numbers: ひとつ, ふたつ, みっつ … とお (10 has no つ).");
    return reading([[TSU[n]]], notes);
  }
  if (n < 1) throw new RangeError("counters start at 1");
  let parts: string[][];
  if (c === "本" || c === "匹" || c === "杯") parts = hRow(n, c, notes);
  else if (c === "個" || c === "回" || c === "階") parts = kRow(n, c, notes);
  else if (c === "冊" || c === "歳") parts = sRow(n, c, notes);
  else if (c === "人") parts = people(n, notes);
  else {
    const f = splitFinal(n);
    parts = [...prefixParts(f.prefix), [f.elem + COUNTERS[c].reading]];
    notes.push(`${COUNTERS[c].reading} has no sound changes.`);
  }
  return reading(parts, notes);
}

// ---------- Dates and times ----------

const MONTH_UNIT: Record<number, string> = { 4: "し", 7: "しち", 9: "く" };
export function monthReading(m: number): Reading {
  if (m < 1 || m > 12) throw new RangeError("month 1..12");
  const notes: string[] = [];
  if (m in MONTH_UNIT) notes.push(`${m}月 is ${MONTH_UNIT[m]}がつ (not ${UNIT[m]}がつ).`);
  const r = m < 10 ? (MONTH_UNIT[m] ?? UNIT[m]) : "じゅう" + UNIT[m - 10];
  return reading([[r + "がつ"]], notes);
}

const DAY_SPECIAL: Record<number, string[]> = {
  1: ["ついたち"], 2: ["ふつか"], 3: ["みっか"], 4: ["よっか"], 5: ["いつか"], 6: ["むいか"], 7: ["なのか", "なぬか"],
  8: ["ようか"], 9: ["ここのか"], 10: ["とおか"], 14: ["じゅうよっか"], 20: ["はつか"], 24: ["にじゅうよっか"],
};
export function dayReading(d: number): Reading {
  if (d < 1 || d > 31) throw new RangeError("day 1..31");
  const notes: string[] = [];
  if (DAY_SPECIAL[d]) {
    if (d <= 10) notes.push("Days 1–10 use native Japanese readings (ついたち, ふつか … とおか).");
    if (d === 14 || d === 24) notes.push("14th and 24th end in よっか, like the 4th.");
    if (d === 20) notes.push("The 20th is はつか.");
    return reading([DAY_SPECIAL[d]], notes);
  }
  const u = d % 10;
  const head = prefixParts(d - u);
  const tail = u === 7 ? "しちにち" : u === 9 ? "くにち" : UNIT[u] + "にち";
  if (u === 7 || u === 9) notes.push(`Days ending in ${u} use ${u === 7 ? "しち" : "く"}: ${tail}.`);
  else notes.push("Other days are the number + にち.");
  return reading([...head, [tail]], notes);
}

export const WEEKDAYS = [
  { kanji: "日曜日", reading: "にちようび", en: "Sunday" },
  { kanji: "月曜日", reading: "げつようび", en: "Monday" },
  { kanji: "火曜日", reading: "かようび", en: "Tuesday" },
  { kanji: "水曜日", reading: "すいようび", en: "Wednesday" },
  { kanji: "木曜日", reading: "もくようび", en: "Thursday" },
  { kanji: "金曜日", reading: "きんようび", en: "Friday" },
  { kanji: "土曜日", reading: "どようび", en: "Saturday" },
];
export function weekdayReading(i: number): Reading {
  const w = WEEKDAYS[i];
  if (!w) throw new RangeError("weekday 0..6");
  return reading([[w.reading]], [`${w.kanji} = ${w.en}.`]);
}

export function hourReading(h: number): Reading {
  if (h < 0 || h > 24) throw new RangeError("hour 0..24");
  const notes: string[] = [];
  if (h === 0) return reading([["れいじ"]], ["0時 is れいじ."]);
  const u = h % 10;
  const head = prefixParts(h - u);
  let tail: string[];
  if (u === 4) { tail = ["よじ"]; notes.push("4時 is よじ (not よんじ)."); }
  else if (u === 7) { tail = ["しちじ", "ななじ"]; notes.push("7時 is しちじ (ななじ is also heard)."); }
  else if (u === 9) { tail = ["くじ"]; notes.push("9時 is くじ (not きゅうじ)."); }
  else tail = [UNIT[u] + "じ"]; // u = 0 (10時, 20時): じゅう + じ
  if (h === 24) tail.push("よんじ"); // 24時 (midnight): JMdict lists にじゅうよんじ
  return reading([...head, tail], notes);
}

export function minuteReading(m: number): Reading {
  if (m < 1 || m > 59) throw new RangeError("minute 1..59");
  const notes: string[] = [];
  return reading(hRow(m, "分", notes), notes);
}

export function clockReading(h: number, m: number): Reading {
  const hr = hourReading(h);
  if (m === 0) return hr;
  const mr = minuteReading(m);
  const parts = [hr.accepted, m === 30 ? [...mr.accepted, "はん"] : mr.accepted];
  return reading(parts, [...hr.notes, ...mr.notes, ...(m === 30 ? ["30分 can also be 半 (はん)."] : [])]);
}

// ---------- Categories (what the drill asks and logs as `key`) ----------

export const NUMBER_CATEGORIES = [
  "number:small", "number:hundreds", "number:thousands", "number:man",
  "date:month", "date:day", "date:weekday",
  "time:hour", "time:minute", "time:clock",
  ...(Object.keys(COUNTERS) as Counter[]).map((c) => `counter:${c}` as const),
] as const;
export type NumberCategory = (typeof NUMBER_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<NumberCategory, string> = {
  "number:small": "Numbers 1–99", "number:hundreds": "Hundreds", "number:thousands": "Thousands", "number:man": "万 (ten-thousands)",
  "date:month": "Months", "date:day": "Days of the month", "date:weekday": "Days of the week",
  "time:hour": "Hours (時)", "time:minute": "Minutes (分)", "time:clock": "Clock times",
  ...(Object.fromEntries((Object.keys(COUNTERS) as Counter[]).map((c) => [`counter:${c}`, `Counter ～${c}`])) as Record<`counter:${Counter}`, string>),
};

export interface NumberItem { category: NumberCategory; n: number; m?: number }

export function itemReading(it: NumberItem): Reading {
  const [kind, sub] = it.category.split(":");
  if (kind === "number") return numberReading(it.n);
  if (kind === "counter") return counterReading(it.n, sub as Counter);
  if (it.category === "date:month") return monthReading(it.n);
  if (it.category === "date:day") return dayReading(it.n);
  if (it.category === "date:weekday") return weekdayReading(it.n);
  if (it.category === "time:hour") return hourReading(it.n);
  if (it.category === "time:minute") return minuteReading(it.n);
  return clockReading(it.n, it.m ?? 0);
}

// How the item is written: Arabic digits (as most everyday text) or kanji numerals.
export function itemWritten(it: NumberItem, kanji = false): string {
  const num = (n: number) => (kanji ? kanjiNumeral(n) : it.category.startsWith("number:") ? n.toLocaleString("en-US") : String(n));
  const [kind, sub] = it.category.split(":");
  if (kind === "number") return num(it.n);
  if (kind === "counter") return num(it.n) + sub;
  switch (it.category) {
    case "date:month": return num(it.n) + "月";
    case "date:day": return num(it.n) + "日";
    case "date:weekday": return WEEKDAYS[it.n].kanji;
    case "time:hour": return num(it.n) + "時";
    case "time:minute": return num(it.n) + "分";
    default: return num(it.n) + "時" + (it.m ? num(it.m) + "分" : "");
  }
}

// The digits answer for listening / kana modes ("4:15" for clock times).
export function itemDigits(it: NumberItem): string {
  if (it.category === "time:clock") return `${it.n}:${String(it.m ?? 0).padStart(2, "0")}`;
  return String(it.n);
}

// Template shown while listening: "＿本", "＿月＿", "＿:＿".
export function itemHint(it: NumberItem): string {
  const [kind, sub] = it.category.split(":");
  if (kind === "number") return "a number";
  if (kind === "counter") return `＿${sub}`;
  return ({ "date:month": "＿月", "date:day": "＿日", "time:hour": "＿時", "time:minute": "＿分", "time:clock": "＿:＿ (e.g. 4:15)" } as Record<string, string>)[it.category] ?? "";
}

// Parse a digits answer: full-width digits, commas, "2500万", "4:15", "4時15分", "4時半".
export function parseDigits(raw: string, clock: boolean): { n: number; m?: number } | null {
  const s = raw.normalize("NFKC").replace(/[,\s、]/g, "");
  if (clock) {
    const m = s.match(/^(\d{1,2})(?::|時)(\d{1,2}|半)?分?$/) ?? s.match(/^(\d{1,2})$/);
    if (!m) return null;
    return { n: Number(m[1]), m: m[2] === "半" ? 30 : m[2] ? Number(m[2]) : 0 };
  }
  const man = s.match(/^(\d+)万(\d*)$/);
  if (man) return { n: Number(man[1]) * 10000 + (man[2] ? Number(man[2]) : 0) };
  return /^\d+$/.test(s) ? { n: Number(s) } : null;
}

// ---------- Picking an item ----------

export function pickItem(category: NumberCategory, rand: () => number): NumberItem {
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const [kind, sub] = category.split(":");
  if (kind === "counter") {
    if (sub === "つ") return { category, n: int(1, 10) };
    if (sub === "歳" && rand() < 0.15) return { category, n: 20 };
    const n = rand() < 0.8 ? int(1, 10) : sub === "階" ? int(11, 20) : int(11, 30);
    return { category, n };
  }
  switch (category) {
    case "number:small": return { category, n: int(1, 99) };
    case "number:hundreds": return { category, n: rand() < 0.5 ? int(1, 9) * 100 : int(100, 999) };
    case "number:thousands": return { category, n: rand() < 0.5 ? int(1, 9) * 1000 + int(0, 9) * 100 : int(1000, 9999) };
    case "number:man": {
      const r = rand();
      const n = r < 0.4 ? int(1, 99) * 10000 : r < 0.7 ? int(1, 9) * 10_000_000 + int(0, 9) * 1_000_000 : int(10000, MAX_NUMBER);
      return { category, n };
    }
    case "date:month": return { category, n: int(1, 12) };
    case "date:day": {
      const special = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 14, 20, 24];
      return { category, n: rand() < 0.5 ? special[int(0, special.length - 1)] : int(1, 31) };
    }
    case "date:weekday": return { category, n: int(0, 6) };
    case "time:hour": return { category, n: rand() < 0.8 ? int(1, 12) : int(13, 24) };
    case "time:minute": return { category, n: rand() < 0.5 ? int(1, 10) : int(11, 59) };
    default: return { category, n: int(1, 12), m: rand() < 0.3 ? [0, 15, 30, 45][int(0, 3)] : int(1, 59) };
  }
}
