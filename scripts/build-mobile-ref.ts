// Builds the phone app's reference database from the full one:
//   node scripts/build-mobile-ref.ts <full reference.db> <output reference-mobile.db> [--gzip]
// The full file is only read. Kept: every kanji (with stroke order for the common ones), dictionary
// entries that are common, JLPT-listed, frequency-ranked or used in an example sentence (with their
// forms, glosses, kanji links and pitch), all sentences, their recordings, the word recordings and
// Japanese (Wiktionary) definitions of the kept entries and the grammar. The
// release workflow (.github/workflows/release-data.yml) gzips it and describes it in reference.json;
// --gzip writes <output>.gz too, for local testing.
import { DatabaseSync } from "node:sqlite";
import { createReadStream, createWriteStream, existsSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { referenceSchema, REFERENCE_SCHEMA_VERSION } from "../server/core/db.ts";

const args = process.argv.slice(2);
const gzip = args.includes("--gzip");
const [input, output] = args.filter((a) => !a.startsWith("--"));
if (!input || !output) {
  console.error("Usage: node scripts/build-mobile-ref.ts <reference.db> <reference-mobile.db> [--gzip]");
  process.exit(1);
}
if (!existsSync(input)) {
  console.error(`${input} not found.`);
  process.exit(1);
}

const started = Date.now();
for (const f of [output, `${output}-journal`, `${output}.gz`]) rmSync(f, { force: true });
const db = new DatabaseSync(output);
// 8 KB pages: dictionary entries are JSON rows of ~1 KB with a long tail; fewer overflow pages (-9%).
db.exec("PRAGMA page_size = 8192; PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA foreign_keys = OFF;");
db.exec(referenceSchema("main"));
// mode=ro: the source can't be changed by anything below.
db.prepare("ATTACH DATABASE ? AS src").run(`${pathToFileURL(resolve(input)).href}?mode=ro`);

const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
const meta = Object.fromEntries((db.prepare("SELECT key, value FROM src.ref_meta").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
const schemaVersion = Number(meta.schema_version ?? REFERENCE_SCHEMA_VERSION);
if (schemaVersion !== REFERENCE_SCHEMA_VERSION) {
  console.error(`${input} has reference schema ${schemaVersion}; this code expects ${REFERENCE_SCHEMA_VERSION}.`);
  process.exit(1);
}

db.exec("BEGIN");
db.exec(`
  CREATE TEMP TABLE keep_entry (id INTEGER PRIMARY KEY);
  INSERT OR IGNORE INTO keep_entry SELECT id FROM src.dict_entries WHERE common = 1 OR jlpt IS NOT NULL OR freq_rank IS NOT NULL;
  INSERT OR IGNORE INTO keep_entry SELECT entry_id FROM src.sentence_words;

  -- Stroke order for the kanji a learner meets (school (grade), newspaper-frequent and old-JLPT
  -- kanji) and for every hiragana and katakana (the Writing tab).
  CREATE TEMP TABLE keep_strokes (literal TEXT PRIMARY KEY);
  INSERT INTO keep_strokes SELECT literal FROM src.kanji WHERE freq IS NOT NULL OR grade IS NOT NULL OR jlpt_old IS NOT NULL;
  INSERT OR IGNORE INTO keep_strokes SELECT literal FROM src.kanji_strokes WHERE literal BETWEEN 'ぁ' AND 'ヺ';

  INSERT INTO ref_meta SELECT * FROM src.ref_meta;
  INSERT INTO sources SELECT * FROM src.sources;
  INSERT INTO kanji SELECT * FROM src.kanji;
  INSERT INTO kanji_components SELECT * FROM src.kanji_components;
  INSERT INTO kanji_lookalikes SELECT * FROM src.kanji_lookalikes;
  INSERT INTO phonetic_components SELECT * FROM src.phonetic_components;
  INSERT INTO kanji_strokes SELECT s.* FROM src.kanji_strokes s JOIN keep_strokes k ON k.literal = s.literal;

  INSERT INTO dict_entries SELECT e.* FROM src.dict_entries e JOIN keep_entry k ON k.id = e.id;
  INSERT INTO dict_forms SELECT f.* FROM src.dict_forms f JOIN keep_entry k ON k.id = f.entry_id;
  INSERT INTO dict_gloss_fts (rowid, gloss, entry_id)
    SELECT g.rowid, g.gloss, g.entry_id FROM src.dict_gloss_fts g WHERE g.entry_id IN (SELECT id FROM keep_entry);
  INSERT INTO kanji_words SELECT w.* FROM src.kanji_words w JOIN keep_entry k ON k.id = w.entry_id;
  INSERT INTO pitch SELECT * FROM src.pitch WHERE form IN (SELECT text FROM dict_forms);

  INSERT INTO sentences SELECT * FROM src.sentences;
  INSERT INTO sentence_words SELECT w.* FROM src.sentence_words w JOIN keep_entry k ON k.id = w.entry_id;
  INSERT INTO sentence_audio SELECT * FROM src.sentence_audio;
  INSERT INTO grammar_points SELECT * FROM src.grammar_points;
  INSERT INTO grammar_examples SELECT * FROM src.grammar_examples;
`);
// Word recordings (streamed from Wikimedia Commons and GitHub; only names and credits are stored).
// Reference files built before them have no such table, or an earlier shape of it: then none.
if (db.prepare("SELECT 1 FROM pragma_table_info('word_audio', 'src') WHERE name = 'audio_key'").get()) {
  db.exec(`INSERT INTO word_audio (entry_id, reading, audio_key, file, url, page, speaker, license, source, text)
    SELECT a.entry_id, a.reading, a.audio_key, a.file, a.url, a.page, a.speaker, a.license, a.source, a.text
    FROM src.word_audio a JOIN keep_entry k ON k.id = a.entry_id`);
}
// Japanese definitions (Wiktionary) of the kept entries; none from a reference file built before them.
if (db.prepare("SELECT 1 FROM src.sqlite_master WHERE type = 'table' AND name = 'wikt_ja'").get()) {
  db.exec(`INSERT INTO wikt_ja SELECT w.* FROM src.wikt_ja w JOIN keep_entry k ON k.id = w.entry_id`);
}
// Older single-file extractions lack the build stamp the phone compares; give them one.
const ins = db.prepare("INSERT OR IGNORE INTO ref_meta (key, value) VALUES (?, ?)");
ins.run("schema_version", String(REFERENCE_SCHEMA_VERSION));
ins.run("built_at", new Date(statSync(input).mtimeMs).toISOString());
db.prepare("INSERT OR REPLACE INTO ref_meta (key, value) VALUES ('variant', 'mobile')").run();
db.exec("COMMIT");

db.exec(`
  INSERT INTO sentences_fts (sentences_fts) VALUES ('rebuild');
  INSERT INTO sentences_fts (sentences_fts) VALUES ('optimize');
  INSERT INTO dict_gloss_fts (dict_gloss_fts) VALUES ('optimize');
`);
const counts = {
  kanji: count("SELECT count(*) n FROM kanji"),
  strokes: count("SELECT count(*) n FROM kanji_strokes"),
  entries: `${count("SELECT count(*) n FROM dict_entries")} of ${count("SELECT count(*) n FROM src.dict_entries")}`,
  sentences: count("SELECT count(*) n FROM sentences"),
  recordings: count("SELECT count(*) n FROM sentence_audio"),
  wordRecordings: count("SELECT count(*) n FROM word_audio"),
  japaneseDefinitions: count("SELECT count(*) n FROM wikt_ja"),
  grammar: count("SELECT count(*) n FROM grammar_points"),
};
db.exec("DETACH DATABASE src");
db.exec("PRAGMA journal_mode = DELETE; VACUUM;");
const check = (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
db.close();
if (check !== "ok") {
  console.error(`Integrity check failed: ${check}`);
  process.exit(1);
}

const mb = (f: string) => `${(statSync(f).size / 1e6).toFixed(1)} MB`;
let gz = "";
if (gzip) {
  await pipeline(createReadStream(output), createGzip({ level: 9 }), createWriteStream(`${output}.gz`));
  gz = `, gzipped ${mb(`${output}.gz`)}`;
}
console.log(`${output}: ${mb(output)}${gz} (from ${mb(input)}) in ${((Date.now() - started) / 1000).toFixed(1)} s`, counts);
