// Phone version of server/vault.ts. The Markdown vault is a folder of notes on the PC (Obsidian),
// so it is exported and synced from the desktop app; the phone's notes reach it through sync.
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";

const DESKTOP_ONLY = "The Markdown vault is a folder on your PC: export and sync it from the desktop app. Notes you write on the phone reach it through sync.";

export function exportVault(_db: DB): never {
  throw new HttpError(501, DESKTOP_ONLY);
}
export function syncVault(_db: DB): never {
  throw new HttpError(501, DESKTOP_ONLY);
}
