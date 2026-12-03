// The official JLPT practice workbooks (日本語能力試験 公式問題集, 第一集 2012 and 第二集 2018), published
// free by the Japan Foundation and JEES on jlpt.jp: real questions used in tests since 2010, about
// one full test per level. Japanese HQ does NOT copy them: the app links to the question booklets
// and plays the official audio from jlpt.jp on your device (personal study, which the jlpt.jp site
// policy allows), and only keeps the answer keys below — the 正答表 numbers, credited — so it can
// time each paper and score your answer sheet.
//
// Keys transcribed from the official 正答表 PDFs (sample2018/pdf/NXanswer.pdf, sample2012/…).
// Index: https://www.jlpt.jp/samples/sampleindex.html. Worked examples (例) are not scored.
// Times: the workbooks follow the test format before the shorter N4/N5 (2020) and N1 listening
// (2022) sections, so these papers use the times of that format.
import type { Scoring } from "./jlptMock.ts";

export const OFFICIAL_SETS = {
  "2018": { jp: "日本語能力試験 公式問題集 第二集", label: "Official Practice Workbook, Vol. 2 (2018)", base: "https://www.jlpt.jp/samples/sample2018/" },
  "2012": { jp: "日本語能力試験 公式問題集 第一集", label: "Official Practice Workbook, Vol. 1 (2012)", base: "https://www.jlpt.jp/samples/sample2012/" },
} as const;
export type OfficialSet = keyof typeof OFFICIAL_SETS;
export const OFFICIAL_INDEX = "https://www.jlpt.jp/e/samples/sampleindex.html";
// jlpt.jp was closed for maintenance in December 2026; the Internet Archive keeps copies.
export const archived = (url: string) => `https://web.archive.org/web/2026/${url}`;

interface PaperDef { key: string; jp: string; label: string; minutes: number; booklets: ("V" | "G" | "R" | "L")[]; listening?: boolean;
  // 問題 number → scoring section (anything not listed: the paper's default).
  scoring: Scoring; readingFrom?: number }
const BOOKLET = { V: "文字・語彙", G: "文法", R: "読解", L: "聴解" } as const;

const PAPERS: Record<number, PaperDef[]> = {
  1: [
    { key: "lang-read", jp: "言語知識（文字・語彙・文法）・読解", label: "Language knowledge and reading", minutes: 110, booklets: ["V", "G", "R"], scoring: "language", readingFrom: 8 },
    { key: "listening", jp: "聴解", label: "Listening", minutes: 60, booklets: ["L"], listening: true, scoring: "listening" },
  ],
  2: [
    { key: "lang-read", jp: "言語知識（文字・語彙・文法）・読解", label: "Language knowledge and reading", minutes: 105, booklets: ["V", "G", "R"], scoring: "language", readingFrom: 10 },
    { key: "listening", jp: "聴解", label: "Listening", minutes: 50, booklets: ["L"], listening: true, scoring: "listening" },
  ],
  3: [
    { key: "vocab", jp: "言語知識（文字・語彙）", label: "Language knowledge (vocabulary)", minutes: 30, booklets: ["V"], scoring: "language" },
    { key: "grammar-read", jp: "言語知識（文法）・読解", label: "Language knowledge (grammar) and reading", minutes: 70, booklets: ["G", "R"], scoring: "language", readingFrom: 4 },
    { key: "listening", jp: "聴解", label: "Listening", minutes: 40, booklets: ["L"], listening: true, scoring: "listening" },
  ],
  4: [
    { key: "vocab", jp: "言語知識（文字・語彙）", label: "Language knowledge (vocabulary)", minutes: 30, booklets: ["V"], scoring: "langread" },
    { key: "grammar-read", jp: "言語知識（文法）・読解", label: "Language knowledge (grammar) and reading", minutes: 60, booklets: ["G", "R"], scoring: "langread" },
    { key: "listening", jp: "聴解", label: "Listening", minutes: 35, booklets: ["L"], listening: true, scoring: "listening" },
  ],
  5: [
    { key: "vocab", jp: "言語知識（文字・語彙）", label: "Language knowledge (vocabulary)", minutes: 25, booklets: ["V"], scoring: "langread" },
    { key: "grammar-read", jp: "言語知識（文法）・読解", label: "Language knowledge (grammar) and reading", minutes: 50, booklets: ["G", "R"], scoring: "langread" },
    { key: "listening", jp: "聴解", label: "Listening", minutes: 30, booklets: ["L"], listening: true, scoring: "listening" },
  ],
};

// 正答表: one string per paper, 問題 separated by spaces, answers as digits in question order.
// Question numbers run on through a paper's 問題 except in 聴解, where each 問題 starts at 1.
const KEYS: Record<OfficialSet, Record<number, string[]>> = {
  "2018": {
    1: [
      "123142 2131244 414323 143213 4231334214 21432 21134 3231 342214233 4212 33 2144 14",
      "142122 2443412 243312 23231332123123 2212",
    ],
    2: [
      "24231 23214 13341 2132314 14342 34142 112314223434 34123 22413 23421 131412231 43 243 43",
      "12243 321241 21312 232131222113 3131",
    ],
    3: [
      "42132431 433214 24131324412 41312 32213",
      "2431423231241 24213 34132 3241 234341 4413 22",
      "231212 241134 342 1233 132113212",
    ],
    4: [
      "341243421 234134 1223214341 22413 31324",
      "342141342432312 12314 31423 4234 3123 41",
      "13243331 1242243 22132 13312321",
    ],
    5: [
      "413134142322 43211432 4431212341 21324",
      "2414231312432431 42321 21433 321 23 4",
      "3142143 413122 33122 132121",
    ],
  },
  "2012": {
    1: [
      "312234 3214322 414142 134123 4124232441 11423 32411 243 413212334 1122 32 4141 41",
      "344133 4233132 213223 3223231312213 2214",
    ],
    2: [
      "23143 32142 12142 4412112 34133 43324 324413331221 21433 24131 32212 344314321 13 244 41",
      "23321 234232 14312 31311332312 3413",
    ],
    3: [
      "32231424 341223 243312321 14323 41411",
      "2243412344231 24213 34321 3334 341321 1442 23",
      "241232 314244 224 2321 31322132",
    ],
    4: [
      "114223124 143441 432243123 32132 43412",
      "341242312411342 32433 23214 4323 2441 32",
      "14343221 4233123 12121 23212331",
    ],
    5: [
      "2412234223 12344131 4311321424 31234",
      "2324323133114241 41422 42431 234 41 2",
      "2233144 432413 13232 112331",
    ],
  },
};

export interface OfficialQuestion { label: string; mondai: number; answer: number; scoring: Scoring }
export interface OfficialPaper {
  key: string; jp: string; label: string; minutes: number; listening: boolean;
  booklets: { jp: string; url: string; archive: string }[];
  audio: { mondai: number; url: string; archive: string }[];
  questions: OfficialQuestion[];
}

export function officialPapers(set: OfficialSet, level: number): OfficialPaper[] {
  const base = OFFICIAL_SETS[set].base;
  const link = (url: string) => ({ url, archive: archived(url) });
  return PAPERS[level].map((p, i) => {
    const groups = KEYS[set][level][i].split(" ");
    const questions: OfficialQuestion[] = [];
    let n = 0;
    groups.forEach((digits, g) => {
      const mondai = g + 1;
      [...digits].forEach((d, j) => {
        n++;
        // N1/N2 listening ends with 統合理解: 1, 2, then two questions on the third talk.
        const last = p.listening && level <= 2 && mondai === groups.length;
        const label = p.listening ? (last && j >= 2 ? `${mondai}-3 質問${j - 1}` : `${mondai}-${j + 1}`) : String(n);
        const scoring = p.readingFrom && mondai >= p.readingFrom ? "reading" : p.scoring;
        questions.push({ label, mondai, answer: Number(d) - 1, scoring });
      });
    });
    return {
      key: p.key, jp: p.jp, label: p.label, minutes: p.minutes, listening: !!p.listening,
      booklets: p.booklets.map((b) => ({ jp: BOOKLET[b], ...link(`${base}pdf/N${level}${b}.pdf`) })),
      // 第一集's 問題2 audio is published under sample2017.
      audio: p.listening ? groups.map((_, g) => ({ mondai: g + 1, ...link(set === "2012" && g === 1 ? `https://www.jlpt.jp/samples/sample2017/mp3/N${level}Q2.mp3` : `${base}mp3/N${level}Q${g + 1}.mp3`) })) : [],
      questions,
    };
  });
}

export function officialFiles(set: OfficialSet, level: number) {
  const base = OFFICIAL_SETS[set].base;
  const f = (name: string, jp: string) => ({ jp, url: `${base}pdf/N${level}${name}.pdf`, archive: archived(`${base}pdf/N${level}${name}.pdf`) });
  return [f("sheet", "解答用紙"), f("answer", "正答表"), f("script", "聴解スクリプト")];
}
