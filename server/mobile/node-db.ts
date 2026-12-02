// Phone stand-in for server/db.ts (the desktop's node:sqlite opener). Modules that import the
// shared helpers through it get the portable core; the worker opens the databases itself.
export * from "../core/db.ts";

export const DATA_DIR = "";
export const DB_PATH = "";
