// Kansai-ben converter drill: a standard form of a common word → the Osaka one, made by rule (never
// looked up), with every usual variant accepted. The words are a fixed short list, not the learner's
// own vocabulary, so the drill has nothing to do with the normal course.
import { toHiragana } from "wanakana";
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { conjugate, groupOf, type ConjClass } from "../basics/conjugate.ts";
import { rng } from "../basics/log.ts";
import { kataToHira, readingOf } from "../reader.ts";
import { CONVERT } from "./track.ts";

type Kind = "verb" | "adj" | "noun";
export interface KWord { id: string; text: string; reading: string; en: string; kind: Kind; cls?: ConjClass; favour?: boolean; only?: KForm[] }

export const KFORMS = [
  "neg", "negpast", "nen", "ten", "tennen", "temouta", "taru", "ntoite", "naakan", "taraakan", "kurehen", "teharu", "cant",
  "adjneg", "adjnen", "adjkatten", "adjnaru",
  "ya", "yatta", "yaro", "yanen", "yatten", "chau", "yakara",
] as const;
export type KForm = (typeof KFORMS)[number];
export const KFORM_INFO: Record<KForm, { kind: Kind; from: string; to: string; en: string; unit: string }> = {
  neg: { kind: "verb", from: "〜ない", to: "〜へん", en: "don't / won't", unit: "hen" },
  negpast: { kind: "verb", from: "〜なかった", to: "〜へんかった", en: "didn't", unit: "hen" },
  nen: { kind: "verb", from: "〜んだ", to: "〜ねん", en: "(telling someone) I do", unit: "nen" },
  ten: { kind: "verb", from: "〜たんだ", to: "〜てん", en: "(telling someone) I did", unit: "ten" },
  tennen: { kind: "verb", from: "〜ているんだ", to: "〜てんねん", en: "(telling someone) I'm doing", unit: "nen" },
  temouta: { kind: "verb", from: "〜てしまった", to: "〜てもうた", en: "ended up doing", unit: "temouta" },
  taru: { kind: "verb", from: "〜てあげる", to: "〜たる", en: "do it for someone", unit: "temouta" },
  ntoite: { kind: "verb", from: "〜ないで", to: "〜んといて", en: "please don't", unit: "requests" },
  naakan: { kind: "verb", from: "〜なければならない", to: "〜なあかん", en: "have to", unit: "akan" },
  taraakan: { kind: "verb", from: "〜てはいけない", to: "〜たらあかん", en: "mustn't", unit: "akan" },
  kurehen: { kind: "verb", from: "〜てくれない？", to: "〜てくれへん？", en: "could you …?", unit: "requests" },
  teharu: { kind: "verb", from: "〜ていらっしゃる", to: "〜てはる", en: "(respectfully) is doing", unit: "haru" },
  cant: { kind: "verb", from: "can't", to: "〜れへん / 〜られへん", en: "can't", unit: "cant" },
  adjneg: { kind: "adj", from: "〜くない", to: "〜ない", en: "isn't", unit: "adjectives" },
  adjnen: { kind: "adj", from: "〜いんだ", to: "〜いねん", en: "(telling someone) it is", unit: "nen" },
  adjkatten: { kind: "adj", from: "〜かったんだ", to: "〜かってん", en: "(telling someone) it was", unit: "ten" },
  adjnaru: { kind: "adj", from: "〜くなる", to: "〜なる", en: "get, become", unit: "adjectives" },
  ya: { kind: "noun", from: "〜だ", to: "〜や", en: "is", unit: "ya" },
  yatta: { kind: "noun", from: "〜だった", to: "〜やった", en: "was", unit: "ya" },
  yaro: { kind: "noun", from: "〜だろう", to: "〜やろ", en: "probably is", unit: "ya" },
  yanen: { kind: "noun", from: "〜なんだ", to: "〜やねん", en: "(telling someone) it is", unit: "nen" },
  yatten: { kind: "noun", from: "〜だったんだ", to: "〜やってん", en: "(telling someone) it was", unit: "ten" },
  chau: { kind: "noun", from: "〜じゃない", to: "〜ちゃう", en: "isn't", unit: "chau" },
  yakara: { kind: "noun", from: "〜だから", to: "〜やから", en: "because it is", unit: "ya" },
};

const v = (id: string, text: string, reading: string, cls: ConjClass, en: string, o: Partial<KWord> = {}): KWord => ({ id, text, reading, cls, en, kind: "verb", ...o });
const a = (id: string, text: string, reading: string, en: string): KWord => ({ id, text, reading, cls: "adj-i", en, kind: "adj" });
const n = (id: string, text: string, reading: string, en: string): KWord => ({ id, text, reading, en, kind: "noun" });
export const KWORDS: KWord[] = [
  v("iku", "行く", "いく", "v5k-s", "go"), v("taberu", "食べる", "たべる", "v1", "eat"), v("nomu", "飲む", "のむ", "v5m", "drink"),
  v("miru", "見る", "みる", "v1", "see, watch"), v("neru", "寝る", "ねる", "v1", "sleep"), v("suru", "する", "する", "vs-i", "do"),
  v("kuru", "来る", "くる", "vk", "come"), v("kaku", "書く", "かく", "v5k", "write", { favour: true }), v("yomu", "読む", "よむ", "v5m", "read", { favour: true }),
  v("kau", "買う", "かう", "v5u", "buy", { favour: true }), v("iu", "言う", "いう", "v5u", "say"), v("matsu", "待つ", "まつ", "v5t", "wait"),
  v("kaeru", "帰る", "かえる", "v5r", "go home"), v("okiru", "起きる", "おきる", "v1", "get up"), v("deru", "出る", "でる", "v1", "leave, go out"),
  v("hanasu", "話す", "はなす", "v5s", "talk"), v("asobu", "遊ぶ", "あそぶ", "v5b", "hang out"), v("oshieru", "教える", "おしえる", "v1", "teach, tell", { favour: true }),
  v("motsu", "持つ", "もつ", "v5t", "hold, carry", { favour: true }), v("kasu", "貸す", "かす", "v5s", "lend", { favour: true }), v("tsukau", "使う", "つかう", "v5u", "use"),
  v("wasureru", "忘れる", "わすれる", "v1", "forget"), v("hataraku", "働く", "はたらく", "v5k", "work"), v("tetsudau", "手伝う", "てつだう", "v5u", "help", { favour: true }),
  v("yasumu", "休む", "やすむ", "v5m", "rest, take a day off"), v("wakaru", "わかる", "わかる", "v5r", "understand", { only: ["neg", "negpast", "nen", "ten"] }),
  a("takai", "高い", "たかい", "expensive"), a("samui", "寒い", "さむい", "cold"), a("atsui", "暑い", "あつい", "hot"), a("oishii", "おいしい", "おいしい", "tasty"),
  a("tanoshii", "楽しい", "たのしい", "fun"), a("yasui", "安い", "やすい", "cheap"), a("muzukashii", "難しい", "むずかしい", "difficult"),
  a("isogashii", "忙しい", "いそがしい", "busy"), a("omoi", "重い", "おもい", "heavy"), a("nemui", "眠い", "ねむい", "sleepy"),
  n("gakusei", "学生", "がくせい", "a student"), n("yasumi", "休み", "やすみ", "a day off"), n("ame", "雨", "あめ", "rain"), n("suki", "好き", "すき", "like (it)"),
  n("hima", "暇", "ひま", "free, not busy"), n("tomodachi", "友達", "ともだち", "a friend"), n("genki", "元気", "げんき", "well, lively"), n("daijoubu", "大丈夫", "だいじょうぶ", "OK"),
];

export function formsOf(w: KWord): KForm[] {
  if (w.only) return w.only;
  return KFORMS.filter((f) => KFORM_INFO[f].kind === w.kind && (w.favour || (f !== "taru" && f !== "kurehen")));
}

// て → たる / てん…, で → だる / でん….
const voiced = (te: string, rest: (d: "た" | "だ", t: "て" | "で") => string[]) => {
  const t = te.at(-1) as "て" | "で";
  return rest(t === "で" ? "だ" : "た", t).map((x) => te.slice(0, -1) + x);
};
const VOWEL: Record<string, string> = { ね: "え", で: "え", み: "い" };

// The older past of う verbs: 買うて, 言うて. In kana the vowel before it changes: こうて.
const U_ONBIN: Record<string, string> = { かう: "こうて", いう: "いうて", つかう: "つこうて", てつだう: "てつどうて" };
function teForms(text: string, w: KWord): string[] {
  const te = conjugate(text, w.cls!, "te")[0];
  if (w.cls !== "v5u") return [te];
  const old = text === w.reading ? U_ONBIN[w.reading] : `${text}て`;
  return w.id === "iu" ? [old, te] : [te, old]; // 言うて is the usual one, 買うて an alternative
}

// All accepted Kansai spellings, the usual one first. `text` is the written form or the kana.
function kansaiOf(text: string, w: KWord, f: KForm): string[] {
  if (w.kind === "noun") {
    const end: Partial<Record<KForm, string[]>> = {
      ya: ["や"], yatta: ["やった"], yaro: ["やろ", "やろう"], yanen: ["やねん"], yatten: ["やってん"], chau: ["ちゃう", "やない", "とちゃう"], yakara: ["やから", "やさかい"],
    };
    return end[f]!.map((e) => text + e);
  }
  if (w.kind === "adj") {
    // The older way stretches the vowel instead: 高うない (たこうない), おいしゅうない. Keeping く is
    // normal speech too, but that is the standard form, so it doesn't count as converting.
    const stem = text.slice(0, -1);
    const long = stem.endsWith("し") ? `${stem}ゅう` : stem.endsWith("か") ? `${stem.slice(0, -1)}こう` : `${stem}う`;
    if (f === "adjneg") return [`${stem}ない`, `${long}ない`];
    if (f === "adjnen") return [`${text}ねん`];
    if (f === "adjkatten") return [`${stem}かってん`];
    return [`${stem}なる`, `${long}なる`];
  }
  const kana = text === w.reading;
  const group = groupOf(w.cls!);
  const te = teForms(text, w);
  if (f === "ten") return te.flatMap((t) => voiced(t, (_, x) => [`${x}ん`]));
  if (f === "tennen") return te.flatMap((t) => [`${t}んねん`, `${t}るねん`]);
  if (f === "temouta") return te.flatMap((t) => [`${t}もうた`, `${t}しもうた`, `${t}しもた`, `${t}もた`]);
  if (f === "taru") return te.flatMap((t) => voiced(t, (d) => [`${d}る`, `${d}るわ`]));
  if (f === "kurehen") return te.map((t) => `${t}くれへん`);
  if (f === "teharu") return te.map((t) => `${t}はる`);
  if (f === "taraakan") return te.flatMap((t) => voiced(t, (d) => [`${d}らあかん`]));
  if (f === "nen") return text.endsWith("る") ? [`${text.slice(0, -1)}んねん`, `${text}ねん`] : [`${text}ねん`];

  // The rest are built on the negative. Stems: neg = before へん, short = before ん.
  let neg: string[], short: string[];
  if (w.id === "suru") { neg = ["せえへん", "しいひん", "しやへん", "せん"]; short = ["せ"]; }
  else if (w.id === "kuru") {
    neg = kana ? ["けえへん", "きいひん", "こうへん", "きえへん", "こん", "こやん"] : ["来えへん", "来いひん", "来うへん", "来へん", "来ん"];
    short = kana ? ["こ"] : ["来"];
  } else if (group === "ichidan") {
    const stem = text.slice(0, -1), last = w.reading.at(-2)!;
    const one = w.reading.length === 2;
    if (one) neg = last === "み" ? [`${stem}いひん`, `${stem}えへん`, `${stem}いへん`] : [`${stem}${VOWEL[last]}へん`];
    else neg = "いきしちにひみりぎじびぴ".includes(last) ? [`${stem}へん`, `${stem}ひん`] : [`${stem}へん`];
    neg.push(`${stem}ん`, `${stem}やん`);
    short = [stem];
  } else {
    const nai = conjugate(text, w.cls!, "nai")[0].slice(0, -2);
    neg = [`${nai}へん`, `${conjugate(text, w.cls!, "ba")[0].slice(0, -1)}へん`, `${nai}ん`];
    short = [nai];
  }
  if (f === "neg") return neg;
  if (f === "negpast") return neg.map((x) => `${x}かった`);
  if (f === "ntoite") return [...short.map((s) => `${s}んといて`), ...neg.filter((x) => /[へひ]ん$/.test(x)).map((x) => `${x}といて`)];
  if (f === "naakan") return [...short.flatMap((s) => [`${s}なあかん`, `${s}んとあかん`, `${s}なあかんねん`]), ...(w.id === "suru" ? ["しなあかん"] : [])];
  // cant
  if (w.id === "suru") return ["できひん", "でけへん", "できへん", "できん"];
  if (w.id === "kuru") return kana ? ["こられへん", "これへん", "こられん"] : ["来られへん", "来れへん", "来られん"];
  if (group === "ichidan") return short.flatMap((s) => [`${s}られへん`, `${s}れへん`, `${s}られん`]);
  return [...short.map((s) => `${s}れへん`), `${conjugate(text, w.cls!, "potential")[0].slice(0, -1)}へん`];
}

function standardOf(text: string, w: KWord, f: KForm): string {
  if (w.kind === "noun") {
    return text + { ya: "だ", yatta: "だった", yaro: "だろう", yanen: "なんだ", yatten: "だったんだ", chau: "じゃない", yakara: "だから" }[f as "ya"];
  }
  if (w.kind === "adj") {
    const s = text.slice(0, -1);
    return { adjneg: `${s}くない`, adjnen: `${text}んだ`, adjkatten: `${s}かったんだ`, adjnaru: `${s}くなる` }[f as "adjneg"];
  }
  const te = () => conjugate(text, w.cls!, "te")[0], nai = () => conjugate(text, w.cls!, "nai")[0];
  switch (f) {
    case "neg": return nai();
    case "negpast": return conjugate(text, w.cls!, "nakatta")[0];
    case "nen": return `${text}んだ`;
    case "ten": return `${conjugate(text, w.cls!, "ta")[0]}んだ`;
    case "tennen": return `${te()}いるんだ`;
    case "temouta": return `${te()}しまった`;
    case "taru": return `${te()}あげる`;
    case "ntoite": return `${nai()}で`;
    case "naakan": return `${nai().slice(0, -1)}ければならない`;
    case "taraakan": return `${te()}はいけない`;
    case "kurehen": return `${te()}くれない？`;
    case "teharu": return `${te()}いらっしゃる`;
    default: return w.id === "suru" ? "できない" : `${conjugate(text, w.cls!, "potential")[0].slice(0, -1)}ない`;
  }
}

const SMALL: Record<string, string> = { ぁ: "あ", ぃ: "い", ぅ: "う", ぇ: "え", ぉ: "お" };
const ROW = ["あかさたなはまやらわがざだばぱゃ", "いきしちにひみりぎじぢびぴ", "うくすつぬふむゆるぐずづぶぷゅ", "えけせてねへめれげぜでべぺ", "おこそとのほもよろをごぞどぼぽょ"];
// Spelling differences that don't matter: punctuation, small stretched vowels (気ぃ), ー, ゆう = いう.
export function normalize(s: string) {
  let out = "";
  for (const ch of kataToHira(toHiragana(s.normalize("NFKC").replace(/[\s\p{P}\p{S}]/gu, (x) => (x === "ー" ? x : "")), { passRomaji: false }))) {
    if (ch === "ー") { const i = ROW.findIndex((r) => r.includes(out.at(-1) ?? "")); out += i >= 0 ? "あいうえお"[i] : ""; }
    else out += SMALL[ch] ?? ch;
  }
  // A long o is written おう, おお or おー: one spelling for all (こー = こう).
  return out.replace(/ゆう(?=[てたとわねへ])/g, "いう").replace(/([おこそとのほもよろをごぞどぼぽょ])う/g, "$1お");
}

function find(wordId: string, form: string) {
  const w = KWORDS.find((x) => x.id === wordId);
  if (!w || !formsOf(w).includes(form as KForm)) throw new HttpError(404, "No such question");
  return { w, f: form as KForm };
}

export function converted(wordId: string, form: string) {
  const { w, f } = find(wordId, form);
  const written = kansaiOf(w.text, w, f), kana = kansaiOf(w.reading, w, f);
  return {
    standard: standardOf(w.text, w, f), standardReading: standardOf(w.reading, w, f),
    kansai: written[0], reading: kana[0], others: [...new Set(written.slice(1))].slice(0, 3),
    accepted: new Set([...written, ...kana].map(normalize)),
  };
}

export interface ConvertQuestion { word: string; form: KForm; text: string; en: string; standard: string; standardReading: string; label: string; from: string; to: string }
// A form at random (weaker ones more often), then a word that has it; `last` isn't asked twice running.
export function question(db: DB, o: { forms?: KForm[]; seed?: number; last?: string } = {}): ConvertQuestion {
  const rand = rng(o.seed);
  const forms = o.forms?.length ? o.forms : [...KFORMS];
  const stat = new Map((db.prepare(`SELECT key, count(*) n, sum(correct) ok FROM practice_log WHERE drill = ? GROUP BY key`).all(CONVERT) as { key: string; n: number; ok: number }[]).map((r) => [r.key, r]));
  const weight = (f: KForm) => { const s = stat.get(f); return s && s.n >= 3 ? 0.4 + 2 * (1 - s.ok / s.n) : 1; };
  let x = rand() * forms.reduce((t, f) => t + weight(f), 0);
  const form = forms.find((f) => (x -= weight(f)) <= 0) ?? forms.at(-1)!;
  const words = KWORDS.filter((w) => formsOf(w).includes(form) && w.id !== o.last);
  const w = words[Math.floor(rand() * words.length)];
  const c = converted(w.id, form), info = KFORM_INFO[form];
  return { word: w.id, form, text: w.text, en: w.en, standard: c.standard, standardReading: c.standardReading, label: info.en, from: info.from, to: info.to };
}

// answers: what was typed, or the recogniser's guesses. log is false for retries.
export async function check(db: DB, b: { word: string; form: string; answers: string[]; ms?: number; log?: boolean }, now = Date.now()) {
  const c = converted(b.word, b.form);
  let correct = false;
  for (const x of b.answers) {
    if (c.accepted.has(normalize(x)) || c.accepted.has(normalize(await readingOf(x)))) { correct = true; break; }
  }
  if (b.log !== false) {
    db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES (?,?,?,?,?,?,?)`)
      .run(CONVERT, b.form, correct ? 1 : 0, (b.answers[0] ?? "").slice(0, 100), c.kansai, b.ms == null ? null : Math.min(Math.round(b.ms), 600_000), now);
  }
  return { correct, kansai: c.kansai, reading: c.reading, others: c.others, unit: KFORM_INFO[b.form as KForm].unit };
}
