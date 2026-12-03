// Desktop/CLI database access (node:sqlite, built into Node 24). Opens the learner database and
// attaches the reference database; see core/db.ts for the layout.
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { LEARNER_MIGRATIONS, migrateLearner, referenceSchema, type DB } from "./core/db.ts";

export * from "./core/db.ts";

export const DATA_DIR = process.env.JHQ_DATA_DIR ?? join(import.meta.dirname, "..", "data");
export const DB_PATH = process.env.JHQ_DB ?? join(DATA_DIR, "jhq.db");
// Reference data next to the learner file by default.
export const refPathFor = (dbPath: string) => process.env.JHQ_REF_DB ?? join(dirname(dbPath), "reference.db");

const REFERENCE_TABLES = ["sources", "kanji", "kanji_components", "dict_entries", "dict_forms", "dict_gloss_fts", "kanji_words",
  "kanji_strokes", "kanji_lookalikes", "phonetic_components", "pitch", "sentences", "sentences_fts", "sentence_words",
  "grammar_points", "grammar_examples", "sentence_audio", "word_audio", "wikt_ja"];

// ':memory:' (tests) puts both schemas into one database so fixtures can insert reference rows directly.
export function openDb(path = DB_PATH, o: { reference?: string | null } = {}): DB {
  if (path === ":memory:") {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    migrateLearner(db as unknown as DB);
    db.exec(referenceSchema("main"));
    return db as unknown as DB;
  }
  mkdirSync(dirname(path), { recursive: true });
  const refPath = o.reference === undefined ? refPathFor(path) : o.reference;
  // A freshly built reference file waits next to the old one until nothing has it open.
  if (refPath && existsSync(`${refPath}.new`)) {
    try { rmSync(refPath, { force: true }); renameSync(`${refPath}.new`, refPath); } catch { /* still in use: next start */ }
  }
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  let compact = false;
  migrateLearner(db as unknown as DB, (from) => {
    if (from === 0) return;
    compact = from < 6; // the reference tables leave a lot of free space behind
    // Learning data is precious: snapshot the file before changing its schema.
    const dir = join(dirname(path), "backups");
    mkdirSync(dir, { recursive: true });
    db.prepare(`VACUUM INTO ?`).run(join(dir, `before-migration-v${from + 1}-${new Date().toISOString().replace(/[:.]/g, "-")}.db`));
    // Older single-file databases hold the reference data too: move it into reference.db first.
    if (from < 6 && refPath && !existsSync(refPath) && hasReferenceData(db)) extractReference(db, refPath);
  });
  if (compact) db.exec("VACUUM");
  if (refPath && existsSync(refPath)) db.prepare(`ATTACH DATABASE ? AS ref`).run(refPath);
  return db as unknown as DB;
}

function hasReferenceData(db: DatabaseSync) {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dict_entries'`).get();
}

// Copies the whole file, then drops everything that isn't reference data from the copy.
function extractReference(db: DatabaseSync, refPath: string) {
  const tmp = `${refPath}.tmp`;
  rmSync(tmp, { force: true });
  db.prepare(`VACUUM INTO ?`).run(tmp);
  const ref = new DatabaseSync(tmp);
  ref.exec("PRAGMA foreign_keys = OFF");
  const tables = (ref.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%'`)
    .all() as { name: string }[]).map((r) => r.name);
  const shadow = (n: string) => /_(data|idx|content|docsize|config)$/.test(n) && REFERENCE_TABLES.some((t) => n.startsWith(`${t}_`));
  for (const t of tables) if (!REFERENCE_TABLES.includes(t) && !shadow(t)) ref.exec(`DROP TABLE IF EXISTS "${t}"`);
  ref.exec(referenceSchema("main")); // adds ref_meta and anything missing
  ref.prepare(`INSERT OR REPLACE INTO ref_meta (key, value) VALUES ('origin', 'extracted from single-file database')`).run();
  ref.exec("PRAGMA user_version = 0; VACUUM;");
  ref.close();
  renameSync(tmp, refPath);
}

// Opens (creating if needed) a standalone reference database file, for the importer.
export function openReferenceDb(path: string): DB {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = OFF; PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;");
  db.exec(referenceSchema("main"));
  return db as unknown as DB;
}

export const LEARNER_SCHEMA_VERSION = LEARNER_MIGRATIONS.length;
