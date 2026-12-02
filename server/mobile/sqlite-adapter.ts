// The core/db.ts DB interface on SQLite compiled to WebAssembly (@sqlite.org/sqlite-wasm, oo1 API),
// so the same engine that runs on node:sqlite on the desktop runs in the phone app's worker.
// Semantics match node:sqlite: positional parameters, rows as plain objects, get() → undefined
// when there is no row, run() → { changes, lastInsertRowid }.
import type { Database, PreparedStatement, Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import type { DB, Statement } from "../core/db.ts";

// Prepared statements live in wasm memory and must be finalized, while the engine calls
// db.prepare() freely (often per request). So statements are cached by SQL text and a Statement
// only holds the text: an evicted statement is simply prepared again on its next use.
const CACHE_SIZE = 400;

export function wrapDb(sqlite3: Sqlite3Static, raw: Database): DB {
  const { capi } = sqlite3;
  const cache = new Map<string, PreparedStatement>();

  const stmt = (sql: string) => {
    let s = cache.get(sql);
    if (s) {
      cache.delete(sql); // re-insert: Map order = least recently used first
    } else {
      s = raw.prepare(sql);
      if (cache.size >= CACHE_SIZE) {
        const [oldSql, old] = cache.entries().next().value!;
        cache.delete(oldSql);
        old.finalize();
      }
    }
    cache.set(sql, s);
    return s;
  };

  // node:sqlite has no "undefined" binding and treats booleans as an error; map both to something sane.
  const bindable = (v: unknown) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v);

  // Runs fn with the statement bound to params, then always resets it so it never holds a lock
  // (an unreset statement would block COMMIT, DETACH and VACUUM).
  function use<T>(sql: string, params: unknown[], fn: (s: PreparedStatement) => T): T {
    const s = stmt(sql);
    try {
      if (params.length) s.bind(params.map(bindable) as never);
      return fn(s);
    } finally {
      s.reset(true);
    }
  }

  const num = (v: number | bigint) => (typeof v === "bigint" && v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v);

  const prepare = (sql: string): Statement => ({
    all: (...params) => use(sql, params, (s) => {
      const rows: unknown[] = [];
      while (s.step()) rows.push(s.get({}));
      return rows;
    }),
    get: (...params) => use(sql, params, (s) => (s.step() ? s.get({}) : undefined)),
    run: (...params) => use(sql, params, (s) => {
      while (s.step()) { /* a statement that returns rows (e.g. a PRAGMA) still runs to completion */ }
      return { changes: num(capi.sqlite3_changes(raw)), lastInsertRowid: num(capi.sqlite3_last_insert_rowid(raw)) };
    }),
  });

  return {
    prepare,
    exec: (sql) => { raw.exec(sql); },
    get isTransaction() { return capi.sqlite3_get_autocommit(raw) === 0; },
    close: () => {
      for (const s of cache.values()) s.finalize();
      cache.clear();
      raw.close();
    },
    // Not part of DB: lets the worker drop cached statements before DETACH / swapping files.
    clearStatements: () => {
      for (const s of cache.values()) s.finalize();
      cache.clear();
    },
  } as DB & { clearStatements(): void };
}
