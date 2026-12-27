// Particle drill: a real Tatoeba sentence with one particle blanked. Only tokens kuromoji tags as
// 助詞 are blanked (so the は in はし never is). Graded against the original sentence; for the
// well-known overlaps (は/が, に/へ with motion verbs, で/に with some verbs, と/や between nouns,
// から/まで) the other choice is reported as "also grammatical, different nuance", not simply wrong.
import { json, type DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { tokenize, type Token } from "../reader.ts";
import { logPractice, rng, shuffle } from "./log.ts";

import { PARTICLES, isParticle, type Particle } from "./particle-list.ts";
import { pathLevel } from "../pathWords.ts";
export { PARTICLES, type Particle };

// Distractors per original: the first is the contrast worth practising and is always offered.
const DISTRACTORS: Record<Particle, Particle[]> = {
  は: ["が", "を", "も", "に"],
  が: ["は", "を", "に", "も"],
  を: ["が", "に", "で", "は"],
  に: ["で", "へ", "を", "が"],
  で: ["に", "を", "が", "へ"],
  へ: ["に", "で", "を", "が"],
  も: ["は", "が", "を", "に"],
  の: ["が", "を", "に", "で"],
  と: ["や", "に", "で", "を"],
  や: ["と", "に", "を", "で"],
  から: ["まで", "に", "で", "を"],
  まで: ["から", "に", "を", "で"],
  より: ["から", "まで", "に", "で"],
  か: ["を", "に", "へ", "と"],
};

// Verbs of movement toward a goal, where に and へ are both standard for the destination.
const MOTION = new Set(["行く", "いく", "来る", "くる", "帰る", "かえる", "戻る", "もどる", "向かう", "むかう", "出かける", "出掛ける", "でかける",
  "引っ越す", "ひっこす", "急ぐ", "いそぐ", "進む", "すすむ", "送る", "おくる", "飛ぶ", "とぶ", "走る", "はしる", "逃げる", "にげる", "移る", "うつる",
  "登る", "のぼる", "上る", "渡る", "わたる", "近づく", "ちかづく"]);
// Verbs where both で and に mark the place (with different nuance): 東京で/に生まれた, 公園で/に集まる.
const DE_NI = new Set(["生まれる", "うまれる", "育つ", "そだつ", "集まる", "あつまる", "泊まる", "とまる", "並ぶ", "ならぶ"]);
// Verbs taking either に or と for the other person: 友達に/と会う, 父に/と似ている.
const NI_TO = new Set(["会う", "あう", "似る", "にる", "話す", "はなす", "ぶつかる"]);

const NUANCE: Record<string, string> = {
  "は|が": "は presents the topic (what the sentence is about, often known or contrasted); が picks out the subject as new or focused information",
  "に|へ": "に marks the destination as a point of arrival; へ stresses the direction of movement",
  "で|に": "で marks where an action takes place; に marks a location as the point of existence or arrival",
  "と|や": "と lists things completely (A and B); や gives examples (A, B and so on)",
  "に|と": "と makes it mutual (with someone); に points at the other person as the target (to someone)",
  "から|まで": "から marks a starting point (from); まで marks an end point (until / as far as)",
};

export interface SlotContext { original: Particle; nextIsNoun: boolean; nextVerb: string | null }

// "The original uses X; Y can also be grammatical here with a different nuance" — or null.
export function overlapNote(ctx: SlotContext, chosen: Particle): string | null {
  const { original: o } = ctx;
  if (o === chosen) return null;
  const pair = (a: Particle, b: Particle) => (o === a && chosen === b) || (o === b && chosen === a);
  let key: string | null = null;
  if (pair("は", "が")) key = "は|が";
  else if (pair("に", "へ") && ctx.nextVerb && MOTION.has(ctx.nextVerb)) key = "に|へ";
  else if (pair("で", "に") && ctx.nextVerb && DE_NI.has(ctx.nextVerb)) key = "で|に";
  else if (pair("と", "や") && ctx.nextIsNoun) key = "と|や";
  else if (pair("に", "と") && ctx.nextVerb && NI_TO.has(ctx.nextVerb)) key = "に|と";
  else if (pair("から", "まで")) key = "から|まで";
  if (!key) return null;
  const what = key === "から|まで" ? "meaning" : "nuance";
  return `The original uses ${o}; ${chosen} can also be grammatical here with a different ${what}: ${NUANCE[key]}.`;
}

export interface Slot extends SlotContext { index: number }

// Which particle tokens may be blanked. Kept to clear cases: a particle straight after a noun and
// not part of a particle cluster (には, では, とは — where several answers would fit), not the
// adverb-making に of な-adjectives (静かに), and か only as the sentence-final question marker.
export function eligibleSlots(tokens: Token[], naAdj: Set<number>): Slot[] {
  const out: Slot[] = [];
  tokens.forEach((t, i) => {
    if (t.pos !== "助詞" || !isParticle(t.surface)) return;
    const prev = tokens[i - 1], next = tokens[i + 1];
    if (!prev) return;
    if (next?.pos === "助詞") return;
    if (t.surface === "か") {
      if (prev.pos !== "助動詞" || (next && next.pos !== "記号")) return;
    } else {
      if (prev.pos !== "名詞") return;
      if (t.surface === "に" && prev.entryId && naAdj.has(prev.entryId)) return;
    }
    let nextVerb: string | null = null;
    for (let j = i + 1; j < tokens.length && tokens[j].pos !== "記号"; j++) {
      if (tokens[j].pos === "動詞") { nextVerb = tokens[j].base; break; }
    }
    out.push({ index: i, original: t.surface, nextIsNoun: next?.pos === "名詞", nextVerb });
  });
  return out;
}

export function choicesFor(slot: Slot, rand: () => number): Particle[] {
  let pool = DISTRACTORS[slot.original];
  // Before a verb or adjective, の can mark the subject of a relative clause (私の書いた本 = 私が書いた本).
  if (slot.original === "の" && !slot.nextIsNoun) pool = pool.filter((p) => p !== "が").concat("と");
  const [first, ...rest] = pool;
  return shuffle([slot.original, first, ...shuffle(rest, rand).slice(0, 2)], rand);
}

// Grammar page for the particle's use in this slot.
export function grammarFor(slot: SlotContext & { nextBase?: string }): string {
  const p = slot.original;
  if (p === "が" && slot.nextBase && ["好き", "嫌い", "上手", "下手", "わかる", "分かる", "できる", "出来る", "ほしい", "欲しい"].includes(slot.nextBase)) return "n5-ga-object";
  const map: Record<Particle, string> = {
    は: "n5-wa", が: "n5-ga", を: "n5-wo", に: "n5-ni", で: "n5-de", へ: "n5-he", と: "n5-to", も: "n5-mo", の: "n5-no",
    から: "n5-kara-made", まで: "n5-kara-made", より: "n5-yori-hou-ga", や: "n5-ya", か: "n5-ka",
  };
  return map[p];
}

// ---------- Sentence selection ----------

interface Candidate { id: number; jp: string; en: string | null; audio_id: number | null; author: string | null; license: string | null }

const flat = async (db: DB, jp: string) => (await tokenize(db, jp)).flatMap((s) => s.tokens);

function wordInfo(db: DB, ids: number[]) {
  const easy = new Set<number>(), naAdj = new Set<number>();
  if (!ids.length) return { easy, naAdj };
  const rows = db.prepare(
    `SELECT id, jlpt, json_extract(data, '$.sense[0].partOfSpeech') pos FROM dict_entries WHERE id IN (${ids.map(() => "?").join(",")})`,
  ).all(...ids) as { id: number; jlpt: number | null; pos: string | null }[];
  for (const r of rows) {
    if ((pathLevel(r.id, r.jlpt) ?? 0) >= 4) easy.add(r.id);
    if (json<string[] | null>(r.pos)?.includes("adj-na")) naAdj.add(r.id);
  }
  const studied = db.prepare(`SELECT ref FROM items WHERE kind = 'vocab' AND ref IN (${ids.map(() => "?").join(",")})`).all(...ids.map(String)) as { ref: string }[];
  for (const s of studied) easy.add(Number(s.ref));
  return { easy, naAdj };
}

const KATAKANA = /^[ァ-ヺー・]+$/;
const NUMERAL = /[〇一二三四五六七八九十百千万]/;

// Furigana from kuromoji's reading — except for kanji numerals and the counter after them: the
// tokenizer reads 九 and 時 separately (きゅう + じ), which would teach 九時 wrongly (it's くじ).
function furigana(tokens: Token[], i: number) {
  const t = tokens[i];
  if (!/[㐀-鿿々]/.test(t.surface) || !t.reading || t.reading === t.surface) return undefined;
  if (NUMERAL.test(t.surface) || (tokens[i - 1] && NUMERAL.test(tokens[i - 1].surface))) return undefined;
  return t.reading;
}

// Hard words = content words outside N5/N4 and the learner's own list (katakana names don't count).
function hardWords(tokens: Token[], easy: Set<number>) {
  return tokens.filter((t) => t.isContent && !(t.entryId ? easy.has(t.entryId) : KATAKANA.test(t.surface))).length;
}

// prefer: "audio" (default) favours sentences with a native recording — few of those have an
// English translation in the data — "translation" favours translated sentences.
export async function particleQuestion(db: DB, o: { seed?: number; particles?: Particle[]; prefer?: "audio" | "translation" } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const pool = o.particles?.length ? o.particles : [...PARTICLES];
  const q = db.prepare(
    `SELECT s.id, s.jp, s.en, a.audio_id, a.author, a.license
     FROM sentences s LEFT JOIN sentence_audio a ON a.sentence_id = s.id AND a.audio_id = (SELECT min(audio_id) FROM sentence_audio WHERE sentence_id = s.id)
     WHERE length(s.jp) BETWEEN 5 AND ? AND instr(s.jp, ?) > 0 AND s.jp NOT GLOB '*[A-Za-z0-9]*'`,
  );
  for (let attempt = 0; attempt < 6; attempt++) {
    const target = pool[Math.floor(rand() * pool.length)];
    const rows = q.all(attempt < 3 ? 22 : 32, target) as unknown as Candidate[];
    if (!rows.length) continue;
    // Prefer recorded sentences: up to 24 with audio, topped up with 16 without.
    const audioFirst = o.prefer !== "translation";
    const withAudio = shuffle(rows.filter((r) => r.audio_id), rand).slice(0, audioFirst ? 24 : 8);
    const without = shuffle(rows.filter((r) => !r.audio_id), rand).slice(0, 40 - withAudio.length);
    const scored: { c: Candidate; tokens: Token[]; slots: Slot[]; score: number }[] = [];
    for (const c of [...withAudio, ...without]) {
      const tokens = await flat(db, c.jp);
      const info = wordInfo(db, [...new Set(tokens.flatMap((t) => (t.entryId ? [t.entryId] : [])))]);
      const slots = eligibleSlots(tokens, info.naAdj).filter((s) => s.original === target);
      if (!slots.length) continue;
      const hard = hardWords(tokens, info.easy);
      if (hard > 1) continue;
      // Easy first, then recorded, then translated, then short.
      scored.push({ c, tokens, slots, score: hard * 10 + (c.audio_id ? 0 : audioFirst ? 3 : 1) + (c.en ? 0 : audioFirst ? 1.5 : 4) + c.jp.length / 10 + rand() * 2 });
    }
    if (!scored.length) continue;
    scored.sort((a, b) => a.score - b.score);
    const pick = scored[Math.floor(rand() * Math.min(3, scored.length))];
    const slot = pick.slots[Math.floor(rand() * pick.slots.length)];
    return {
      seed,
      sentenceId: pick.c.id,
      index: slot.index,
      tokens: pick.tokens.map((t, i) => (i === slot.index ? { s: "", blank: true } : { s: t.surface, r: furigana(pick.tokens, i) })),
      choices: choicesFor(slot, rand),
      en: pick.c.en,
      audio: pick.c.audio_id ? { id: pick.c.audio_id, author: pick.c.author, license: pick.c.license } : null,
      source: { name: "Tatoeba", url: `https://tatoeba.org/en/sentences/show/${pick.c.id}` },
    };
  }
  throw new HttpError(404, "No suitable sentence found for these particles");
}

export async function answerParticle(db: DB, a: { sentenceId: number; index: number; choice: Particle; ms?: number }) {
  const s = db.prepare(`SELECT id, jp, en FROM sentences WHERE id = ?`).get(a.sentenceId) as { id: number; jp: string; en: string | null } | undefined;
  if (!s) throw new HttpError(404, "Unknown sentence");
  const tokens = await flat(db, s.jp);
  const info = wordInfo(db, [...new Set(tokens.flatMap((t) => (t.entryId ? [t.entryId] : [])))]);
  const slot = eligibleSlots(tokens, info.naAdj).find((x) => x.index === a.index);
  if (!slot) throw new HttpError(400, "That token is not a drillable particle");
  const correct = a.choice === slot.original;
  const note = correct ? null : overlapNote(slot, a.choice);
  logPractice(db, {
    drill: "particle", key: slot.original, correct, answer: a.choice,
    expected: note ? `${slot.original} (${a.choice} also grammatical)` : slot.original, ms: a.ms,
  });
  const gid = grammarFor({ ...slot, nextBase: tokens[a.index + 1]?.base });
  const g = db.prepare(`SELECT id, json_extract(data, '$.pattern') pattern, json_extract(data, '$.meaning') meaning FROM grammar_points WHERE id = ?`).get(gid) as
    { id: string; pattern: string; meaning: string } | undefined;
  return {
    correct, original: slot.original, chosen: a.choice, note,
    before: tokens.slice(0, a.index).map((t) => t.surface).join(""), after: tokens.slice(a.index + 1).map((t) => t.surface).join(""),
    en: s.en, grammar: g ?? null,
  };
}
