// Verb pairs (自動詞・他動詞): 開く / 開ける, 消える / 消す... A real Tatoeba sentence with the verb
// blanked; pick which of the pair fits, in the same form (開いた or 開けた). The particle before it
// is usually the clue: ドアが開いた (it opened), ドアを開けた (someone opened it).
// The pairs are a fixed list of the common N5–N3 ones; each verb's reading, class and
// transitivity come from JMdict, and a pair is only used when JMdict agrees (vi + vt).
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { classOf, conjugate, type ConjClass, type Form } from "./conjugate.ts";
import { logPractice, rng, shuffle } from "./log.ts";

// [intransitive, its reading, transitive, its reading]
const PAIRS: [string, string, string, string][] = [
  ["開く", "あく", "開ける", "あける"], ["閉まる", "しまる", "閉める", "しめる"], ["始まる", "はじまる", "始める", "はじめる"],
  ["終わる", "おわる", "終える", "おえる"], ["付く", "つく", "付ける", "つける"], ["消える", "きえる", "消す", "けす"],
  ["入る", "はいる", "入れる", "いれる"], ["出る", "でる", "出す", "だす"], ["落ちる", "おちる", "落とす", "おとす"],
  ["壊れる", "こわれる", "壊す", "こわす"], ["止まる", "とまる", "止める", "とめる"], ["決まる", "きまる", "決める", "きめる"],
  ["変わる", "かわる", "変える", "かえる"], ["集まる", "あつまる", "集める", "あつめる"], ["上がる", "あがる", "上げる", "あげる"],
  ["下がる", "さがる", "下げる", "さげる"], ["起きる", "おきる", "起こす", "おこす"], ["治る", "なおる", "治す", "なおす"],
  ["直る", "なおる", "直す", "なおす"], ["残る", "のこる", "残す", "のこす"], ["並ぶ", "ならぶ", "並べる", "ならべる"],
  ["届く", "とどく", "届ける", "とどける"], ["続く", "つづく", "続ける", "つづける"], ["増える", "ふえる", "増やす", "ふやす"],
  ["減る", "へる", "減らす", "へらす"], ["割れる", "われる", "割る", "わる"], ["切れる", "きれる", "切る", "きる"],
  ["焼ける", "やける", "焼く", "やく"], ["見つかる", "みつかる", "見つける", "みつける"], ["助かる", "たすかる", "助ける", "たすける"],
  ["育つ", "そだつ", "育てる", "そだてる"], ["立つ", "たつ", "立てる", "たてる"], ["建つ", "たつ", "建てる", "たてる"],
  ["回る", "まわる", "回す", "まわす"], ["通る", "とおる", "通す", "とおす"], ["戻る", "もどる", "戻す", "もどす"],
  ["返る", "かえる", "返す", "かえす"], ["曲がる", "まがる", "曲げる", "まげる"], ["汚れる", "よごれる", "汚す", "よごす"],
  ["乾く", "かわく", "乾かす", "かわかす"], ["冷える", "ひえる", "冷やす", "ひやす"], ["沸く", "わく", "沸かす", "わかす"],
  ["倒れる", "たおれる", "倒す", "たおす"], ["動く", "うごく", "動かす", "うごかす"], ["伝わる", "つたわる", "伝える", "つたえる"],
  ["外れる", "はずれる", "外す", "はずす"], ["片付く", "かたづく", "片付ける", "かたづける"], ["揃う", "そろう", "揃える", "そろえる"],
  ["混ざる", "まざる", "混ぜる", "まぜる"], ["下りる", "おりる", "下ろす", "おろす"], ["降りる", "おりる", "降ろす", "おろす"],
  ["鳴る", "なる", "鳴らす", "ならす"], ["流れる", "ながれる", "流す", "ながす"], ["離れる", "はなれる", "離す", "はなす"],
  ["溶ける", "とける", "溶かす", "とかす"], ["燃える", "もえる", "燃やす", "もやす"], ["生きる", "いきる", "生かす", "いかす"],
  ["寝る", "ねる", "寝かせる", "ねかせる"], ["当たる", "あたる", "当てる", "あてる"], ["隠れる", "かくれる", "隠す", "かくす"],
];

export interface Verb { id: number; text: string; reading: string; cls: ConjClass; gloss: string }
export interface Pair { vi: Verb; vt: Verb }

// Forms a verb is looked for in, longest first so 開けました is found before 開けま….
const FORMS: Form[] = ["polite_past_neg", "polite_past", "polite_neg", "polite", "nakatta", "nai", "ta", "te", "dict"];

const cache = new WeakMap<DB, Pair[]>();
export function verbPairs(db: DB): Pair[] {
  const hit = cache.get(db);
  if (hit) return hit;
  const find = db.prepare(
    `SELECT e.id, e.data FROM dict_forms k JOIN dict_forms r ON r.entry_id = k.entry_id AND r.kind = 'kana'
     JOIN dict_entries e ON e.id = k.entry_id WHERE k.kind = 'kanji' AND k.text = ? AND r.text = ? ORDER BY e.common DESC LIMIT 1`,
  );
  const verb = (text: string, reading: string, want: "vi" | "vt"): Verb | null => {
    const row = find.get(text, reading) as { id: number; data: string } | undefined;
    if (!row) return null;
    const sense = (JSON.parse(row.data) as { sense: { partOfSpeech: string[]; gloss: { text: string }[] }[] }).sense;
    const pos = sense[0].partOfSpeech;
    const cls = classOf(pos);
    if (!cls || !sense.some((s) => s.partOfSpeech.includes(want))) return null;
    const meaning = sense.find((s) => s.partOfSpeech.includes(want)) ?? sense[0];
    return { id: row.id, text, reading, cls, gloss: meaning.gloss.slice(0, 2).map((g) => g.text).join("; ") };
  };
  const out: Pair[] = [];
  for (const [a, ar, b, br] of PAIRS) {
    const vi = verb(a, ar, "vi"), vt = verb(b, br, "vt");
    if (vi && vt) out.push({ vi, vt });
  }
  cache.set(db, out);
  return out;
}

// Where a form of `v` stands in `jp`: the form and the exact text (first match, longest form first).
export function findForm(jp: string, v: Verb): { form: Form; text: string; at: number } | null {
  let best: { form: Form; text: string; at: number } | null = null;
  for (const form of FORMS) {
    let forms: string[];
    try { forms = conjugate(v.text, v.cls, form); } catch { continue; }
    for (const f of forms) {
      const at = jp.indexOf(f);
      if (at >= 0 && (!best || f.length > best.text.length)) best = { form, text: f, at };
    }
  }
  return best;
}

const pairKey = (p: Pair) => `${p.vi.text}・${p.vt.text}`;

export function verbPairQuestion(db: DB, o: { seed?: number; pairs?: string[] } = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const all = verbPairs(db);
  const pool = o.pairs?.length ? all.filter((p) => o.pairs!.includes(pairKey(p))) : all;
  if (!pool.length) throw new HttpError(404, "No verb pairs to practise");
  const q = db.prepare(
    `SELECT s.id, s.jp, s.en, a.audio_id, a.author, a.license FROM sentence_words w JOIN sentences s ON s.id = w.sentence_id
     LEFT JOIN sentence_audio a ON a.sentence_id = s.id AND a.audio_id = (SELECT min(audio_id) FROM sentence_audio WHERE sentence_id = s.id)
     WHERE w.entry_id = ? AND length(s.jp) BETWEEN 8 AND 26 AND s.jp NOT GLOB '*[A-Za-z0-9]*' LIMIT 80`,
  );
  for (let attempt = 0; attempt < 8; attempt++) {
    const pair = pool[Math.floor(rand() * pool.length)];
    const verb = rand() < 0.5 ? pair.vi : pair.vt;
    const other = verb === pair.vi ? pair.vt : pair.vi;
    const rows = shuffle(q.all(verb.id) as { id: number; jp: string; en: string | null; audio_id: number | null; author: string | null; license: string | null }[], rand)
      .sort((x, y) => Number(!!y.audio_id) - Number(!!x.audio_id) || Number(!!y.en) - Number(!!x.en));
    for (const s of rows.slice(0, 30)) {
      const hit = findForm(s.jp, verb);
      // The other verb's same form must exist and differ (it always does for a real pair).
      let alt: string | undefined;
      try { alt = hit ? conjugate(other.text, other.cls, hit.form)[0] : undefined; } catch { alt = undefined; }
      if (!hit || !alt || alt === hit.text || findForm(s.jp, other)) continue;
      return {
        seed, sentenceId: s.id, pair: pairKey(pair), form: hit.form,
        before: s.jp.slice(0, hit.at), after: s.jp.slice(hit.at + hit.text.length),
        choices: shuffle([hit.text, alt], rand), en: s.en,
        audio: s.audio_id ? { id: s.audio_id, author: s.author, license: s.license } : null,
        source: { name: "Tatoeba", url: `https://tatoeba.org/en/sentences/show/${s.id}` },
      };
    }
  }
  throw new HttpError(404, "No suitable sentence found for these verbs");
}

export function answerVerbPair(db: DB, a: { sentenceId: number; pair: string; choice: string; ms?: number }) {
  const pair = verbPairs(db).find((p) => pairKey(p) === a.pair);
  const s = db.prepare(`SELECT jp, en FROM sentences WHERE id = ?`).get(a.sentenceId) as { jp: string; en: string | null } | undefined;
  if (!pair || !s) throw new HttpError(404, "Unknown sentence or verb pair");
  const hitVi = findForm(s.jp, pair.vi), hitVt = findForm(s.jp, pair.vt);
  const used = hitVi ? pair.vi : pair.vt;
  const hit = hitVi ?? hitVt;
  if (!hit) throw new HttpError(400, "That verb isn't in the sentence");
  const correct = a.choice === hit.text;
  logPractice(db, { drill: "verbpair", key: pairKey(pair), correct, answer: a.choice, expected: hit.text, ms: a.ms });
  return {
    correct, original: hit.text, en: s.en, before: s.jp.slice(0, hit.at), after: s.jp.slice(hit.at + hit.text.length),
    usedTransitive: used === pair.vt,
    vi: { text: pair.vi.text, reading: pair.vi.reading, gloss: pair.vi.gloss },
    vt: { text: pair.vt.text, reading: pair.vt.reading, gloss: pair.vt.gloss },
  };
}

