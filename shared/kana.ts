// The kana syllabaries as study items. Romaji is Hepburn; `alt` lists other spellings people type
// (Kunrei/Nihon-shiki and IME habits) so a typed answer like "si" for し is accepted.
export type KanaScript = "hiragana" | "katakana";
export type KanaGroup = "basic" | "voiced" | "combo" | "extended";

export interface Kana {
  kana: string;
  romaji: string;
  alt: string[];
  script: KanaScript;
  group: KanaGroup;
  row: string; // gojūon row label, e.g. "k", "s", "ky"
}

// [hiragana, romaji, alt..., row]
const BASIC: [string, string, string[], string][] = [
  ["あ", "a", [], "a"], ["い", "i", [], "a"], ["う", "u", [], "a"], ["え", "e", [], "a"], ["お", "o", [], "a"],
  ["か", "ka", [], "k"], ["き", "ki", [], "k"], ["く", "ku", [], "k"], ["け", "ke", [], "k"], ["こ", "ko", [], "k"],
  ["さ", "sa", [], "s"], ["し", "shi", ["si"], "s"], ["す", "su", [], "s"], ["せ", "se", [], "s"], ["そ", "so", [], "s"],
  ["た", "ta", [], "t"], ["ち", "chi", ["ti"], "t"], ["つ", "tsu", ["tu"], "t"], ["て", "te", [], "t"], ["と", "to", [], "t"],
  ["な", "na", [], "n"], ["に", "ni", [], "n"], ["ぬ", "nu", [], "n"], ["ね", "ne", [], "n"], ["の", "no", [], "n"],
  ["は", "ha", [], "h"], ["ひ", "hi", [], "h"], ["ふ", "fu", ["hu"], "h"], ["へ", "he", [], "h"], ["ほ", "ho", [], "h"],
  ["ま", "ma", [], "m"], ["み", "mi", [], "m"], ["む", "mu", [], "m"], ["め", "me", [], "m"], ["も", "mo", [], "m"],
  ["や", "ya", [], "y"], ["ゆ", "yu", [], "y"], ["よ", "yo", [], "y"],
  ["ら", "ra", [], "r"], ["り", "ri", [], "r"], ["る", "ru", [], "r"], ["れ", "re", [], "r"], ["ろ", "ro", [], "r"],
  ["わ", "wa", [], "w"], ["を", "wo", ["o"], "w"], ["ん", "n", ["nn", "n'"], "n'"],
];
const VOICED: [string, string, string[], string][] = [
  ["が", "ga", [], "g"], ["ぎ", "gi", [], "g"], ["ぐ", "gu", [], "g"], ["げ", "ge", [], "g"], ["ご", "go", [], "g"],
  ["ざ", "za", [], "z"], ["じ", "ji", ["zi"], "z"], ["ず", "zu", [], "z"], ["ぜ", "ze", [], "z"], ["ぞ", "zo", [], "z"],
  ["だ", "da", [], "d"], ["ぢ", "ji", ["di", "dzi"], "d"], ["づ", "zu", ["du", "dzu"], "d"], ["で", "de", [], "d"], ["ど", "do", [], "d"],
  ["ば", "ba", [], "b"], ["び", "bi", [], "b"], ["ぶ", "bu", [], "b"], ["べ", "be", [], "b"], ["ぼ", "bo", [], "b"],
  ["ぱ", "pa", [], "p"], ["ぴ", "pi", [], "p"], ["ぷ", "pu", [], "p"], ["ぺ", "pe", [], "p"], ["ぽ", "po", [], "p"],
];
const COMBO: [string, string, string[], string][] = [
  ["きゃ", "kya", [], "ky"], ["きゅ", "kyu", [], "ky"], ["きょ", "kyo", [], "ky"],
  ["しゃ", "sha", ["sya"], "sh"], ["しゅ", "shu", ["syu"], "sh"], ["しょ", "sho", ["syo"], "sh"],
  ["ちゃ", "cha", ["tya", "cya"], "ch"], ["ちゅ", "chu", ["tyu", "cyu"], "ch"], ["ちょ", "cho", ["tyo", "cyo"], "ch"],
  ["にゃ", "nya", [], "ny"], ["にゅ", "nyu", [], "ny"], ["にょ", "nyo", [], "ny"],
  ["ひゃ", "hya", [], "hy"], ["ひゅ", "hyu", [], "hy"], ["ひょ", "hyo", [], "hy"],
  ["みゃ", "mya", [], "my"], ["みゅ", "myu", [], "my"], ["みょ", "myo", [], "my"],
  ["りゃ", "rya", [], "ry"], ["りゅ", "ryu", [], "ry"], ["りょ", "ryo", [], "ry"],
  ["ぎゃ", "gya", [], "gy"], ["ぎゅ", "gyu", [], "gy"], ["ぎょ", "gyo", [], "gy"],
  ["じゃ", "ja", ["zya", "jya"], "j"], ["じゅ", "ju", ["zyu", "jyu"], "j"], ["じょ", "jo", ["zyo", "jyo"], "j"],
  ["びゃ", "bya", [], "by"], ["びゅ", "byu", [], "by"], ["びょ", "byo", [], "by"],
  ["ぴゃ", "pya", [], "py"], ["ぴゅ", "pyu", [], "py"], ["ぴょ", "pyo", [], "py"],
];
// Katakana-only combinations used for loanwords.
const EXTENDED_KATA: [string, string, string[], string][] = [
  ["ー", "-", ["ー", "long"], "mark"],
  ["ヴ", "vu", [], "v"], ["ファ", "fa", [], "f"], ["フィ", "fi", [], "f"], ["フェ", "fe", [], "f"], ["フォ", "fo", [], "f"],
  ["ティ", "ti", ["thi"], "t"], ["ディ", "di", ["dhi"], "d"], ["トゥ", "tu", ["twu"], "t"], ["ドゥ", "du", ["dwu"], "d"],
  ["ウィ", "wi", [], "w"], ["ウェ", "we", [], "w"], ["ウォ", "wo", [], "w"],
  ["シェ", "she", ["sye"], "sh"], ["ジェ", "je", ["zye", "jye"], "j"], ["チェ", "che", ["tye", "cye"], "ch"],
  ["ヴァ", "va", [], "v"], ["ヴィ", "vi", [], "v"], ["ヴェ", "ve", [], "v"], ["ヴォ", "vo", [], "v"],
];

const toKata = (s: string) => [...s].map((c) => (c >= "ぁ" && c <= "ゖ" ? String.fromCharCode(c.charCodeAt(0) + 0x60) : c)).join("");

function build(rows: [string, string, string[], string][], group: KanaGroup): Kana[] {
  return rows.flatMap(([h, romaji, alt, row]) => [
    { kana: h, romaji, alt, script: "hiragana" as const, group, row },
    { kana: toKata(h), romaji, alt, script: "katakana" as const, group, row },
  ]);
}

export const KANA: Kana[] = [
  ...build(BASIC, "basic"),
  ...build(VOICED, "voiced"),
  ...build(COMBO, "combo"),
  ...EXTENDED_KATA.map(([k, romaji, alt, row]) => ({ kana: k, romaji, alt, script: "katakana" as const, group: "extended" as const, row })),
];

// Reading cards only: these sound exactly like a much more common kana, so there is nothing to ask by
// ear. (を does too, but as a particle it can be heard in a phrase.)
export const SOUNDS_LIKE: Readonly<Record<string, string>> = { ぢ: "じ", づ: "ず", ヂ: "ジ", ヅ: "ズ", ヲ: "オ" };
export const NO_LISTENING: readonly string[] = Object.keys(SOUNDS_LIKE);
// を's listening card asks which particle is in a phrase, beside these. None of them sounds like
// any part of the phrases it plays (server/kanaAsked.ts), so が, は and へ aren't here.
export const PARTICLE_OPTIONS: readonly string[] = ["に", "で", "と", "も", "の"];

const BY_KANA = new Map(KANA.map((k) => [k.kana, k]));
export function kanaInfo(kana: string): Kana | undefined {
  return BY_KANA.get(kana);
}

// Accepts the Hepburn spelling or any listed alternative (case and spaces ignored).
export function kanaAnswerOk(kana: string, typed: string): boolean {
  const k = BY_KANA.get(kana);
  if (!k) return false;
  const t = typed.trim().toLowerCase().replace(/\s+/g, "");
  return t === k.romaji || k.alt.includes(t);
}
