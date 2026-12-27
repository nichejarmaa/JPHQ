// Checks the original JLPT-format items in content/jlpt and reports, per level, how many questions
// each mock-exam question type needs and how many exist: at least EXAMS full exams, so a second and
// third mock have no repeats. Also shows where the answers sit and how often a single longest option
// is the right one (chance is about 1 in 4; much more gives the answer away). Usage:
//   node scripts/check-jlpt-content.ts [level]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PARTS, parseContentFile, typeInfo } from "../server/jlptContent.ts";
import { MOCK } from "../server/jlptMock.ts";

// Official guide lengths of reading texts in characters (大問のねらい, jlpt.jp).
const LENGTH: Record<number, Record<string, number>> = {
  1: { short: 200, mid: 500, long: 1000, integrated: 600, thematic: 1000, info: 700 },
  2: { short: 200, mid: 500, integrated: 600, thematic: 900, info: 700 },
  3: { short: 200, mid: 350, long: 550, info: 600 },
  4: { short: 150, mid: 450, info: 400 },
  5: { short: 80, mid: 250, info: 250 },
};

const EXAMS = 3;
const only = Number(process.argv[2]) || null;
let problems = 0;
const ids = new Set<string>();
for (const level of [1, 2, 3, 4, 5]) {
  if (only && level !== only) continue;
  const have = new Map<string, number>();
  const spots = new Map<string, number[]>(), longest = new Map<string, { n: number; right: number }>();
  for (const part of PARTS) {
    const path = join(import.meta.dirname, "..", "content", "jlpt", `n${level}-${part}.json`);
    let f;
    try { f = parseContentFile(JSON.parse(readFileSync(path, "utf8"))); } catch (e) { console.log(`✗ ${path}: ${(e as Error).message}`); problems++; continue; }
    for (const it of f.items) {
      if (ids.has(it.id)) { console.log(`✗ duplicate id ${it.id}`); problems++; }
      ids.add(it.id);
      have.set(`${part}:${it.type}`, (have.get(`${part}:${it.type}`) ?? 0) + it.questions.length);
      for (const q of it.questions) {
        const at = spots.get(`${part}:${it.type}`) ?? q.choices.map(() => 0); at[q.answer]++; spots.set(`${part}:${it.type}`, at);
        const len = q.choices.map((c) => [...c.replace(/[\s　]/g, "")].length), max = Math.max(...len);
        const l = longest.get(part) ?? { n: 0, right: 0 };
        if (len.filter((x) => x === max).length === 1) { l.n++; if (len[q.answer] === max) l.right++; }
        longest.set(part, l);
      }
      const guide = part === "reading" ? LENGTH[level][it.type] : undefined;
      const len = (it.texts ?? []).reduce((s, t) => s + t.body.replace(/\s/g, "").length, 0);
      if (guide && (len < guide * 0.6 || len > guide * 1.5)) console.log(`  note: ${it.id} text is ${len} characters (official guide ~${guide})`);
    }
  }
  console.log(`N${level}`);
  for (const s of MOCK[level].sections) for (const m of s.mondai) {
    if (!m.part) continue;
    const n = have.get(`${m.part}:${m.type}`) ?? 0;
    if (n < m.count * EXAMS) problems++;
    console.log(`  ${n >= m.count * EXAMS ? "✓" : "✗"} ${typeInfo(m.part, m.type!).jp.padEnd(10, "　")} ${m.part}/${m.type}: ${n} questions, ${m.count} per exam (${Math.floor(n / m.count)} exams); answers at ${(spots.get(`${m.part}:${m.type}`) ?? []).join("/")}`);
  }
  console.log(`  a single longest option is the answer: ${PARTS.map((x) => `${x} ${longest.get(x)?.right ?? 0} of ${longest.get(x)?.n ?? 0}`).join(", ")}`);
}
console.log(problems ? `${problems} problem(s)` : "All good.");
process.exitCode = problems ? 1 : 0;
