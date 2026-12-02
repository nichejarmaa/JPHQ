// Learner data export and SQLite backups. Reference data is not exported: it is rebuilt from the
// public datasets with npm run setup.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, type DB } from "./db.ts";

export function exportLearnerData(db: DB) {
  const all = (sql: string) => db.prepare(sql).all();
  return {
    format: "japanese-hq-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    items: all(`SELECT * FROM items ORDER BY id`),
    cards: all(`SELECT c.*, i.kind, i.ref FROM cards c JOIN items i ON i.id = c.item_id ORDER BY c.id`),
    reviewLogs: all(`SELECT * FROM review_logs ORDER BY reviewed_at`),
    settings: all(`SELECT * FROM settings WHERE key NOT LIKE 'sync.%'`), // sync token etc. stay on the device
    sources: all(`SELECT * FROM sources`),
  };
}

export function reviewLogCsv(db: DB) {
  const rows = db.prepare(
    `SELECT r.reviewed_at, i.kind, i.ref, c.dimension, r.rating, r.mode, r.duration_ms, r.stability_before, r.stability_after, r.due_after
     FROM review_logs r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id ORDER BY r.reviewed_at`,
  ).all() as Record<string, unknown>[];
  const head = ["reviewed_at", "kind", "ref", "dimension", "rating", "mode", "duration_ms", "stability_before", "stability_after", "due_after"];
  const cell = (v: unknown) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [head.join(","), ...rows.map((r) => head.map((h) => cell(h.endsWith("_at") || h === "due_after" ? new Date(r[h] as number).toISOString() : r[h])).join(","))].join("\n");
}

// Consistent snapshot of the whole database (safe while the server is running). Keeps the newest `keep`.
export function backup(db: DB, keep = 14) {
  const dir = join(DATA_DIR, "backups");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `jhq-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
  db.prepare(`VACUUM INTO ?`).run(file);
  const old = readdirSync(dir).filter((f) => f.startsWith("jhq-") && f.endsWith(".db")).sort().reverse().slice(keep);
  for (const f of old) rmSync(join(dir, f));
  return file;
}
