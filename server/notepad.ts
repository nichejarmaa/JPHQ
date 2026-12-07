// The notepad: one free-text note shared by every device (a synced settings row, so the last save
// wins) and readable by AI assistants over MCP (get_notepad).
import type { DB } from "./core/db.ts";

export interface Notepad { text: string; at: number }

const KEY = "notepad";
export const NOTEPAD_MAX = 100_000;

export function getNotepad(db: DB): Notepad {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(KEY) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as Notepad) : { text: "", at: 0 };
}

export function saveNotepad(db: DB, text: string, now = Date.now()): Notepad {
  const current = getNotepad(db);
  if (current.text === text) return current;
  const note = { text, at: now };
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(KEY, JSON.stringify(note));
  return note;
}
