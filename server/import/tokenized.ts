// Import steps that need the morphological analyser (kuromoji):
// 1. Real example sentences for particle grammar points (は, が, を, ...), which can't be found by
//    regex: kuromoji's part of speech tells particle は from the は in はし. Each example stores the
//    particle's exact position so the UI highlights the right character.
// 2. Links between natively recorded sentences and the words they contain, so listening practice
//    can use every recording that contains a word the learner studies.
import kuromoji from "kuromoji";
import { join } from "node:path";
import type { DB } from "../core/db.ts";

type Tokenizer = kuromoji.Tokenizer<kuromoji.IpadicFeatures>;

export function buildTokenizer(): Promise<Tokenizer> {
  const dicPath = join(import.meta.dirname, "..", "..", "node_modules", "kuromoji", "dict");
  return new Promise((resolve, reject) => kuromoji.builder({ dicPath }).build((e, t) => (e ? reject(e) : resolve(t))));
}

// grammar point id → the particle and the kuromoji part-of-speech details that count as that particle.
export const PARTICLE_POINTS: Record<string, { surface: string; pos: string[] }> = {
  "n5-wa": { surface: "は", pos: ["係助詞"] },
  "n5-ga": { surface: "が", pos: ["格助詞"] },
  "n5-wo": { surface: "を", pos: ["格助詞"] },
  "n5-ni": { surface: "に", pos: ["格助詞"] },
  "n5-de": { surface: "で", pos: ["格助詞"] },
  "n5-mo": { surface: "も", pos: ["係助詞"] },
  "n5-no": { surface: "の", pos: ["連体化", "格助詞"] },
  "n5-to": { surface: "と", pos: ["格助詞", "並立助詞"] },
  "n5-ya": { surface: "や", pos: ["並立助詞"] },
};

export function importTokenized(db: DB, t: Tokenizer, log: (s: string) => void) {
  const points = Object.entries(PARTICLE_POINTS).filter(([id]) => db.prepare(`SELECT 1 FROM grammar_points WHERE id = ?`).get(id));

  // ---- Particle examples: shortest sentences first, at most 40 per particle ----
  if (points.length) {
    const sentences = db.prepare(`SELECT id, jp FROM sentences WHERE length(jp) <= 30 ORDER BY length(jp), id`).all() as { id: number; jp: string }[];
    const found = new Map<string, { id: number; start: number }[]>(points.map(([id]) => [id, []]));
    for (const s of sentences) {
      if (points.every(([id]) => found.get(id)!.length >= 40)) break;
      for (const tok of t.tokenize(s.jp)) {
        if (tok.pos !== "助詞") continue;
        for (const [id, p] of points) {
          const list = found.get(id)!;
          if (list.length < 40 && tok.surface_form === p.surface && p.pos.includes(tok.pos_detail_1) && !list.some((x) => x.id === s.id)) {
            list.push({ id: s.id, start: tok.word_position - 1 });
          }
        }
      }
    }
    const ins = db.prepare(`INSERT OR REPLACE INTO grammar_examples (grammar_id, sentence_id, span_start, span_length) VALUES (?,?,?,1)`);
    let n = 0;
    for (const [id, list] of found) for (const x of list) { ins.run(id, x.id, x.start); n++; }
    log(`Particle examples (tokenizer): ${n}`);
  }

  // ---- Link recorded sentences to the dictionary words they contain ----
  const recorded = db.prepare(
    `SELECT DISTINCT s.id, s.jp FROM sentence_audio a JOIN sentences s ON s.id = a.sentence_id`,
  ).all() as { id: number; jp: string }[];
  const byForm = db.prepare(
    `SELECT f.entry_id FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id WHERE f.text = ? ORDER BY e.common DESC, e.freq_rank IS NULL, e.freq_rank LIMIT 1`,
  );
  const link = db.prepare(`INSERT OR IGNORE INTO sentence_words (sentence_id, entry_id, form) VALUES (?,?,?)`);
  const cache = new Map<string, number | null>();
  let links = 0;
  for (const s of recorded) {
    for (const tok of t.tokenize(s.jp)) {
      if (!["名詞", "動詞", "形容詞", "副詞", "形容動詞", "連体詞", "感動詞"].includes(tok.pos) || tok.pos_detail_1 === "非自立" || tok.pos_detail_1 === "数") continue;
      const base = tok.basic_form && tok.basic_form !== "*" ? tok.basic_form : tok.surface_form;
      if (!cache.has(base)) cache.set(base, (byForm.get(base) as { entry_id: number } | undefined)?.entry_id ?? null);
      const entry = cache.get(base);
      if (entry) { link.run(s.id, entry, tok.surface_form); links++; }
    }
  }
  log(`Recorded sentences linked to words: ${recorded.length} sentences, ${links} links`);
}
