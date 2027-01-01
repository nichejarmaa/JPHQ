// Does a typed English meaning match one that a card or a drill lists? Forgiving about everything that isn't
// the meaning: case, accents, punctuation, spaces, "to" / "a" / "an" / "the" in front, notes in brackets,
// British or American spelling, and one typo in a longer word. Used by the meaning cards in Review and by the
// loanword drill, so it has to work offline on the phone.
import real from "../content/usage/real-words.json" with { type: "json" };

export const MIN_TYPO_LENGTH = 5;
let realWords: Set<string> | undefined;
const isRealWord = (w: string) => (realWords ??= new Set(real.words.split(" "))).has(w);

// Lowercase words of letters and digits: "One's café" → ones, cafe.
export const plainWords = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function wordsOf(s: string) {
  const w = plainWords(s);
  return w.length > 1 && /^(to|a|an|the)$/.test(w[0]) ? w.slice(1) : w;
}

// "brake (of a car)" → "brake". Brackets in brackets go from the inside out.
function withoutNotes(s: string) {
  for (let before = ""; before !== s;) { before = s; s = s.replace(/\([^()]*\)|\[[^[\]]*\]|（[^（）]*）/g, " "); }
  return s;
}

// British → American, only to compare two words with each other (so "rise" → "rize" does no harm).
const SPELLING: Record<string, string> = {
  grey: "gray", greyish: "grayish", tyre: "tire", tyres: "tires", mum: "mom", programme: "program", programmes: "programs", catalogue: "catalog", dialogue: "dialog",
  cheque: "check", cheques: "checks", aeroplane: "airplane", aluminium: "aluminum", jewellery: "jewelry", pyjamas: "pajamas", plough: "plow", moustache: "mustache",
  practise: "practice", sceptical: "skeptical", skilful: "skillful", fulfil: "fulfill", cosy: "cozy", mould: "mold", yoghurt: "yogurt", doughnut: "donut", judgement: "judgment",
};
const american = (w: string) => SPELLING[w] ?? w
  .replace(/^((?:dis|un)?(?:col|fav|neighb|hon|lab|harb|rum|flav|hum|behavi|od|arm|vap|splend|vig|rig|ferv|parl|savi|cand|ard|clam|endeav))our/, "$1or")
  .replace(/^((?:kilo|centi|milli)?(?:cent|theat|met|lit|fib|somb|spect))re(s?)$/, "$1er$2")
  .replace(/^(def|off|lic|pret)ence/, "$1ense")
  .replace(/([iy])s(e|ed|es|er|ing|ation|ations)$/, "$1z$2")
  .replace(/^(travel|cancel|label|model|signal|jewel|marvel|counsel|quarrel|level|fuel)l(ed|ing|er|ers)$/, "$1$2");

/** One letter added, left out or changed, or two neighbours swapped. */
export function oneEdit(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

// A typo is only forgiven in a longer word, and only if what was typed isn't another real word: "hosue" is
// house, "horse" isn't.
const sameOrTypo = (typed: string, listed: string) => american(typed) === american(listed)
  || (typed.length >= MIN_TYPO_LENGTH && listed.length >= MIN_TYPO_LENGTH && !isRealWord(typed) && oneEdit(typed, listed));

const spelledSame = (typed: string[], listed: string[]) => typed.map(american).join("") === listed.map(american).join("");
function typoOf(typed: string[], listed: string[]) {
  const l = typed.length === 1 ? [listed.join("")] : listed; // "icecrem" for "ice cream"
  return typed.length === l.length && typed.every((w, i) => sameOrTypo(w, l[i]));
}

/** The listed meaning that the typed answer matches, or null. Several at once ("day, sun") must all be listed. */
export function matchMeaning(typed: string, meanings: string[]): string | null {
  const t = wordsOf(withoutNotes(typed));
  if (t.length) {
    // A note in brackets may be typed or left out.
    const listed = meanings.flatMap((m) => [withoutNotes(m), m].map((x) => ({ m, words: wordsOf(x) }))).filter((x) => x.words.length);
    const hit = listed.find((x) => spelledSame(t, x.words)) ?? listed.find((x) => typoOf(t, x.words));
    if (hit) return hit.m;
  }
  const parts = typed.split(/[,;/、]/).filter((p) => p.trim());
  if (parts.length < 2) return null;
  const hits = parts.map((p) => matchMeaning(p, meanings));
  return hits.every((h) => h !== null) ? [...new Set(hits)].join(", ") : null;
}

export const matches = (typed: string, meanings: string[]) => matchMeaning(typed, meanings) !== null;
