// Checks content/path/common-words.json against a reference database: every entry exists, isn't on a
// JLPT list, and is shown with the spelling and reading written in the list. Run it after new
// dictionary data. Usage: node scripts/check-path-words.ts [data/reference.db]
import { DatabaseSync } from "node:sqlite";
import { COMMON_WORDS } from "../server/pathWords.ts";
import { headword } from "../server/dict.ts";
import type { JmdictWord } from "../shared/model.ts";

const file = process.argv[2] ?? "data/reference.db";
const db = new DatabaseSync(file, { readOnly: true });
const row = db.prepare(`SELECT jlpt, data FROM dict_entries WHERE id = ?`);
const spelled = db.prepare(`SELECT e.id FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id WHERE f.text = ? AND f.kind = 'kanji' AND e.jlpt IS NOT NULL`);
let problems = 0;
const bad = (m: string) => { problems++; console.log(`✗ ${m}`); };
for (const w of COMMON_WORDS) {
  const r = row.get(w.id) as { jlpt: number | null; data: string } | undefined;
  if (!r) { bad(`${w.word} (${w.id}) isn't in this dictionary`); continue; }
  const d = JSON.parse(r.data) as JmdictWord;
  if (r.jlpt !== null) bad(`${w.word} is on the N${r.jlpt} list now: take it out`);
  if (headword(d) !== w.word || d.kana[0]?.text !== w.reading) bad(`${w.word}（${w.reading}） is shown as ${headword(d)}（${d.kana[0]?.text}）`);
  if (/[㐀-鿿]/.test(w.word)) for (const x of spelled.all(w.word) as { id: number }[]) bad(`${w.word} is a spelling of a listed word (${x.id})`);
}
console.log(`${file}: ${COMMON_WORDS.length} words, ${problems} problem(s)`);
process.exitCode = problems ? 1 : 0;
