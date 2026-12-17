// Rule-based conjugation of verbs and adjectives, driven by JMdict part-of-speech tags.
// Pure (no database, no Node APIs) so the client can import the labels too. Every rule here is
// covered by the table in tests/basics-conjugate.test.ts; no form is ever looked up or guessed.

export type ConjClass =
  | "v1" | "v1-s"
  | "v5u" | "v5k" | "v5g" | "v5s" | "v5t" | "v5n" | "v5b" | "v5m" | "v5r"
  | "v5k-s" | "v5r-i" | "v5aru" | "v5u-s"
  | "vs-i" | "vs" | "vk" | "vz"
  | "adj-i" | "adj-ix" | "adj-na";

export type Group = "ichidan" | "godan" | "irregular" | "i-adj" | "na-adj";

export const FORMS = [
  "dict", "polite", "polite_neg", "polite_past", "polite_past_neg",
  "te", "ta", "nai", "nakatta",
  "potential", "volitional", "ba", "passive", "causative",
] as const;
export type Form = (typeof FORMS)[number];

// ja = label for verbs, jaAdj = label for adjectives (丁寧形 is the polite form of an adjective).
export const FORM_INFO: Record<Form, { ja: string; jaAdj?: string; en: string; level: 5 | 4 }> = {
  dict: { ja: "辞書形", en: "dictionary form", level: 5 },
  polite: { ja: "ます形", jaAdj: "丁寧形", en: "polite", level: 5 },
  polite_neg: { ja: "ます形・否定", jaAdj: "丁寧形・否定", en: "polite negative", level: 5 },
  polite_past: { ja: "ます形・過去", jaAdj: "丁寧形・過去", en: "polite past", level: 5 },
  polite_past_neg: { ja: "ます形・過去否定", jaAdj: "丁寧形・過去否定", en: "polite past negative", level: 5 },
  te: { ja: "て形", en: "te-form", level: 5 },
  ta: { ja: "た形", en: "plain past", level: 5 },
  nai: { ja: "ない形", en: "plain negative", level: 5 },
  nakatta: { ja: "なかった形", en: "plain past negative", level: 5 },
  potential: { ja: "可能形", en: "potential (can …)", level: 4 },
  volitional: { ja: "意向形", en: "volitional (let's …)", level: 4 },
  ba: { ja: "ば形（仮定形）", en: "ba-conditional (if …)", level: 4 },
  passive: { ja: "受身形", en: "passive", level: 4 },
  causative: { ja: "使役形", en: "causative (make / let …)", level: 4 },
};

export const GROUP_LABEL: Record<Group, string> = {
  ichidan: "ichidan verbs", godan: "godan verbs", irregular: "irregular verbs", "i-adj": "い-adjectives", "na-adj": "な-adjectives",
};

export function formLabel(form: Form, group: Group) {
  const f = FORM_INFO[form];
  return { ja: group === "i-adj" || group === "na-adj" ? f.jaAdj ?? f.ja : f.ja, en: f.en };
}

// Which tag decides the class, in priority order. Only the first sense is used: later senses can
// carry tags that don't describe the headword's normal use.
const PRIORITY: ConjClass[] = [
  "vk", "vs-i", "vz", "v5k-s", "v5r-i", "v5aru", "v5u-s", "v1", "v1-s",
  "v5u", "v5k", "v5g", "v5s", "v5t", "v5n", "v5b", "v5m", "v5r",
  "adj-ix", "adj-i", "vs", "adj-na",
];
export function classOf(pos: string[]): ConjClass | null {
  for (const c of PRIORITY) if (pos.includes(c)) return c;
  return null;
}

export function groupOf(cls: ConjClass): Group {
  if (cls === "v1" || cls === "v1-s" || cls === "vz") return "ichidan";
  if (cls === "vs-i" || cls === "vs" || cls === "vk") return "irregular";
  if (cls === "adj-i" || cls === "adj-ix") return "i-adj";
  if (cls === "adj-na") return "na-adj";
  return "godan";
}
// ずる verbs (信ずる) are grouped with ichidan because their modern forms are じる forms; 行く, ある,
// なさる and 問う are godan verbs with one or two exceptional forms.

const ADJ_FORMS: Form[] = ["dict", "polite", "polite_neg", "polite_past", "polite_past_neg", "te", "ta", "nai", "nakatta", "ba"];
export function formsFor(cls: ConjClass): Form[] {
  const g = groupOf(cls);
  if (g === "i-adj" || g === "na-adj") return ADJ_FORMS;
  // なさる/いらっしゃる/くださる/おっしゃる/ござる: honorific verbs; potential, volitional, passive and
  // causative are not forms a learner meets, so they're not asked.
  if (cls === "v5aru") return ["dict", "polite", "polite_neg", "polite_past", "polite_past_neg", "te", "ta", "nai", "nakatta", "ba"];
  // くれる (give to me) isn't used in potential, volitional, passive or causative.
  if (cls === "v1-s") return ["dict", "polite", "polite_neg", "polite_past", "polite_past_neg", "te", "ta", "nai", "nakatta", "ba"];
  // ある has no ordinary potential, passive or causative.
  if (cls === "v5r-i") return ["dict", "polite", "polite_neg", "polite_past", "polite_past_neg", "te", "ta", "nai", "nakatta", "volitional", "ba"];
  return [...FORMS];
}

// Godan endings: [a, i, e, o, te, ta]
const GODAN: Record<string, [string, string, string, string, string, string]> = {
  う: ["わ", "い", "え", "お", "って", "った"],
  く: ["か", "き", "け", "こ", "いて", "いた"],
  ぐ: ["が", "ぎ", "げ", "ご", "いで", "いだ"],
  す: ["さ", "し", "せ", "そ", "して", "した"],
  つ: ["た", "ち", "て", "と", "って", "った"],
  ぬ: ["な", "に", "ね", "の", "んで", "んだ"],
  ぶ: ["ば", "び", "べ", "ぼ", "んで", "んだ"],
  む: ["ま", "み", "め", "も", "んで", "んだ"],
  る: ["ら", "り", "れ", "ろ", "って", "った"],
};
export const GODAN_END: Partial<Record<ConjClass, string>> = {
  v5u: "う", "v5u-s": "う", v5k: "く", "v5k-s": "く", v5g: "ぐ", v5s: "す", v5t: "つ", v5n: "ぬ", v5b: "ぶ", v5m: "む",
  v5r: "る", "v5r-i": "る", v5aru: "る",
};

export class ConjugationError extends Error {}

// All accepted spellings of `form`, the standard one first. `text` is either the kana reading or
// a written form whose ending is kana (食べる, 行く, 来る, 勉強 for a する noun).
export function conjugate(text: string, cls: ConjClass, form: Form): string[] {
  if (!formsFor(cls).includes(form)) throw new ConjugationError(`${form} is not asked for ${cls}`);
  switch (cls) {
    case "v1": case "v1-s": {
      if (!text.endsWith("る")) throw new ConjugationError(`ichidan verb must end in る: ${text}`);
      return ichidan(text.slice(0, -1), form, text);
    }
    case "vz": return zuru(text, form);
    case "vs-i": case "vs": return suru(cls === "vs" ? text : stripEnd(text, ["する", "為る"]), form);
    case "vk": return kuru(text, form);
    case "adj-i": case "adj-ix": return adjI(text, cls, form);
    case "adj-na": return adjNa(text, form);
    default: return godan(text, cls, form);
  }
}

function stripEnd(text: string, ends: string[]) {
  const e = ends.find((x) => text.endsWith(x));
  if (e === undefined) throw new ConjugationError(`${text} must end in ${ends.join(" / ")}`);
  return text.slice(0, -e.length);
}

function ichidan(stem: string, form: Form, dict: string): string[] {
  switch (form) {
    case "dict": return [dict];
    case "polite": return [stem + "ます"];
    case "polite_neg": return [stem + "ません"];
    case "polite_past": return [stem + "ました"];
    case "polite_past_neg": return [stem + "ませんでした"];
    case "te": return [stem + "て"];
    case "ta": return [stem + "た"];
    case "nai": return [stem + "ない"];
    case "nakatta": return [stem + "なかった"];
    // ら抜き (食べれる) is common in speech; accepted as a variant, the standard form is shown.
    case "potential": return [stem + "られる", stem + "れる"];
    case "volitional": return [stem + "よう"];
    case "ba": return [stem + "れば"];
    case "passive": return [stem + "られる"];
    case "causative": return [stem + "させる"];
  }
}

function godan(text: string, cls: ConjClass, form: Form): string[] {
  const end = GODAN_END[cls]!;
  if (!text.endsWith(end)) throw new ConjugationError(`${cls} verb must end in ${end}: ${text}`);
  const stem = text.slice(0, -1);
  const [a, i, e, o, te, ta] = GODAN[end];
  // 行く: 行って/行った. 問う/請う: 問うて/問うた. なさる etc.: なさいます.
  const teForm = cls === "v5k-s" ? "って" : cls === "v5u-s" ? "うて" : te;
  const taForm = cls === "v5k-s" ? "った" : cls === "v5u-s" ? "うた" : ta;
  const masu = stem + (cls === "v5aru" ? "い" : i);
  switch (form) {
    case "dict": return [text];
    case "polite": return [masu + "ます"];
    case "polite_neg": return [masu + "ません"];
    case "polite_past": return [masu + "ました"];
    case "polite_past_neg": return [masu + "ませんでした"];
    case "te": return [stem + teForm];
    case "ta": return [stem + taForm];
    // ある → ない (also written 無い); never あらない.
    case "nai": return cls === "v5r-i" ? ["ない", "無い"] : [stem + a + "ない"];
    case "nakatta": return cls === "v5r-i" ? ["なかった", "無かった"] : [stem + a + "なかった"];
    case "potential": return [stem + e + "る"];
    case "volitional": return [stem + o + "う"];
    case "ba": return [stem + e + "ば"];
    case "passive": return [stem + a + "れる"];
    case "causative": return [stem + a + "せる"];
  }
}

// する and する-verbs (勉強 → 勉強する). `p` is what comes before する.
function suru(p: string, form: Form): string[] {
  switch (form) {
    case "dict": return [p + "する"];
    case "polite": return [p + "します"];
    case "polite_neg": return [p + "しません"];
    case "polite_past": return [p + "しました"];
    case "polite_past_neg": return [p + "しませんでした"];
    case "te": return [p + "して"];
    case "ta": return [p + "した"];
    case "nai": return [p + "しない"];
    case "nakatta": return [p + "しなかった"];
    case "potential": return [p + "できる", p + "出来る"];
    case "volitional": return [p + "しよう"];
    case "ba": return [p + "すれば"];
    case "passive": return [p + "される"];
    case "causative": return [p + "させる"];
  }
}

// 来る: the kanji stays 来 while its reading changes (こ/き/く); in kana the stem itself changes.
function kuru(text: string, form: Form): string[] {
  const kanji = text.endsWith("来る") || text.endsWith("來る");
  const p = kanji ? text.slice(0, -2) : stripEnd(text, ["くる"]);
  const k = kanji ? text.slice(-2, -1) : null;
  const ko = p + (k ?? "こ"), ki = p + (k ?? "き"), ku = p + (k ?? "く");
  switch (form) {
    case "dict": return [ku + "る"];
    case "polite": return [ki + "ます"];
    case "polite_neg": return [ki + "ません"];
    case "polite_past": return [ki + "ました"];
    case "polite_past_neg": return [ki + "ませんでした"];
    case "te": return [ki + "て"];
    case "ta": return [ki + "た"];
    case "nai": return [ko + "ない"];
    case "nakatta": return [ko + "なかった"];
    case "potential": return [ko + "られる", ko + "れる"];
    case "volitional": return [ko + "よう"];
    case "ba": return [ku + "れば"];
    case "passive": return [ko + "られる"];
    case "causative": return [ko + "させる"];
  }
}

// ずる verbs (信ずる, 案ずる): modern forms are those of the じる verb; the classical ぜ forms and
// the ずれば/じれば conditional are both standard.
function zuru(text: string, form: Form): string[] {
  const p = stripEnd(text, ["ずる"]);
  switch (form) {
    case "dict": return [text];
    case "potential": return [p + "じられる", p + "ぜられる"];
    case "volitional": return [p + "じよう", p + "ぜよう"];
    case "ba": return [p + "ずれば", p + "じれば"];
    case "passive": return [p + "じられる", p + "ぜられる"];
    case "causative": return [p + "じさせる", p + "ぜさせる"];
    default: return ichidan(p + "じ", form, text);
  }
}

function adjI(text: string, cls: ConjClass, form: Form): string[] {
  // いい (and compounds like かっこいい) conjugate from よい: よくない, よかった — never いくない.
  let dicts = [text];
  let stem: string;
  if (cls === "adj-ix" && text.endsWith("いい")) {
    stem = text.slice(0, -2) + "よ";
    dicts = [text, stem + "い"];
  } else {
    if (!text.endsWith("い")) throw new ConjugationError(`い-adjective must end in い: ${text}`);
    stem = text.slice(0, -1);
  }
  switch (form) {
    case "dict": return dicts;
    case "polite": return dicts.map((d) => d + "です");
    case "polite_neg": return [stem + "くないです", stem + "くありません"];
    case "polite_past": return [stem + "かったです"];
    case "polite_past_neg": return [stem + "くなかったです", stem + "くありませんでした"];
    case "te": return [stem + "くて"];
    case "ta": return [stem + "かった"];
    case "nai": return [stem + "くない"];
    case "nakatta": return [stem + "くなかった"];
    case "ba": return [stem + "ければ"];
    default: throw new ConjugationError(`${form} is not an adjective form`);
  }
}

function adjNa(w: string, form: Form): string[] {
  switch (form) {
    case "dict": return [w + "だ", w];
    case "polite": return [w + "です"];
    case "polite_neg": return [w + "じゃありません", w + "ではありません", w + "じゃないです", w + "ではないです"];
    case "polite_past": return [w + "でした"];
    case "polite_past_neg": return [w + "じゃありませんでした", w + "ではありませんでした", w + "じゃなかったです", w + "ではなかったです"];
    case "te": return [w + "で"];
    case "ta": return [w + "だった"];
    case "nai": return [w + "じゃない", w + "ではない"];
    case "nakatta": return [w + "じゃなかった", w + "ではなかった"];
    case "ba": return [w + "なら", w + "ならば", w + "であれば"];
    default: throw new ConjugationError(`${form} is not an adjective form`);
  }
}

// ---------- Explanations (shown after each answer) ----------

const ROW_NAME: Record<string, string> = { う: "u", く: "ku", ぐ: "gu", す: "su", つ: "tsu", ぬ: "nu", ぶ: "bu", む: "mu", る: "ru" };

export function explain(dict: string, cls: ConjClass, form: Form): string {
  const g = groupOf(cls);
  const out = conjugate(dict, cls, form);
  const res = out[0];
  const others = out.length > 1 ? ` Also accepted: ${out.slice(1).join("、")}${form === "potential" && (g === "ichidan" || cls === "vk") && cls !== "vz" ? " (ら抜き, common in speech)" : ""}.` : "";
  if (form === "dict") return `${res} is the dictionary form.${others}`;
  if (cls === "vs-i" || cls === "vs") {
    return `する is irregular: ${["しない", "します", "して", "した", "できる (potential)", "しよう", "すれば", "される", "させる"].join("、")}.${cls === "vs" ? ` ${dict}する conjugates its する.` : ""} → ${res}.${others}`;
  }
  if (cls === "vk") return `来る is irregular: こない、きます、きて、きた、こられる、こよう、くれば、こさせる. → ${res}.${others}`;
  if (cls === "vz") return `${dict} is a ずる verb: modern forms are those of ${dict.slice(0, -2)}じる (ichidan). → ${res}.${others}`;
  if (g === "ichidan") {
    const add: Partial<Record<Form, string>> = {
      polite: "ます", polite_neg: "ません", polite_past: "ました", polite_past_neg: "ませんでした", te: "て", ta: "た", nai: "ない",
      nakatta: "なかった", potential: "られる", volitional: "よう", ba: "れば", passive: "られる", causative: "させる",
    };
    return `${dict} is an ichidan (一段) verb: drop る and add ${add[form]}. → ${res}.${form === "potential" ? " Ichidan potential and passive look the same." : ""}${others}`;
  }
  if (g === "godan") {
    const end = GODAN_END[cls]!;
    const [a, i0, e, o, te0] = GODAN[end];
    const i = cls === "v5aru" ? "い" : i0;
    const te = cls === "v5k-s" ? "って" : cls === "v5u-s" ? "うて" : te0;
    const base = `${dict} is a godan (五段) verb ending in ${end} (-${ROW_NAME[end]})`;
    const special =
      cls === "v5k-s" && (form === "te" || form === "ta") ? " 行く is the one く verb with って/った, not いて/いた." :
      cls === "v5u-s" && (form === "te" || form === "ta") ? ` ${dict} keeps う: うて/うた (not って/った).` :
      cls === "v5r-i" && (form === "nai" || form === "nakatta") ? " The negative of ある is ない (never あらない)." :
      cls === "v5aru" && form.startsWith("polite") ? ` Honorific verbs like ${dict} use い before ます (not り).` : "";
    const rule: Record<Form, string> = {
      dict: "",
      polite: `-${ROW_NAME[end]} → ${i} + ます`, polite_neg: `-${ROW_NAME[end]} → ${i} + ません`, polite_past: `-${ROW_NAME[end]} → ${i} + ました`,
      polite_past_neg: `-${ROW_NAME[end]} → ${i} + ませんでした`,
      te: `${end} → ${te}`, ta: `${end} → ${te.replace(/て$/, "た").replace(/で$/, "だ")}`,
      nai: `${end} → ${a} + ない${end === "う" ? " (う → わ)" : ""}`, nakatta: `${end} → ${a} + なかった${end === "う" ? " (う → わ)" : ""}`,
      potential: `${end} → ${e} + る`, volitional: `${end} → ${o} + う`, ba: `${end} → ${e} + ば`,
      passive: `${end} → ${a} + れる${end === "う" ? " (う → わ)" : ""}`, causative: `${end} → ${a} + せる${end === "う" ? " (う → わ)" : ""}`,
    };
    return `${base}: ${rule[form]}. → ${res}.${special}${others}`;
  }
  if (g === "i-adj") {
    const ix = cls === "adj-ix" && dict.endsWith("いい") ? " いい conjugates from よい: よくない, よかった (never いくない)." : "";
    const rule: Partial<Record<Form, string>> = {
      polite: "add です", polite_neg: "い → くない + です, or くありません", polite_past: "い → かった + です",
      polite_past_neg: "い → くなかった + です, or くありませんでした", te: "い → くて", ta: "い → かった", nai: "い → くない",
      nakatta: "い → くなかった", ba: "い → ければ",
    };
    return `${dict} is an い-adjective: ${rule[form]}. → ${res}.${ix}${others}`;
  }
  const rule: Partial<Record<Form, string>> = {
    polite: "add です", polite_neg: "add じゃありません (ではありません is more formal)", polite_past: "add でした",
    polite_past_neg: "add じゃありませんでした", te: "add で", ta: "add だった", nai: "add じゃない (or ではない)",
    nakatta: "add じゃなかった", ba: "add なら(ば)",
  };
  return `${dict} is a な-adjective: ${rule[form]}. → ${res}.${others}`;
}
