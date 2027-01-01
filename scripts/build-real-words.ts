// Builds content/usage/real-words.json: English words that are one typo away from a word used in the
// dictionary's meanings (house / horse, angel / angle). shared/meanings.ts never forgives one of these as a
// typo of another. Taken from the English of JMdict and KANJIDIC2. Run it after a large dictionary update:
//
//   node scripts/build-real-words.ts [data/reference.db]
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { MIN_TYPO_LENGTH, oneEdit, plainWords } from "../shared/meanings.ts";
import type { JmdictWord, KanjiData } from "../shared/model.ts";

const db = new DatabaseSync(process.argv[2] ?? "data/reference.db", { readOnly: true });
const count = new Map<string, number>(); // every word of the meanings, and how often
const asked = new Set<string>();         // those in the meanings of common and JLPT words and of kanji
const add = (text: string, common: boolean) => {
  for (const w of plainWords(text)) {
    if (w.length < MIN_TYPO_LENGTH || /\d/.test(w)) continue;
    count.set(w, (count.get(w) ?? 0) + 1);
    if (common) asked.add(w);
  }
};
for (const r of db.prepare(`SELECT common, jlpt, data FROM dict_entries`).all() as { common: number; jlpt: number | null; data: string }[])
  for (const s of (JSON.parse(r.data) as JmdictWord).sense) for (const g of s.gloss) add(g.text, !!r.common || r.jlpt !== null);
for (const r of db.prepare(`SELECT data FROM kanji`).all() as { data: string }[])
  for (const m of (JSON.parse(r.data) as KanjiData).meanings) add(m, true);

// Words one edit apart are equal once a letter is left out of one or both.
const shorter = (w: string) => [w, ...Array.from(w, (_, i) => w.slice(0, i) + w.slice(i + 1))];
const near = new Map<string, string[]>();
for (const w of asked) for (const k of shorter(w)) { const l = near.get(k); if (l) l.push(w); else near.set(k, [w]); }
// A word seen only once may be a misspelling itself.
const words = [...count].filter(([w, n]) => n > 1 && shorter(w).some((k) => near.get(k)?.some((g) => oneEdit(w, g)))).map(([w]) => w).sort();

writeFileSync(new URL("../content/usage/real-words.json", import.meta.url),
  JSON.stringify({ source: "English words in the meanings of JMdict and KANJIDIC2 (EDRDG, CC BY-SA 4.0)", words: words.join(" ") }, null, 1) + "\n");
console.log(`${words.length} words`);
