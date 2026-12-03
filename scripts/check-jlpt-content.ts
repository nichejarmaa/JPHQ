// Checks the original JLPT-format items in content/jlpt and reports, per level, how many questions
// each mock-exam question type needs and how many exist. Usage:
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

const only = Number(process.argv[2]) || null;
let problems = 0;
const ids = new Set<string>();
for (const level of [1, 2, 3, 4, 5]) {
  if (only && level !== only) continue;
  const have = new Map<string, number>();
  for (const part of PARTS) {
    const path = join(import.meta.dirname, "..", "content", "jlpt", `n${level}-${part}.json`);
    let f;
    try { f = parseContentFile(JSON.parse(readFileSync(path, "utf8"))); } catch (e) { console.log(`✗ ${path}: ${(e as Error).message}`); problems++; continue; }
    for (const it of f.items) {
      if (ids.has(it.id)) { console.log(`✗ duplicate id ${it.id}`); problems++; }
      ids.add(it.id);
      have.set(`${part}:${it.type}`, (have.get(`${part}:${it.type}`) ?? 0) + it.questions.length);
      const guide = part === "reading" ? LENGTH[level][it.type] : undefined;
      const len = (it.texts ?? []).reduce((s, t) => s + t.body.replace(/\s/g, "").length, 0);
      if (guide && (len < guide * 0.6 || len > guide * 1.5)) console.log(`  note: ${it.id} text is ${len} characters (official guide ~${guide})`);
    }
  }
  console.log(`N${level}`);
  for (const s of MOCK[level].sections) for (const m of s.mondai) {
    if (!m.part) continue;
    const n = have.get(`${m.part}:${m.type}`) ?? 0;
    if (n < m.count) problems++;
    console.log(`  ${n >= m.count ? "✓" : "✗"} ${typeInfo(m.part, m.type!).jp.padEnd(10, "　")} ${m.part}/${m.type}: ${n} of ${m.count} questions`);
  }
}
console.log(problems ? `${problems} problem(s)` : "All good.");
process.exitCode = problems ? 1 : 0;
