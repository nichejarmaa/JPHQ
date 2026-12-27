// Saved drills: a drill set up the way you like (its link) and, for flash reading, optionally the
// exact items of a round, to redo any time. Stored as settings rows (drill.saved:<id>) so they sync
// between devices; deleting writes a tombstone because setting deletions don't sync.
import type { DB } from "./core/db.ts";
import { HttpError } from "./srs.ts";
import type { FlashItem } from "./flash.ts";

export interface SavedDrill {
  id: string;
  name: string;
  path: string;          // app link that reopens the drill with the same setup
  desc: string;          // what was set up, in words
  items?: FlashItem[];   // flash reading: the exact items of the saved round
  at: number;            // saved
  usedAt?: number;       // last opened
  deleted?: boolean;
}

const PREFIX = "drill.saved:";
// Only drill pages can be saved, so a synced row can never point somewhere unexpected.
const DRILL_PATHS = /^\/(kana\/drill|kana\/words|flash|basics\/(particles|conjugation|numbers|keigo|sounds|loanwords|verbpairs|lookalike|unscramble|wordchoice|soundwords)|writing)(\?[^#\s]*)?$/;

function put(db: DB, d: SavedDrill) {
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(PREFIX + d.id, JSON.stringify(d));
}
function get(db: DB, id: string): SavedDrill | null {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(PREFIX + id) as { value: string } | undefined;
  const d = row ? (JSON.parse(row.value) as SavedDrill) : null;
  return d && !d.deleted ? d : null;
}

export function listSavedDrills(db: DB): SavedDrill[] {
  const rows = db.prepare(`SELECT value FROM settings WHERE key LIKE '${PREFIX}%'`).all() as { value: string }[];
  return rows.map((r) => JSON.parse(r.value) as SavedDrill).filter((d) => !d.deleted)
    .sort((a, b) => (b.usedAt ?? b.at) - (a.usedAt ?? a.at));
}

export function getSavedDrill(db: DB, id: string) {
  const d = get(db, id);
  if (!d) throw new HttpError(404, "No saved drill with that id");
  return d;
}

export function saveDrill(db: DB, o: { name: string; path: string; desc?: string; items?: FlashItem[] }, now = Date.now()): SavedDrill {
  if (!DRILL_PATHS.test(o.path)) throw new HttpError(400, "Only drill pages can be saved");
  const name = o.name.trim().slice(0, 80);
  if (!name) throw new HttpError(400, "Give the drill a name");
  const id = crypto.randomUUID();
  // A drill with saved items reopens on exactly those.
  const path = o.items?.length ? `/flash?saved=${id}` : o.path;
  const d: SavedDrill = { id, name, path, desc: (o.desc ?? "").slice(0, 200), at: now, ...(o.items?.length ? { items: o.items.slice(0, 100) } : {}) };
  put(db, d);
  return d;
}

export function updateSavedDrill(db: DB, id: string, patch: { name?: string; used?: boolean }, now = Date.now()) {
  const d = getSavedDrill(db, id);
  if (patch.name !== undefined) {
    const name = patch.name.trim().slice(0, 80);
    if (!name) throw new HttpError(400, "Give the drill a name");
    d.name = name;
  }
  if (patch.used) d.usedAt = now;
  put(db, d);
  return d;
}

export function deleteSavedDrill(db: DB, id: string, now = Date.now()) {
  const d = getSavedDrill(db, id);
  put(db, { id: d.id, name: "", path: "", desc: "", at: d.at, usedAt: now, deleted: true });
  return { deleted: true };
}
