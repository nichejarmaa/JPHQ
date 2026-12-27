// Checks the graded reading texts in content/reading: every kanji has a reading, readings agree with
// the tokenizer or the dictionary, and words, grammar and length suit the level. Usage:
//   node scripts/check-reading-texts.ts <level> [id] [--brief]
// Lines marked ✗ are errors. "check" lines need a person to decide.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DB_PATH, openDb } from "../server/db.ts";
import { kataToHira, tokenize } from "../server/reader.ts";
import { parseMarked } from "../shared/markedText.ts";

const ROOT = join(import.meta.dirname, "..");
const level = Number(process.argv[2]), only = process.argv.slice(3).find((a) => !a.startsWith("--")), brief = process.argv.includes("--brief");
const LENGTH: Record<number, [number, number]> = { 5: [70, 260], 4: [180, 470], 3: [380, 730], 2: [570, 1050] };
const db = openDb(DB_PATH); // only read
interface Text { id: string; title: string; en: string; about: string; kind: string; topic: string; body: string }
const list = JSON.parse(readFileSync(join(ROOT, "content", "reading", `n${level}.json`), "utf8")) as Text[];

const forms = db.prepare(`SELECT max(e.jlpt) jlpt, max(e.common) common FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id WHERE f.text = ?`);
const reads = db.prepare(`SELECT 1 FROM dict_forms f JOIN dict_forms k ON k.entry_id = f.entry_id AND k.kind = 'kana' WHERE f.text = ? AND k.text = ?`);
// Place on the learning path among the N5 words: the most common come first.
const order = new Map<number, number>();
for (const r of db.prepare(`SELECT id FROM dict_entries WHERE jlpt = 5 ORDER BY freq_rank IS NULL, freq_rank, id`).all() as { id: number }[]) order.set(r.id, order.size + 1);
const harder = [4, 3, 2, 1].filter((l) => l < level).flatMap((l) => {
  const f = join(ROOT, "content", "grammar", `n${l}.json`);
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as { id: string; pattern: string; match?: string | null }[]).filter((g) => g.match).map((g) => ({ id: g.id, re: new RegExp(g.match!) })) : [];
});

// The community word lists miss some of the most basic words, and list verbs but not their potential
// forms (使える). Counted as in level: these, months, and a potential form whose verb is in level.
const BASIC = new Set(["日本", "日本語", "日本人", "父", "母", "顔", "次", "本当", "東京", "大阪", "京都", "お願い", "お知らせ", "お客様", "皆様", "店長", "駅員", "駅前", "社員", "本屋", "魚屋", "花屋", "すみません", "ありがとう", "よろしく", "おはよう", "おばあちゃん", "おじいちゃん", "すぐ", "たくさん", "いらっしゃいませ", "コンビニ", "ケーキ", "メモ", "アイス"]);
const ROWS: Record<string, string> = { え: "う", け: "く", げ: "ぐ", せ: "す", て: "つ", ね: "ぬ", べ: "ぶ", め: "む", れ: "る" };
const inLevel = (word: string, jlpt: number | null): boolean => {
  if ((jlpt !== null && jlpt >= level) || BASIC.has(word) || /^[一二三四五六七八九十]+月$/.test(word)) return true;
  const verb = /^(.+)([えけげせてねべめれ])る$/.exec(word);
  const f = verb && (forms.get(verb[1] + ROWS[verb[2]]) as { jlpt: number | null });
  return !!f && f.jlpt !== null && f.jlpt >= level && jlpt === null;
};

let errors = 0;
const seen = new Set<string>();
const totals = { chars: 0, words: 0, inLevel: 0 };
for (const t of list) {
  const bad = (m: string) => { errors++; console.log(`  ✗ ${m}`); };
  if (only && t.id !== only) continue;
  const body = parseMarked(t.body), title = parseMarked(t.title);
  const chars = [...body.text.replace(/\s/g, "")].length;
  const out: string[] = [];
  const words = new Map<string, { jlpt: number | null; rank: number | null }>();
  let where = 0;
  for (const s of await tokenize(db, body.text)) {
    where = s.start;
    for (const k of s.tokens) {
      const start = where, end = where + k.surface.length; where = end;
      // The reading written in the text, for this token, when brackets line up with it.
      const mine = body.runs.filter((r) => r.start < end && r.end > start);
      if (mine.length && k.reading && mine.every((r) => r.start >= start && r.end <= end)) {
        let kana = "", at = start;
        for (const r of mine) { kana += kataToHira(body.text.slice(at, r.start)) + r.rt; at = r.end; }
        kana += kataToHira(body.text.slice(at, end));
        if (kana !== k.reading && !reads.get(k.surface, kana)) out.push(`${k.surface}[${kana}] (tokenizer: ${k.reading})`);
      } else for (const r of mine) if (r.start >= start && r.start < end) {
        const w = body.text.slice(r.start, r.end);
        if (!reads.get(w, r.rt)) out.push(`${w}[${r.rt}] (not a dictionary word: read it)`);
      }
      if (k.isContent && /[\p{L}]/u.test(k.surface)) {
        const f = forms.get(k.base) as { jlpt: number | null };
        words.set(k.base, { jlpt: f.jlpt, rank: k.entryId ? order.get(k.entryId) ?? null : null });
      }
    }
  }
  const all = [...words.entries()], easy = all.filter(([w, x]) => inLevel(w, x.jlpt));
  const hard = all.filter(([w, x]) => !inLevel(w, x.jlpt)).map(([w, x]) => `${w}${x.jlpt ? `(N${x.jlpt})` : ""}`);
  const late = level === 5 ? all.filter(([, w]) => (w.rank ?? 0) > 450).map(([w, x]) => `${w}#${x.rank}`) : [];
  const grammar = harder.filter((g) => g.re.test(body.text)).map((g) => `${g.id}「${g.re.exec(body.text)![0]}」`);
  totals.chars += chars; totals.words += all.length; totals.inLevel += easy.length;
  console.log(`${t.id}  ${title.text}  ${chars} characters, ${all.length} words, ${Math.round((100 * easy.length) / Math.max(1, all.length))}% at N${level} or easier`);
  for (const k of ["id", "title", "en", "about", "kind", "topic", "body"] as const) if (!t[k]?.trim()) bad(`missing ${k}`);
  if (seen.has(t.id)) bad("duplicate id"); seen.add(t.id);
  if (!new RegExp(`^n${level}-[a-z0-9-]+$`).test(t.id)) bad("id should look like n5-my-room");
  for (const m of [...title.missing, ...body.missing]) bad(`no reading for ${m.kanji}`);
  for (const r of [...title.runs, ...body.runs]) if (!/^[ぁ-ゖー]+$/.test(r.rt)) bad(`reading must be hiragana: ${r.rt}`);
  if (/[\[\]]/.test(body.text + title.text)) bad("stray bracket");
  if (chars < LENGTH[level][0] || chars > LENGTH[level][1]) bad(`length ${chars}, wanted ${LENGTH[level].join("–")}`);
  if (!brief) {
    if (hard.length) console.log(`  check words above N${level} or unlisted: ${hard.join("、")}`);
    if (late.length) console.log(`  check late N5 words: ${late.join("、")}`);
    if (grammar.length) console.log(`  check harder grammar (by pattern, can be a false hit): ${grammar.join("、")}`);
    if (out.length) console.log(`  check readings: ${[...new Set(out)].join("、")}`);
  }
}
console.log(`\n${list.length} texts, ${totals.chars} characters, ${Math.round((100 * totals.inLevel) / Math.max(1, totals.words))}% of words at N${level} or easier, ${errors} errors`);
process.exitCode = errors ? 1 : 0;
