// Plain English for JMdict's tags (v5r, vi, adj-na, uk…), and the verb/adjective facts a word page
// shows: its group, the forms that matter, and whether it's a godan verb that looks ichidan.
// Verb and adjective groups come from the conjugator (server/basics/conjugate.ts), so the label,
// the forms and the Conjugation drill always agree. Anything without a label here falls back to
// JMdict's own name for the tag.
import { classOf, conjugate, formsFor, GODAN_END, groupOf, FORM_INFO, type ConjClass, type Form, type Group } from "../../server/basics/conjugate.ts";
import { JMDICT_TAGS } from "../../shared/jmdictTags.ts";

const CLASS_LABEL: Partial<Record<ConjClass, string>> = {
  v1: "Ichidan verb (る-verb)",
  "v1-s": "Ichidan verb (る-verb), くれる type",
  vz: "Ichidan verb (る-verb), ずる form of a じる verb",
  "v5k-s": "Godan verb (う-verb), ending く; 行く: 行って",
  "v5r-i": "Godan verb (う-verb), ending る; ある: ない",
  v5aru: "Godan verb (う-verb), honorific: なさる → なさい, なさいます",
  "v5u-s": "Godan verb (う-verb), ending う; 問う: 問うて",
  vs: "する verb",
  "vs-i": "する verb (irregular)",
  vk: "Irregular verb (来る)",
  "adj-i": "い-adjective",
  "adj-ix": "い-adjective, いい/よい type (よくない)",
  "adj-na": "な-adjective",
};

const LABEL: Record<string, string> = {
  // Part of speech
  vi: "intransitive", vt: "transitive",
  n: "noun", "n-pr": "proper noun", "n-adv": "adverbial noun", "n-t": "noun (time)",
  "n-suf": "noun, used as a suffix", "n-pref": "noun, used as a prefix",
  "adj-no": "noun that can take の", "adj-t": "たる-adjective", "adj-f": "used before a noun",
  "adj-pn": "pre-noun adjective (連体詞)", "adj-ku": "く-adjective (archaic)", "adj-shiku": "しく-adjective (archaic)", "adj-nari": "なり-adjective (archaic)",
  adv: "adverb", "adv-to": "adverb (takes と)",
  prt: "particle", exp: "expression", ctr: "counter", suf: "suffix", pref: "prefix", conj: "conjunction",
  int: "interjection", pn: "pronoun", num: "number", cop: "copula (だ / です)",
  "aux-v": "auxiliary verb", "aux-adj": "auxiliary adjective", aux: "auxiliary", unc: "unclassified",
  "vs-s": "する verb (special: 愛する type)", "vs-c": "す verb (old form of する)",
  // Usage
  uk: "usually written in kana", col: "colloquial", sl: "slang", fam: "familiar", form: "formal",
  hon: "honorific (尊敬語)", hum: "humble (謙譲語)", pol: "polite (丁寧語)",
  "on-mim": "sound or mimetic word", abbr: "abbreviation", id: "idiom", yoji: "four-kanji idiom (四字熟語)",
  arch: "archaic", obs: "obsolete", dated: "dated", rare: "rare", derog: "derogatory", vulg: "vulgar",
  sens: "sensitive", joc: "joking", poet: "poetic", chn: "children's language", male: "male speech", fem: "female speech",
  euph: "euphemism", net: "internet slang", proverb: "proverb", "m-sl": "manga slang", "X": "rude or X-rated",
  // Dialect
  ksb: "Kansai dialect", ktb: "Kantō dialect", kyb: "Kyoto dialect", osb: "Osaka dialect", hob: "Hokkaidō dialect",
  thb: "Tōhoku dialect", kyu: "Kyūshū dialect", rkb: "Ryūkyū dialect", nab: "Nagano dialect", tsb: "Tosa dialect", tsug: "Tsugaru dialect", bra: "Brazilian Japanese",
};

/** Plain English for one JMdict tag; the tag itself when nothing is known about it. */
export function tagLabel(code: string): string {
  const cls = classOf([code]);
  if (cls) {
    const known = CLASS_LABEL[cls];
    if (known) return known;
    if (groupOf(cls) === "godan") return `Godan verb (う-verb), ending ${GODAN_END[cls]}`;
  }
  return LABEL[code] ?? JMDICT_TAGS[code] ?? code;
}

// ---- Verbs and adjectives on a word page ----

export interface ConjForm { form: Form; en: string; ja: string; text: string; reading: string | null; also: string[] }
export interface WordType {
  cls: ConjClass; group: Group; label: string;
  /** A godan verb ending -iru/-eru, which looks ichidan: its ない and て forms, to show it isn't. */
  lookalike: { nai: string; te: string } | null;
  forms: ConjForm[];
}

const VERB_FORMS: Form[] = ["dict", "nai", "polite", "te", "ta", "potential", "volitional", "ba"];
const ADJ_FORMS: Form[] = ["dict", "nai", "ta", "nakatta", "polite", "te", "ba"];
const ADJ_EN: Partial<Record<Form, string>> = { nai: "negative", ta: "past", nakatta: "past negative", polite: "polite" };
// Mora before the final る in the i or e row: the ending ichidan verbs have.
const IE_ROW = /[いきぎしじちぢにひびぴみりえけげせぜてでねへべぺめれ]る$/;

/** The word's verb or adjective type from its first sense (as the conjugator decides), or null. */
export function wordType(headword: string, kana: string, pos: string[]): WordType | null {
  const cls = classOf(pos);
  if (!cls) return null;
  const group = groupOf(cls);
  const one = (text: string, form: Form) => { try { return conjugate(text, cls, form); } catch { return null; } };
  const allowed = formsFor(cls);
  const forms: ConjForm[] = [];
  for (const form of group === "i-adj" || group === "na-adj" ? ADJ_FORMS : VERB_FORMS) {
    if (!allowed.includes(form)) continue;
    // する nouns: the written form is the noun (勉強), the reading its kana (べんきょう).
    const written = one(headword, form), read = one(kana, form);
    if (!written && !read) continue;
    const text = (written ?? read)![0];
    const info = FORM_INFO[form];
    forms.push({
      form, ja: group === "i-adj" || group === "na-adj" ? info.jaAdj ?? info.ja : info.ja,
      en: (group === "i-adj" || group === "na-adj" ? ADJ_EN[form] : undefined) ?? info.en,
      text, reading: read && read[0] !== text ? read[0] : null, also: (written ?? read)!.slice(1),
    });
  }
  const nai = cls === "v5r" && IE_ROW.test(kana) ? one(headword, "nai")?.[0] : undefined;
  const te = nai ? one(headword, "te")?.[0] : undefined;
  return { cls, group, label: tagLabel(cls), lookalike: nai && te ? { nai, te } : null, forms };
}
