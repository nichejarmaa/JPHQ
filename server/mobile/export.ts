// Phone version of server/export.ts: the JSON and CSV exports are the desktop's own code; a backup
// is a snapshot inside the app's storage, written by the worker (which owns the file pool).
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";

export { exportLearnerData, reviewLogCsv } from "../export.ts";

let snapshot: ((db: DB) => string) | null = null;
export function setBackupHandler(fn: (db: DB) => string) {
  snapshot = fn;
}

export function backup(db: DB): string {
  if (!snapshot) throw new HttpError(501, "Backups are not available here.");
  return snapshot(db);
}
