// Unscramble (並べ替え): a real Tatoeba sentence cut into its phrases (a word with the particles and
// endings that hang on it: 友達と · 映画を · 見に · 行きました), shuffled; put them back in order.
// Sentences with your own words come first, then easy ones (N5/N4 words). Graded by the text: any
// order that rebuilds the sentence exactly is right (two identical pieces can swap).
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { tokenize, type Token } from "../reader.ts";
import { logPractice, rng, shuffle } from "./log.ts";
import { fromLevel } from "../pathWords.ts";

const STARTS = new Set(["名詞", "動詞", "形容詞", "副詞", "連体詞", "接続詞", "感動詞", "接頭詞"]);
const END = /[。！？!?]+$/;

// Phrases (文節): a new one starts at each content word, except a noun after a noun (compounds, 〜さん),
// anything after a prefix, and a verb or adjective after て/で or another verb (食べている, 書いてない).
export function chunk(tokens: Token[]): { text: string; reading: string }[] {
  const out: { text: string; reading: string; furigana: boolean }[] = [];
  tokens.forEach((t, i) => {
    const prev = tokens[i - 1];
    const glue = !prev || !STARTS.has(t.pos) || prev.pos === "接頭詞"
      || (t.pos === "名詞" && prev.pos === "名詞")
      || ((t.pos === "動詞" || t.pos === "形容詞") && (prev.pos === "動詞" || (prev.pos === "助詞" && (prev.surface === "て" || prev.surface === "で"))));
    const piece = { text: t.surface, reading: /[㐀-鿿々]/.test(t.surface) && t.reading ? t.reading : t.surface, furigana: false };
    if (glue && out.length) { out[out.length - 1].text += piece.text; out[out.length - 1].reading += piece.reading; }
    else out.push(piece);
  });
  return out.map(({ text, reading }) => ({ text, reading }));
}

async function pieces(db: DB, jp: string) {
  const body = jp.replace(END, "");
  const tokens = (await tokenize(db, body)).flatMap((s) => s.tokens);
  return { body, end: jp.slice(body.length), chunks: chunk(tokens) };
}

export async function unscrambleQuestion(db: DB, o: { seed?: number; size?: "short" | "long" } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const [min, max] = o.size === "long" ? [5, 7] : [3, 5];
  // Sentences containing one of your words, else any short one; a different slice each time.
  const mine = db.prepare(
    `SELECT DISTINCT s.id, s.jp, s.en FROM items i JOIN sentence_words w ON w.entry_id = CAST(i.ref AS INTEGER) JOIN sentences s ON s.id = w.sentence_id
     WHERE i.kind = 'vocab' AND length(s.jp) BETWEEN 8 AND ? AND s.jp NOT GLOB '*[A-Za-z0-9]*' AND s.en IS NOT NULL
     ORDER BY (s.id * ?) % 1000003 LIMIT 40`,
  ).all(o.size === "long" ? 34 : 22, 1 + Math.floor(rand() * 9999)) as { id: number; jp: string; en: string | null }[];
  const any = db.prepare(
    `SELECT s.id, s.jp, s.en FROM sentences s
     WHERE length(s.jp) BETWEEN 8 AND ? AND s.jp NOT GLOB '*[A-Za-z0-9]*' AND s.en IS NOT NULL
     ORDER BY (s.id * ?) % 1000003 LIMIT 40`,
  ).all(o.size === "long" ? 34 : 22, 1 + Math.floor(rand() * 9999)) as { id: number; jp: string; en: string | null }[];
  const easy = db.prepare(`SELECT 1 FROM dict_entries e WHERE e.id = ? AND ${fromLevel(4)}`);
  for (const s of [...shuffle(mine, rand), ...shuffle(any, rand)]) {
    const { body, end, chunks } = await pieces(db, s.jp);
    if (chunks.length < min || chunks.length > max || /[、,]/.test(body)) continue;
    const tokens = (await tokenize(db, body)).flatMap((x) => x.tokens);
    const hard = tokens.filter((t) => t.isContent && t.entryId && !easy.get(t.entryId) && !mine.some((m) => m.id === s.id)).length;
    if (hard > 1) continue;
    let order = shuffle(chunks.map((_, i) => i), rand);
    if (order.every((x, i) => chunks[x].text === chunks[i].text)) order = [...order.slice(1), order[0]];
    const audio = db.prepare(`SELECT audio_id id, author, license FROM sentence_audio WHERE sentence_id = ? ORDER BY audio_id LIMIT 1`).get(s.id) as
      { id: number; author: string | null; license: string | null } | undefined;
    return {
      seed, sentenceId: s.id, en: s.en, end, pieces: order.map((i) => chunks[i]), audio: audio ?? null,
      source: { name: "Tatoeba", url: `https://tatoeba.org/en/sentences/show/${s.id}` },
    };
  }
  throw new HttpError(404, "No suitable sentence found; try again");
}

export async function answerUnscramble(db: DB, a: { sentenceId: number; order: string[]; ms?: number }) {
  const s = db.prepare(`SELECT jp, en FROM sentences WHERE id = ?`).get(a.sentenceId) as { jp: string; en: string | null } | undefined;
  if (!s) throw new HttpError(404, "Unknown sentence");
  const { body, end, chunks } = await pieces(db, s.jp);
  const given = [...a.order].sort().join("\u0000"), wanted = chunks.map((c) => c.text).sort().join("\u0000");
  if (given !== wanted) throw new HttpError(400, "Those aren't this sentence's pieces");
  const correct = a.order.join("") === body;
  logPractice(db, { drill: "unscramble", key: String(chunks.length), correct, answer: a.order.join(" "), expected: chunks.map((c) => c.text).join(" "), ms: a.ms });
  return { correct, pieces: chunks, end, en: s.en };
}
