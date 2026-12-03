// Keigo drill: turn an everyday verb into its honorific (尊敬語: what someone above you does) or
// humble (謙譲語: what you do toward them) form. A curated table rather than rules, because the
// common verbs mostly use special words (行く → いらっしゃる / 参る), and the regular patterns
// (お〜になる, お〜する, ご〜する) don't fit every verb. Answers are checked in kana or kanji, plain
// or ます form; the ます forms come from the conjugation rules (conjugate.ts).
import { toHiragana } from "wanakana";
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { kataToHira } from "../reader.ts";
import { conjugate, type ConjClass } from "./conjugate.ts";
import { logPractice, rng, shuffle } from "./log.ts";

export type KeigoKind = "sonkei" | "kenjou";
export const KEIGO_KINDS: KeigoKind[] = ["sonkei", "kenjou"];
export const KIND_LABEL: Record<KeigoKind, { ja: string; en: string }> = {
  sonkei: { ja: "尊敬語", en: "honorific: what someone above you does" },
  kenjou: { ja: "謙譲語", en: "humble: what you do, toward someone above you" },
};

interface Ans { text: string; reading: string; cls?: ConjClass; extra?: string[] } // extra: forms accepted as typed (copula answers)
interface Entry {
  verb: string; reading: string; en: string; cls: ConjClass;
  sonkei?: Ans[]; kenjou?: Ans[];
  // Context for the sentence question: what comes before the verb.
  sctx?: string; kctx?: string;
  note?: string;
}

const a = (text: string, reading: string, cls: ConjClass): Ans => ({ text, reading, cls });
const irassharu = [a("いらっしゃる", "いらっしゃる", "v5aru"), a("おいでになる", "おいでになる", "v5r")];
const mairu = a("参る", "まいる", "v5r");
const ukagau = a("伺う", "うかがう", "v5u");
const itadaku = a("いただく", "いただく", "v5k");
const meshiagaru = a("召し上がる", "めしあがる", "v5r");

export const KEIGO: Entry[] = [
  // ---- Special verbs ----
  { verb: "行く", reading: "いく", en: "to go", cls: "v5k-s", sonkei: irassharu, kenjou: [mairu, ukagau],
    sctx: "来週大阪に", kctx: "明日そちらに", note: "伺う is for going to the listener's place (visiting)." },
  { verb: "来る", reading: "くる", en: "to come", cls: "vk", sonkei: [...irassharu, a("お見えになる", "おみえになる", "v5r"), a("お越しになる", "おこしになる", "v5r")], kenjou: [mairu],
    sctx: "明日こちらに", kctx: "来月日本に" },
  { verb: "いる", reading: "いる", en: "to be (people)", cls: "v1", sonkei: irassharu, kenjou: [a("おる", "おる", "v5r")],
    sctx: "今会議室に", kctx: "明日は一日家に" },
  { verb: "言う", reading: "いう", en: "to say", cls: "v5u", sonkei: [a("おっしゃる", "おっしゃる", "v5aru")], kenjou: [a("申す", "もうす", "v5s"), a("申し上げる", "もうしあげる", "v1")],
    sctx: "そう", kctx: "田中と", note: "申し上げる is the more deferential one, for saying something to a superior." },
  { verb: "する", reading: "する", en: "to do", cls: "vs-i", sonkei: [a("なさる", "なさる", "v5aru")], kenjou: [a("いたす", "いたす", "v5s")],
    sctx: "毎朝ジョギングを", kctx: "会議の準備を" },
  { verb: "食べる", reading: "たべる", en: "to eat", cls: "v1", sonkei: [meshiagaru], kenjou: [itadaku], sctx: "昼ご飯を", kctx: "ケーキを" },
  { verb: "飲む", reading: "のむ", en: "to drink", cls: "v5m", sonkei: [meshiagaru], kenjou: [itadaku], sctx: "コーヒーを", kctx: "お茶を" },
  { verb: "見る", reading: "みる", en: "to see, to look at", cls: "v1", sonkei: [a("ご覧になる", "ごらんになる", "v5r")], kenjou: [a("拝見する", "はいけんする", "vs-i")],
    sctx: "この資料を", kctx: "お手紙を" },
  { verb: "知る", reading: "しる", en: "to know", cls: "v5r",
    sonkei: [{ text: "ご存じだ", reading: "ごぞんじだ", extra: ["ご存じ", "ごぞんじ", "ご存じです", "ごぞんじです", "ご存知だ", "ご存知です", "ご存知"] }],
    kenjou: [a("存じる", "ぞんじる", "v1"), a("存じ上げる", "ぞんじあげる", "v1")],
    sctx: "その話を", kctx: "その件について",
    note: "知っている → ご存じだ / 存じている (存じております). 存じ上げる is for knowing a person." },
  { verb: "寝る", reading: "ねる", en: "to sleep, go to bed", cls: "v1", sonkei: [a("お休みになる", "おやすみになる", "v5r")], sctx: "もう" },
  { verb: "着る", reading: "きる", en: "to wear", cls: "v1", sonkei: [a("お召しになる", "おめしになる", "v5r")], sctx: "着物を" },
  { verb: "くれる", reading: "くれる", en: "to give (to me)", cls: "v1-s", sonkei: [a("くださる", "くださる", "v5aru")], sctx: "私にお土産を" },
  { verb: "あげる", reading: "あげる", en: "to give", cls: "v1", kenjou: [a("差し上げる", "さしあげる", "v1")], kctx: "先生に花を" },
  { verb: "もらう", reading: "もらう", en: "to receive", cls: "v5u", kenjou: [itadaku], kctx: "先生に本を" },
  { verb: "会う", reading: "あう", en: "to meet", cls: "v5u", sonkei: [a("お会いになる", "おあいになる", "v5r")], kenjou: [a("お目にかかる", "おめにかかる", "v5r"), a("お会いする", "おあいする", "vs-i")],
    sctx: "明日取引先の方に", kctx: "明日社長に" },
  { verb: "聞く", reading: "きく", en: "to ask; to hear", cls: "v5k", sonkei: [a("お聞きになる", "おききになる", "v5r")],
    kenjou: [ukagau, a("お聞きする", "おききする", "vs-i"), a("承る", "うけたまわる", "v5r"), a("拝聴する", "はいちょうする", "vs-i")],
    sctx: "その話を", kctx: "先生のお話を", note: "伺う for asking or hearing; 承る for hearing a request or order; 拝聴する for listening to a talk." },
  { verb: "訪ねる", reading: "たずねる", en: "to visit", cls: "v1", kenjou: [ukagau, a("お訪ねする", "おたずねする", "vs-i")], kctx: "明日お宅に" },
  { verb: "見せる", reading: "みせる", en: "to show", cls: "v1", kenjou: [a("お目にかける", "おめにかける", "v1"), a("ご覧に入れる", "ごらんにいれる", "v1"), a("お見せする", "おみせする", "vs-i")],
    kctx: "旅行の写真を" },
  { verb: "借りる", reading: "かりる", en: "to borrow", cls: "v1", sonkei: [a("お借りになる", "おかりになる", "v5r")], kenjou: [a("拝借する", "はいしゃくする", "vs-i"), a("お借りする", "おかりする", "vs-i")],
    sctx: "この本を", kctx: "ペンを" },
  { verb: "思う", reading: "おもう", en: "to think", cls: "v5u", kenjou: [a("存じる", "ぞんじる", "v1")], kctx: "ありがたく", note: "存じます: 「ありがたく存じます」, 「うれしく存じます」." },
  { verb: "座る", reading: "すわる", en: "to sit", cls: "v5r", sonkei: [a("お掛けになる", "おかけになる", "v5r"), a("お座りになる", "おすわりになる", "v5r")], sctx: "こちらに" },
  { verb: "分かる", reading: "わかる", en: "to understand", cls: "v5r", sonkei: [a("お分かりになる", "おわかりになる", "v5r")], kenjou: [a("承知する", "しょうちする", "vs-i"), a("かしこまる", "かしこまる", "v5r")],
    sctx: "この意味が", note: "承知しました / かしこまりました: \"certainly, understood\" to a customer or superior." },

  // ---- Regular patterns: お＋stem＋になる (honorific), お＋stem＋する (humble), ご＋漢語 ----
  { verb: "書く", reading: "かく", en: "to write", cls: "v5k", sonkei: [a("お書きになる", "おかきになる", "v5r")], kenjou: [a("お書きする", "おかきする", "vs-i")], sctx: "手紙を", kctx: "お礼状を" },
  { verb: "読む", reading: "よむ", en: "to read", cls: "v5m", sonkei: [a("お読みになる", "およみになる", "v5r")], kenjou: [a("お読みする", "およみする", "vs-i")], sctx: "新聞を", kctx: "お名前を" },
  { verb: "待つ", reading: "まつ", en: "to wait", cls: "v5t", sonkei: [a("お待ちになる", "おまちになる", "v5r")], kenjou: [a("お待ちする", "おまちする", "vs-i")], sctx: "ロビーで", kctx: "ロビーで" },
  { verb: "持つ", reading: "もつ", en: "to hold, carry", cls: "v5t", sonkei: [a("お持ちになる", "おもちになる", "v5r")], kenjou: [a("お持ちする", "おもちする", "vs-i")], sctx: "傘を", kctx: "お荷物を" },
  { verb: "帰る", reading: "かえる", en: "to go home", cls: "v5r", sonkei: [a("お帰りになる", "おかえりになる", "v5r")], sctx: "もう" },
  { verb: "使う", reading: "つかう", en: "to use", cls: "v5u", sonkei: [a("お使いになる", "おつかいになる", "v5r")], sctx: "このパソコンを" },
  { verb: "送る", reading: "おくる", en: "to send", cls: "v5r", sonkei: [a("お送りになる", "おおくりになる", "v5r")], kenjou: [a("お送りする", "おおくりする", "vs-i")], sctx: "メールを", kctx: "資料を" },
  { verb: "知らせる", reading: "しらせる", en: "to inform", cls: "v1", sonkei: [a("お知らせになる", "おしらせになる", "v5r")], kenjou: [a("お知らせする", "おしらせする", "vs-i")], sctx: "結果を", kctx: "結果を" },
  { verb: "決める", reading: "きめる", en: "to decide", cls: "v1", sonkei: [a("お決めになる", "おきめになる", "v5r")], sctx: "日程を" },
  { verb: "手伝う", reading: "てつだう", en: "to help", cls: "v5u", kenjou: [a("お手伝いする", "おてつだいする", "vs-i")], kctx: "準備を" },
  { verb: "説明する", reading: "せつめいする", en: "to explain", cls: "vs-i", sonkei: [a("ご説明になる", "ごせつめいになる", "v5r")], kenjou: [a("ご説明する", "ごせつめいする", "vs-i")], sctx: "計画を", kctx: "計画を" },
  { verb: "案内する", reading: "あんないする", en: "to guide, show around", cls: "vs-i", kenjou: [a("ご案内する", "ごあんないする", "vs-i")], kctx: "会場まで" },
  { verb: "連絡する", reading: "れんらくする", en: "to contact", cls: "vs-i", kenjou: [a("ご連絡する", "ごれんらくする", "vs-i")], kctx: "後ほど" },
  { verb: "電話する", reading: "でんわする", en: "to phone", cls: "vs-i", kenjou: [a("お電話する", "おでんわする", "vs-i")], kctx: "明日" },
];

// Honorific 〜れる/〜られる (書かれる, 説明される) is lighter but correct for regular verbs: accepted too.
const PASSIVE_HONORIFIC = new Set(["書く", "読む", "待つ", "持つ", "帰る", "使う", "送る", "決める", "説明する", "行く", "来る", "会う", "借りる", "知らせる"]);

const norm = (s: string) => kataToHira(toHiragana(s.normalize("NFKC").replace(/[\s　。．.、]/g, ""), { passRomaji: false }));

// Every accepted answer for a verb and kind: each keigo verb in kana and kanji, plain and ます.
export function keigoAnswers(e: Entry, kind: KeigoKind): { main: string; mainReading: string; all: string[] } {
  const list = (kind === "sonkei" ? e.sonkei : e.kenjou) ?? [];
  const all: string[] = [];
  for (const x of list) {
    all.push(x.text, x.reading, ...(x.extra ?? []));
    if (x.cls) for (const t of [x.text, x.reading]) { try { all.push(...conjugate(t, x.cls, "polite")); } catch { /* kanji spelling without a kana ending */ } }
  }
  if (kind === "sonkei" && PASSIVE_HONORIFIC.has(e.verb)) {
    for (const t of [e.verb, e.reading]) { try { all.push(...conjugate(t, e.cls, "passive"), ...conjugate(t, e.cls, "passive").flatMap((p) => conjugate(p, "v1", "polite"))); } catch { /* none */ } }
  }
  return { main: list[0]?.text ?? "", mainReading: list[0]?.reading ?? "", all: [...new Set(all.map(norm))] };
}

const SUPERIORS = ["先生", "社長", "部長", "お客様"];

export interface KeigoQuestion {
  seed: number; mode: "form" | "context"; index: number; kind: KeigoKind;
  verb: { text: string; reading: string; en: string };
  sentence: { before: string; after: string } | null;  // context: 「社長は明日こちらに（来る）。」
  label: { ja: string; en: string } | null;            // form mode only; context mode makes you decide
}

export function keigoQuestion(o: { seed?: number; mode: "form" | "context"; kinds?: KeigoKind[] }): KeigoQuestion {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const kinds = o.kinds?.length ? o.kinds : KEIGO_KINDS;
  const pool = KEIGO.flatMap((e, index) => kinds.flatMap((kind) => {
    const has = kind === "sonkei" ? e.sonkei : e.kenjou;
    const ctx = kind === "sonkei" ? e.sctx : e.kctx;
    return has && (o.mode === "form" || ctx !== undefined) ? [{ e, index, kind }] : [];
  }));
  if (!pool.length) throw new HttpError(400, "No verbs for these choices");
  const { e, index, kind } = shuffle(pool, rand)[0];
  const ctx = kind === "sonkei" ? e.sctx : e.kctx;
  const subject = kind === "sonkei" ? SUPERIORS[Math.floor(rand() * SUPERIORS.length)] + "は" : "私は";
  return {
    seed, mode: o.mode, index, kind,
    verb: { text: e.verb, reading: e.reading, en: e.en },
    sentence: o.mode === "context" ? { before: `${subject}${ctx}`, after: "。" } : null,
    label: o.mode === "form" ? KIND_LABEL[kind] : null,
  };
}

export function answerKeigo(db: DB, a: { index: number; kind: KeigoKind; answer: string; mode: "form" | "context"; ms?: number }) {
  const e = KEIGO[a.index];
  if (!e) throw new HttpError(404, "Unknown verb");
  const acc = keigoAnswers(e, a.kind);
  if (!acc.all.length) throw new HttpError(400, "This verb has no such form");
  const typed = norm(a.answer);
  const correct = acc.all.includes(typed);
  // The wrong kind of keigo is the classic mistake: say so.
  const other: KeigoKind = a.kind === "sonkei" ? "kenjou" : "sonkei";
  const otherAnswers = (other === "sonkei" ? e.sonkei : e.kenjou) ? keigoAnswers(e, other).all : [];
  const wrongKind = !correct && otherAnswers.includes(typed);
  logPractice(db, { drill: "keigo", key: `${e.verb}:${a.kind}`, correct, answer: a.answer.slice(0, 100), expected: acc.main, ms: a.ms });
  const list = (a.kind === "sonkei" ? e.sonkei : e.kenjou)!;
  return {
    correct, wrongKind, kind: a.kind, label: KIND_LABEL[a.kind],
    expected: acc.main, expectedReading: acc.mainReading,
    alternatives: list.slice(1).map((x) => x.text),
    lighter: a.kind === "sonkei" && PASSIVE_HONORIFIC.has(e.verb),
    note: e.note ?? null,
    why: a.mode === "context"
      ? a.kind === "sonkei" ? "Someone above you is doing it, so raise them: 尊敬語." : "You are doing it, toward someone above you, so lower yourself: 謙譲語."
      : null,
  };
}
