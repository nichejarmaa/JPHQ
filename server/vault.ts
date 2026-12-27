// Markdown knowledge vault (Obsidian-compatible). The database stays authoritative: the vault is a
// generated, human-editable view, and the only thing that flows back is each item's "## Notes"
// section. A manifest (.jhq-vault.json) records the hash of every file as last written or synced,
// so an import only considers files edited since then, and an export never overwrites an edited note.
//
// Layout (under data/vault or JHQ_VAULT_DIR):
//   Japanese HQ.md            home note
//   Vocabulary/火山 (1193910).md, Kanji/火.md, Grammar/<pattern> (<id>).md   one per studied item
//   JLPT/JLPT N5.md … JLPT N1.md   studied words per (unofficial Waller) level
//   Study plans/, Statistics/, Sources/   generated each export (edits there are overwritten)
//   Personal notes/           yours; never written, read or deleted
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { DATA_DIR, DB_PATH, json, openDb, tx, type DB } from "./db.ts";
import { masteryMap } from "./srs.ts";
import { headword } from "./dict.ts";
import { isKanji } from "./import/components.ts";
import { dashboard } from "./stats.ts";
import { listTemplates, studyStats, type Block, type SessionBlock } from "./study.ts";
import type { GrammarData } from "./grammar.ts";
import { DIMENSIONS, type Dimension, type ItemKind, type JmdictWord, type KanjiData, type Mastery } from "../shared/model.ts";
import { commonWord } from "./pathWords.ts";

export const VAULT_DIR = process.env.JHQ_VAULT_DIR ?? join(DATA_DIR, "vault");
const MANIFEST = ".jhq-vault.json";
const PERSONAL = "Personal notes";
const ITEM_FOLDER: Record<ItemKind, string> = { vocab: "Vocabulary", kanji: "Kanji", grammar: "Grammar", kana: "Kana", convo: "Conversation", radical: "Radicals", note: "Cards" }; // kana, conversation, radical and your own cards are not exported

interface ManifestEntry { hash: string; kind?: ItemKind; ref?: string; notesHash?: string }
interface Manifest { version: 1; syncedAt: string; files: Record<string, ManifestEntry> }

const norm = (s: string) => s.replace(/\r\n?/g, "\n");
const noteNorm = (s: string) => norm(s).trim();
const hash = (s: string) => createHash("sha256").update(norm(s)).digest("hex").slice(0, 32);
const posix = (p: string) => p.split(sep).join("/");
// Characters Windows or Obsidian links can't take in a file name.
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]\r\n\t]/g, "_").slice(0, 80).replace(/[. ]+$/, "") || "_";
const yamlStr = (s: string) => JSON.stringify(s);
const iso = (ms: number) => new Date(ms).toISOString();
const tatoeba = (id: number | string) => `([Tatoeba #${id}](https://tatoeba.org/en/sentences/show/${id}))`;

function readManifest(dir: string): Manifest {
  try {
    const m = JSON.parse(readFileSync(join(dir, MANIFEST), "utf8")) as Manifest;
    if (m && typeof m.files === "object") return m;
  } catch { /* first run or unreadable: start fresh */ }
  return { version: 1, syncedAt: "", files: {} };
}
function writeManifest(dir: string, m: Manifest) {
  m.syncedAt = new Date().toISOString();
  writeFileSync(join(dir, MANIFEST), JSON.stringify(m, null, 1));
}

/** The text after the "## Notes" heading (the last section of an item note), or null if the heading is gone. */
export function parseNotes(content: string): string | null {
  const m = /^## Notes[ \t]*$/m.exec(norm(content));
  return m ? norm(content).slice(m.index + m[0].length).trim() : null;
}

/** kind and ref from a note's YAML frontmatter (only these two fields are ever read back). */
export function parseFrontmatter(content: string): { kind?: string; ref?: string } {
  const m = /^---\n([\s\S]*?)\n---/.exec(norm(content));
  if (!m) return {};
  const out: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = /^(kind|ref):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('"')) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } }
    else if (v.startsWith("'")) v = v.slice(1, -1).replace(/''/g, "'");
    out[kv[1]] = v;
  }
  return out;
}

// ---------- Rendering ----------

interface ItemRow { id: number; kind: ItemKind; ref: string; notes: string; created_at: number; updated: number | null }

function frontmatter(item: ItemRow, extra: { jlpt: string | null; tags: string[]; mastery: Partial<Record<Dimension, Mastery>> }) {
  const mastery = Object.entries(extra.mastery);
  return [
    "---",
    `id: ${item.id}`,
    `kind: ${item.kind}`,
    `ref: ${yamlStr(item.ref)}`,
    `jlpt: ${extra.jlpt ?? "null"}`,
    `tags: [${extra.tags.map(yamlStr).join(", ")}]`,
    mastery.length ? `mastery:\n${mastery.map(([d, m]) => `  ${d}: ${m}`).join("\n")}` : "mastery: {}",
    `updated: ${iso(item.updated ?? item.created_at)}`,
    "---",
    "",
  ].join("\n");
}

const notesSection = (notes: string) => `## Notes\n\n${noteNorm(notes)}${noteNorm(notes) ? "\n" : ""}`;
const masteryLine = (m: Partial<Record<Dimension, Mastery>>) =>
  Object.entries(m).map(([d, v]) => `${DIMENSIONS[d as Dimension]?.label ?? d}: ${v}`).join(" · ") || "no cards";

interface Ctx {
  db: DB;
  vocabPath: Map<string, string>;   // JMdict id -> "Vocabulary/火山 (1193910)"
  kanjiStudied: Set<string>;
  mastery: Record<ItemKind, Map<string, Partial<Record<Dimension, Mastery>>>>;
}

function renderVocab(ctx: Ctx, item: ItemRow) {
  const { db } = ctx;
  const row = db.prepare(`SELECT data, jlpt FROM dict_entries WHERE id = ?`).get(Number(item.ref)) as { data: string; jlpt: number | null } | undefined;
  const m = ctx.mastery.vocab.get(item.ref) ?? {};
  const jlpt = row?.jlpt ? `N${row.jlpt}` : null;
  const fm = frontmatter(item, { jlpt, tags: ["japanese-hq/vocab", ...(jlpt ? [`jlpt/${jlpt.toLowerCase()}`] : [])], mastery: m });
  if (!row) return `${fm}# Unknown word (${item.ref})\n\nThis JMdict entry is no longer in the dictionary data. Your notes are kept.\n\n${notesSection(item.notes)}`;
  const w = json<JmdictWord>(row.data);
  const head = headword(w);
  const reading = w.kana[0]?.text ?? "";
  const out = [`${fm}# ${head}${reading && reading !== head ? ` (${reading})` : ""}`, ""];
  out.push(`${jlpt ? `JLPT ${jlpt} (Waller list, unofficial) · ` : commonWord(Number(item.ref)) ? "Common, on no list · " : ""}${masteryLine(m)} · [JMdict ${item.ref}](https://www.edrdg.org/jmwsgi/entr.py?svc=jmdict&q=${item.ref})`, "");
  out.push("## Definition", "");
  w.sense.forEach((s, i) => out.push(`${i + 1}. ${s.partOfSpeech.length ? `*${s.partOfSpeech.join(", ")}* ` : ""}${s.gloss.map((g) => g.text).join("; ")}`));
  out.push("", "## Readings", "", `- ${w.kana.map((k) => k.text).join("、")}`);
  if (w.kanji.length > 1) out.push(`- Other spellings: ${w.kanji.slice(1).map((k) => k.text).join("、")}`);
  const chars = [...new Set(w.kanji.flatMap((k) => [...k.text].filter(isKanji)))];
  if (chars.length) {
    out.push("", "## Kanji", "");
    const kq = db.prepare(`SELECT data FROM kanji WHERE literal = ?`);
    for (const ch of chars) {
      const k = kq.get(ch) as { data: string } | undefined;
      out.push(`- [[Kanji/${safeName(ch)}|${ch}]]${k ? ` ${json<KanjiData>(k.data).meanings.slice(0, 3).join(", ")}` : ""}`);
    }
  }
  const examples: { id: string; jp: string; en: string | null }[] = [];
  for (const s of w.sense) for (const e of s.examples ?? []) {
    if (e.source.type !== "tatoeba" || examples.some((x) => x.id === e.source.value)) continue;
    examples.push({ id: e.source.value, jp: e.sentences.find((x) => x.lang === "jpn")?.text ?? "", en: e.sentences.find((x) => x.lang === "eng")?.text ?? null });
  }
  if (examples.length < 3) {
    for (const s of db.prepare(`SELECT s.id, s.jp, s.en FROM sentence_words sw JOIN sentences s ON s.id = sw.sentence_id
                                WHERE sw.entry_id = ? AND s.source = 'tatoeba' ORDER BY length(s.jp) LIMIT 6`).all(Number(item.ref)) as { id: number; jp: string; en: string | null }[]) {
      if (examples.length >= 3) break;
      if (!examples.some((x) => x.id === String(s.id))) examples.push({ id: String(s.id), jp: s.jp, en: s.en });
    }
  }
  if (examples.length) {
    out.push("", "## Examples", "");
    for (const e of examples.slice(0, 3)) out.push(`- ${e.jp}${e.en ? ` — ${e.en}` : ""} ${tatoeba(e.id)}`);
  }
  out.push("", notesSection(item.notes));
  return out.join("\n");
}

function renderKanji(ctx: Ctx, item: ItemRow) {
  const { db } = ctx;
  const row = db.prepare(`SELECT * FROM kanji WHERE literal = ?`).get(item.ref) as
    { strokes: number | null; grade: number | null; freq: number | null; jlpt_old: number | null; data: string } | undefined;
  const m = ctx.mastery.kanji.get(item.ref) ?? {};
  const fm = frontmatter(item, { jlpt: null, tags: ["japanese-hq/kanji", ...(row?.jlpt_old ? [`old-jlpt/${row.jlpt_old}`] : [])], mastery: m });
  const out = [`${fm}# ${item.ref}`, ""];
  if (!row) return `${out.join("\n")}Not in the KANJIDIC2 data.\n\n${notesSection(item.notes)}`;
  const d = json<KanjiData>(row.data);
  out.push(`**${d.meanings.join(", ")}**`, "", masteryLine(m), "", "## Readings", "");
  out.push(`- On'yomi: ${d.on.join("、") || "—"}`, `- Kun'yomi: ${d.kun.join("、") || "—"}`);
  out.push("", "## Details", "");
  out.push(`- ${[row.strokes && `${row.strokes} strokes`, row.grade && `school grade ${row.grade}`, row.freq && `newspaper frequency #${row.freq}`,
    row.jlpt_old && `old JLPT ${row.jlpt_old} (pre-2010 test, not an N-level)`].filter(Boolean).join(" · ") || "—"}`);
  const elements = (db.prepare(`SELECT component FROM kanji_components WHERE kanji = ? AND role = 'element'`).all(item.ref) as { component: string }[]).map((r) => r.component);
  if (elements.length) out.push(`- Elements (KRADFILE): ${elements.map((e) => (ctx.kanjiStudied.has(e) ? `[[Kanji/${safeName(e)}|${e}]]` : e)).join(" ")}`);
  const words = (db.prepare(`SELECT entry_id FROM kanji_words WHERE kanji = ?`).all(item.ref) as { entry_id: number }[])
    .map((r) => String(r.entry_id)).filter((id) => ctx.vocabPath.has(id));
  if (words.length) {
    out.push("", "## Words you study", "");
    for (const id of words) out.push(`- [[${ctx.vocabPath.get(id)}|${basename(ctx.vocabPath.get(id)!).replace(/ \(\d+\)$/, "")}]]`);
  }
  out.push("", notesSection(item.notes));
  return out.join("\n");
}

function renderGrammar(ctx: Ctx, item: ItemRow) {
  const { db } = ctx;
  const row = db.prepare(`SELECT level, data, source_kind, validation FROM grammar_points WHERE id = ?`).get(item.ref) as
    { level: number | null; data: string; source_kind: string; validation: string } | undefined;
  const m = ctx.mastery.grammar.get(item.ref) ?? {};
  const jlpt = row?.level ? `N${row.level}` : null;
  const fm = frontmatter(item, { jlpt, tags: ["japanese-hq/grammar", ...(jlpt ? [`jlpt/${jlpt.toLowerCase()}`] : [])], mastery: m });
  if (!row) return `${fm}# Grammar ${item.ref}\n\nNo longer in the grammar data. Your notes are kept.\n\n${notesSection(item.notes)}`;
  const d = json<GrammarData>(row.data);
  const out = [`${fm}# ${d.pattern}`, "", `**${d.meaning}**`, ""];
  out.push(`${jlpt ? `Commonly listed at ${jlpt} (unofficial) · ` : ""}${masteryLine(m)}`, "");
  if (row.source_kind === "ai") out.push(`> [!note] AI-drafted explanation (${row.validation}). Example sentences are real Tatoeba sentences.`, "");
  if (d.formation?.length) out.push("## Formation", "", ...d.formation.map((f) => `- ${f}`), "");
  if (d.explanation) out.push("## Explanation", "", d.explanation, "");
  const ex = db.prepare(`SELECT s.id, s.jp, s.en FROM grammar_examples g JOIN sentences s ON s.id = g.sentence_id WHERE g.grammar_id = ? ORDER BY length(s.jp) LIMIT 3`)
    .all(item.ref) as { id: number; jp: string; en: string | null }[];
  if (ex.length) out.push("## Examples", "", ...ex.map((e) => `- ${e.jp}${e.en ? ` — ${e.en}` : ""} ${tatoeba(e.id)}`), "");
  out.push(notesSection(item.notes));
  return out.join("\n");
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const blockName = (b: { subject: string; label?: string }) => (b.subject === "custom" ? b.label ?? "Custom" : b.subject[0].toUpperCase() + b.subject.slice(1));
const blockTable = (blocks: Block[]) => ["| Block | Minutes | Note |", "|---|---:|---|", ...blocks.map((b) => `| ${blockName(b)} | ${b.minutes} | ${(b.note ?? "").replace(/\|/g, "\\|")} |`)].join("\n");

function renderStudyPlans(db: DB) {
  const files: [string, string][] = [];
  const t = listTemplates(db);
  files.push(["Study plans/Templates.md", ["# Study templates", "", "Generated by Japanese HQ — edit templates in the app (Study plan page).", "",
    ...(t.length ? t.flatMap((x) => [`## ${x.name}`, "", `Days: ${x.weekdays.map((d) => WEEKDAYS[d]).join(", ") || "none"} · ${x.blocks.reduce((s, b) => s + b.minutes, 0)} min`, "", blockTable(x.blocks), ""]) : ["No templates."])].join("\n")]);
  const days = db.prepare(`SELECT day FROM study_plans UNION SELECT day FROM study_sessions ORDER BY day`).all() as { day: string }[];
  for (const { day } of days) {
    const plan = db.prepare(`SELECT blocks, origin FROM study_plans WHERE day = ?`).get(day) as { blocks: string; origin: string } | undefined;
    const sessions = db.prepare(`SELECT started_at, ended_at, blocks FROM study_sessions WHERE day = ? ORDER BY id`).all(day) as { started_at: number; ended_at: number | null; blocks: string }[];
    const out = [`# Study plan ${day}`, ""];
    if (plan) out.push(`Plan for this day${plan.origin === "mcp" ? " (set by an assistant via MCP)" : ""}:`, "", blockTable(json(plan.blocks)), "");
    for (const s of sessions) {
      const blocks = json<SessionBlock[]>(s.blocks);
      out.push(`## Session ${new Date(s.started_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${s.ended_at ? "" : " (in progress)"}`, "",
        "| Block | Planned | Actual | |", "|---|---:|---:|---|",
        ...blocks.map((b) => `| ${blockName(b)} | ${Math.round(b.plannedSeconds / 60)} min | ${Math.round(b.actualSeconds / 60)} min | ${b.status === "pending" ? "" : b.status} |`), "");
    }
    files.push([`Study plans/${day}.md`, out.join("\n")]);
  }
  return files;
}

function renderStatistics(db: DB) {
  const d = dashboard(db);
  const s = studyStats(db, 14);
  const pct = (x: { rate: number } | null) => (x ? `${Math.round(x.rate * 100)}%` : "—");
  return [
    "# Statistics", "", `Generated by Japanese HQ on ${new Date().toISOString().slice(0, 16).replace("T", " ")}. Overwritten on every export.`, "",
    "## Items", "", ...(["vocab", "kanji", "grammar"] as const).map((k) => `- ${ITEM_FOLDER[k]}: ${d.items[k] ?? 0}`), "",
    "## Knowledge by skill", "", "| Skill | Mature | Young | Learning | Not started | Marked known |", "|---|---:|---:|---:|---:|---:|",
    ...d.dimensions.map((x) => `| ${x.kind === "kanji" ? "Kanji" : x.kind === "vocab" ? "Word" : "Grammar"} ${x.label} | ${x.mature ?? 0} | ${x.young ?? 0} | ${x.learning ?? 0} | ${x.unseen ?? 0} | ${x.known ?? 0} |`), "",
    `Retention (reviews of learned cards not answered Again): 7 days ${pct(d.retention.last7)}, 30 days ${pct(d.retention.last30)}.`, "",
    "## Study time, last 7 days (minutes)", "", "| Subject | Planned | Actual |", "|---|---:|---:|",
    ...Object.entries(s.week).map(([k, v]) => `| ${blockName({ subject: k })} | ${v.planned} | ${v.actual} |`), "",
    "## Last 14 days", "", "| Day | Planned min | Actual min | Reviews |", "|---|---:|---:|---:|",
    ...s.days.map((x, i) => `| ${x.day} | ${x.planned} | ${x.actual} | ${d.history[i]?.reviews ?? 0} |`), "",
  ].join("\n");
}

function renderSources(db: DB) {
  const rows = db.prepare(`SELECT * FROM sources ORDER BY id`).all() as { id: string; name: string; kind: string; version: string | null; url: string | null; license: string | null; imported_at: string }[];
  return rows.map((r) => [`Sources/${safeName(r.name)}.md`, [
    "---", `source: ${yamlStr(r.id)}`, `kind: source`, "---", "", `# ${r.name}`, "",
    `- Licence: ${r.license ?? "—"}`, `- Kind: ${r.kind}`, `- Version: ${r.version ?? "—"}`, `- URL: ${r.url ?? "—"}`, `- Imported: ${r.imported_at}`, "",
  ].join("\n")] as [string, string]);
}

function renderJlpt(ctx: Ctx, vocab: ItemRow[]) {
  const { db } = ctx;
  const levelOf = db.prepare(`SELECT jlpt, data FROM dict_entries WHERE id = ?`);
  const byLevel = new Map<number, { path: string; label: string; gloss: string; kanji: string[] }[]>();
  for (const v of vocab) {
    const r = levelOf.get(Number(v.ref)) as { jlpt: number | null; data: string } | undefined;
    if (!r?.jlpt) continue;
    const w = json<JmdictWord>(r.data);
    const list = byLevel.get(r.jlpt) ?? [];
    list.push({ path: ctx.vocabPath.get(v.ref)!, label: `${headword(w)}${w.kana[0] && w.kana[0].text !== headword(w) ? ` ${w.kana[0].text}` : ""}`,
      gloss: w.sense[0]?.gloss.map((g) => g.text).slice(0, 3).join(", ") ?? "", kanji: [...new Set(w.kanji.flatMap((k) => [...k.text].filter(isKanji)))] });
    byLevel.set(r.jlpt, list);
  }
  return [5, 4, 3, 2, 1].map((lvl) => {
    const words = byLevel.get(lvl) ?? [];
    const kanji = [...new Set(words.flatMap((w) => w.kanji))].filter((k) => ctx.kanjiStudied.has(k));
    return [`JLPT/JLPT N${lvl}.md`, [
      "---", `tags: ["jlpt/n${lvl}"]`, "---", "", `# JLPT N${lvl}`, "",
      "Word levels come from Jonathan Waller's lists (unofficial; no official lists exist since 2010).", "",
      `## Words you study (${words.length})`, "",
      ...(words.length ? words.map((w) => `- [[${w.path}|${w.label}]] — ${w.gloss}`) : ["Nothing studied at this level yet."]), "",
      ...(kanji.length ? [`## Kanji in these words that you study (${kanji.length})`, "", kanji.map((k) => `[[Kanji/${safeName(k)}|${k}]]`).join(" · "), ""] : []),
    ].join("\n")] as [string, string];
  });
}

const HOME = `# Japanese HQ

Generated by Japanese HQ. The app's database is the source of truth for reviews and schedules;
this vault is a readable copy you can link and annotate.

- [[JLPT/JLPT N5|JLPT N5]] · [[JLPT/JLPT N4|N4]] · [[JLPT/JLPT N3|N3]] · [[JLPT/JLPT N2|N2]] · [[JLPT/JLPT N1|N1]]
- [[Statistics/Statistics|Statistics]] · [[Study plans/Templates|Study templates]]
- Folders: Vocabulary, Kanji, Grammar, Sources, Personal notes

## What syncs back

Only the **## Notes** section of a Vocabulary, Kanji or Grammar note. Keep that heading as the
last section and write below it; \`npm run vault -- sync\` (or "Sync" on the Study plan page)
copies your edits into the app. If the same note was also edited in the app since the last sync,
the app's version wins and yours is saved next to the note as \`<name>.conflict.md\`.

Everything else is regenerated on export. Put free-form notes in **Personal notes/**; Japanese HQ
never writes, reads or deletes anything there.
`;

// ---------- Export ----------

export interface ExportResult { dir: string; written: number; unchanged: number; removed: number; skipped: { file: string; reason: string }[]; counts: Record<string, number> }

/**
 * Writes the vault. Item notes edited since the last export/sync are left alone (reported in
 * `skipped`; run sync to bring their notes in first). Generated files of items you no longer study
 * are removed if untouched. Personal notes/ is never touched.
 */
export function exportVault(db: DB, dir = VAULT_DIR): ExportResult {
  dir = resolve(dir);
  mkdirSync(join(dir, PERSONAL), { recursive: true });
  const manifest = readManifest(dir);
  const files: Manifest["files"] = {};
  const res: ExportResult = { dir, written: 0, unchanged: 0, removed: 0, skipped: [], counts: {} };

  const put = (rel: string, content: string, item?: ItemRow) => {
    const full = join(dir, rel);
    const existing = existsSync(full) ? readFileSync(full, "utf8") : null;
    const prev = manifest.files[rel];
    const entry: ManifestEntry = item ? { hash: hash(content), kind: item.kind, ref: item.ref, notesHash: hash(noteNorm(item.notes)) } : { hash: hash(content) };
    res.counts[rel.split("/")[0]] = (res.counts[rel.split("/")[0]] ?? 0) + 1;
    if (existing != null && norm(existing) === norm(content)) { files[rel] = entry; res.unchanged++; return; }
    if (item && existing != null && (!prev || hash(existing) !== prev.hash)) {
      if (prev) files[rel] = prev;
      res.skipped.push({ file: rel, reason: prev ? "edited since the last export — run sync to bring its notes in" : "file exists but was not written by Japanese HQ" });
      return;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
    files[rel] = entry;
    res.written++;
  };

  const items = db.prepare(
    `SELECT i.id, i.kind, i.ref, i.notes, i.created_at, (SELECT max(updated_at) FROM cards c WHERE c.item_id = i.id) updated
     FROM items i ORDER BY i.kind, i.id`,
  ).all() as unknown as ItemRow[];
  const of = (k: ItemKind) => items.filter((i) => i.kind === k);
  const ctx: Ctx = {
    db, vocabPath: new Map(), kanjiStudied: new Set(of("kanji").map((i) => i.ref)),
    mastery: { vocab: masteryMap(db, "vocab", of("vocab").map((i) => i.ref)), kanji: masteryMap(db, "kanji", of("kanji").map((i) => i.ref)), grammar: masteryMap(db, "grammar", of("grammar").map((i) => i.ref)), kana: new Map(), convo: new Map(), radical: new Map(), note: new Map() },
  };
  const entryData = db.prepare(`SELECT data FROM dict_entries WHERE id = ?`);
  for (const v of of("vocab")) {
    const r = entryData.get(Number(v.ref)) as { data: string } | undefined;
    ctx.vocabPath.set(v.ref, `Vocabulary/${safeName(r ? headword(json<JmdictWord>(r.data)) : "Unknown word")} (${v.ref})`);
  }
  const grammarPattern = db.prepare(`SELECT data FROM grammar_points WHERE id = ?`);

  put("Japanese HQ.md", HOME);
  for (const item of items) {
    if (item.kind === "vocab") put(`${ctx.vocabPath.get(item.ref)}.md`, renderVocab(ctx, item), item);
    else if (item.kind === "kanji") put(`Kanji/${safeName(item.ref)}.md`, renderKanji(ctx, item), item);
    else if (item.kind === "grammar") {
      const g = grammarPattern.get(item.ref) as { data: string } | undefined;
      put(`Grammar/${safeName(g ? json<GrammarData>(g.data).pattern : "Grammar")} (${safeName(item.ref)}).md`, renderGrammar(ctx, item), item);
    }
  }
  for (const [rel, content] of renderJlpt(ctx, of("vocab"))) put(rel, content);
  for (const [rel, content] of renderStudyPlans(db)) put(rel, content);
  put("Statistics/Statistics.md", renderStatistics(db));
  for (const [rel, content] of renderSources(db)) put(rel, content);

  // Files this vault generated before that are no longer produced (item removed or renamed).
  for (const [rel, prev] of Object.entries(manifest.files)) {
    if (files[rel] || rel.startsWith(`${PERSONAL}/`)) continue;
    const full = join(dir, rel);
    if (!existsSync(full)) continue;
    if (hash(readFileSync(full, "utf8")) === prev.hash) { rmSync(full); res.removed++; }
    else res.skipped.push({ file: rel, reason: "no longer generated (item removed?) but edited, so kept" });
  }
  writeManifest(dir, { version: 1, syncedAt: "", files });
  return res;
}

// ---------- Import (notes only) ----------

export interface ImportResult {
  dir: string;
  checked: number;
  updated: { kind: ItemKind; ref: string; file: string }[];
  conflicts: { kind: ItemKind; ref: string; file: string; conflictFile: string }[];
  skipped: { file: string; reason: string }[];
}

function walk(dir: string, root = dir): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name.startsWith(".") || (dir === root && e.name === PERSONAL) ? [] : walk(full, root);
    return e.name.endsWith(".md") && !e.name.endsWith(".conflict.md") ? [posix(relative(root, full))] : [];
  });
}

/**
 * Reads item notes back from the vault: a note's "## Notes" section replaces items.notes when the
 * file changed since the last export/sync. If the app's note also changed since then, the app wins
 * and the file's version is written to "<name>.conflict.md". Only items.notes is ever written.
 */
export function importVaultNotes(db: DB, dir = VAULT_DIR): ImportResult {
  dir = resolve(dir);
  const res: ImportResult = { dir, checked: 0, updated: [], conflicts: [], skipped: [] };
  if (!existsSync(dir)) return res;
  const manifest = readManifest(dir);
  const byItem = new Map(Object.values(manifest.files).filter((e) => e.kind).map((e) => [`${e.kind}:${e.ref}`, e]));
  const getItem = db.prepare(`SELECT id, notes FROM items WHERE kind = ? AND ref = ?`);
  const setNotes = db.prepare(`UPDATE items SET notes = ? WHERE id = ?`);

  tx(db, () => {
    for (const rel of walk(dir)) {
      const content = readFileSync(join(dir, rel), "utf8");
      const h = hash(content);
      const entry = manifest.files[rel];
      if (entry && entry.hash === h) continue;
      const fm = parseFrontmatter(content);
      if (!fm.kind || !fm.ref || !(fm.kind in ITEM_FOLDER)) continue;   // not an item note
      const kind = fm.kind as ItemKind;
      const ref = fm.ref;
      res.checked++;
      const item = getItem.get(kind, ref) as { id: number; notes: string } | undefined;
      if (!item) { res.skipped.push({ file: rel, reason: `not studying ${kind} ${ref}` }); continue; }
      const fileNote = parseNotes(content);
      if (fileNote == null) { res.skipped.push({ file: rel, reason: 'no "## Notes" heading; nothing imported' }); continue; }
      const dbNote = noteNorm(item.notes);
      const baseline = entry ?? byItem.get(`${kind}:${ref}`);
      if (fileNote === dbNote) {
        manifest.files[rel] = { hash: h, kind, ref, notesHash: hash(dbNote) };
        continue;
      }
      const dbChanged = baseline?.notesHash ? baseline.notesHash !== hash(dbNote) : dbNote !== "";
      if (dbChanged) {
        const conflictFile = rel.replace(/\.md$/, ".conflict.md");
        writeFileSync(join(dir, conflictFile), content);
        res.conflicts.push({ kind, ref, file: rel, conflictFile });
        // The file's text is preserved in the conflict copy, so the next export may refresh the note.
        manifest.files[rel] = { hash: h, kind, ref, notesHash: baseline?.notesHash ?? hash("") };
      } else {
        setNotes.run(fileNote, item.id);
        res.updated.push({ kind, ref, file: rel });
        manifest.files[rel] = { hash: h, kind, ref, notesHash: hash(fileNote) };
      }
    }
  });
  writeManifest(dir, manifest);
  return res;
}

/** Import notes, then re-export. Safe to run repeatedly. */
export function syncVault(db: DB, dir = VAULT_DIR) {
  const imported = importVaultNotes(db, dir);
  const exported = exportVault(db, dir);
  return { dir: exported.dir, imported, exported };
}

// ---------- Restore a SQLite backup (CLI only; the server must be stopped) ----------

/** Checks that a file is a readable Japanese HQ database (has the items and cards tables). */
export function validateBackup(file: string) {
  if (!existsSync(file)) throw new Error(`No such file: ${file}`);
  let tables: string[], check: string, items = 0, reviews = 0;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((t) => t.name);
    check = (db.prepare(`PRAGMA quick_check`).get() as { quick_check: string }).quick_check;
    if (tables.includes("items")) items = (db.prepare(`SELECT count(*) n FROM items`).get() as { n: number }).n;
    if (tables.includes("review_logs")) reviews = (db.prepare(`SELECT count(*) n FROM review_logs`).get() as { n: number }).n;
  } catch (e) {
    throw new Error(`Not a usable SQLite database: ${(e as Error).message}`);
  } finally {
    db.close();
  }
  if (!tables.includes("items") || !tables.includes("cards")) throw new Error("Not a Japanese HQ database (no items/cards tables)");
  if (check !== "ok") throw new Error(`Backup failed its integrity check: ${check}`);
  return { items, reviews };
}

/**
 * Replaces the live database with a backup. Refuses while the database is open (a -wal file
 * exists). The current database is first copied to data/backups/before-restore-<time>.db.
 */
export function restoreBackup(file: string, dbPath = DB_PATH) {
  const src = resolve(file);
  const target = resolve(dbPath);
  if (src === target) throw new Error("That is the live database, not a backup");
  const info = validateBackup(src);
  if (existsSync(`${target}-wal`)) {
    throw new Error(`${basename(target)}-wal exists: the server (or another program) has the database open. Stop the server and try again. ` +
      `If nothing is running, start and stop the server once so SQLite folds the -wal file back in.`);
  }
  let savedAs: string | null = null;
  if (existsSync(target)) {
    const dir = join(dirname(target), "backups");
    mkdirSync(dir, { recursive: true });
    savedAs = join(dir, `before-restore-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
    copyFileSync(target, savedAs);
  }
  if (existsSync(`${target}-shm`)) rmSync(`${target}-shm`);
  copyFileSync(src, target);
  openDb(target).close();   // applies any newer migrations to an older backup
  return { restoredFrom: src, savedAs, ...info };
}
