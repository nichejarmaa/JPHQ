// The phone engine: the same API on SQLite compiled to WebAssembly (server/mobile/sqlite-adapter.ts).
// Runs the wasm build in Node with in-memory databases (the phone uses the OPFS pool instead).
import { describe, expect, it, beforeAll } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sqlite3InitModule, { type Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { wrapDb } from "../server/mobile/sqlite-adapter.ts";
import { migrateLearner, referenceSchema, tx, LEARNER_MIGRATIONS, type DB } from "../server/core/db.ts";
import { api } from "../server/api.ts";
import { fixtureDb, uid } from "./fixture.ts";

let sqlite3: Sqlite3Static;
beforeAll(async () => { sqlite3 = await sqlite3InitModule(); });

const memory = () => wrapDb(sqlite3, new sqlite3.oo1.DB(":memory:", "c"));

// The node fixture copied byte for byte into a wasm in-memory database.
function wasmFixture(): DB {
  const dir = mkdtempSync(join(tmpdir(), "jhq-wasm-"));
  const file = join(dir, "fixture.db");
  fixtureDb().prepare(`VACUUM INTO ?`).run(file);
  const bytes = new Uint8Array(readFileSync(file));
  rmSync(dir, { recursive: true, force: true });
  const raw = new sqlite3.oo1.DB(":memory:", "c");
  const p = sqlite3.wasm.allocFromTypedArray(bytes);
  const { capi } = sqlite3;
  const rc = capi.sqlite3_deserialize(raw, "main", p, bytes.length, bytes.length, capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE);
  if (rc) throw new Error(`deserialize failed: ${rc}`);
  raw.exec("PRAGMA foreign_keys = ON");
  return wrapDb(sqlite3, raw);
}

describe("wasm SQLite adapter", () => {
  it("matches node:sqlite statement semantics", () => {
    const db = memory();
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT, b INTEGER)");
    const ins = db.prepare("INSERT INTO t (a, b) VALUES (?, ?)");
    expect(ins.run("x", 1)).toEqual({ changes: 1, lastInsertRowid: 1 });
    expect(ins.run("y", null)).toEqual({ changes: 1, lastInsertRowid: 2 });
    expect(db.prepare("SELECT * FROM t WHERE id = ?").get(1)).toEqual({ id: 1, a: "x", b: 1 });
    expect(db.prepare("SELECT * FROM t WHERE id = ?").get(99)).toBeUndefined();
    expect(db.prepare("SELECT a FROM t ORDER BY id").all()).toEqual([{ a: "x" }, { a: "y" }]);
    expect(db.prepare("UPDATE t SET b = 5").run().changes).toBe(2);
    expect(db.prepare("SELECT count(*) n FROM t WHERE a IN (?, ?)").get("x", "z")).toEqual({ n: 1 });
  });

  it("tracks transactions and rolls back with tx()", () => {
    const db = memory();
    db.exec("CREATE TABLE t (v INTEGER)");
    expect(db.isTransaction).toBe(false);
    expect(() => tx(db, () => {
      expect(db.isTransaction).toBe(true);
      db.prepare("INSERT INTO t VALUES (1)").run();
      throw new Error("boom");
    })).toThrow("boom");
    expect(db.isTransaction).toBe(false);
    expect(db.prepare("SELECT count(*) n FROM t").get()).toEqual({ n: 0 });
  });

  it("re-prepares statements evicted from the cache", () => {
    const db = memory();
    const first = db.prepare("SELECT 1 AS one");
    for (let i = 0; i < 1000; i++) db.prepare(`SELECT ${i} AS v`).get();
    expect(first.get()).toEqual({ one: 1 });
  });

  it("runs the learner migrations and the reference schema, with FTS5 trigram and porter", () => {
    const db = memory();
    migrateLearner(db);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: LEARNER_MIGRATIONS.length });
    db.exec(referenceSchema("main"));
    db.prepare("INSERT INTO sentences (id, jp, en) VALUES (?, ?, ?)").run(1, "私は日本語を勉強しています。", "I study Japanese.");
    db.exec("INSERT INTO sentences_fts(sentences_fts) VALUES ('rebuild')");
    expect(db.prepare("SELECT rowid FROM sentences_fts WHERE sentences_fts MATCH ?").all('"日本語"')).toEqual([{ rowid: 1 }]);
    db.prepare("INSERT INTO dict_gloss_fts (gloss, entry_id) VALUES (?, ?)").run("volcanoes", 7);
    expect(db.prepare("SELECT entry_id FROM dict_gloss_fts WHERE dict_gloss_fts MATCH ?").get("volcano")).toEqual({ entry_id: 7 });
  });

  it("attaches a second database as ref", () => {
    const db = memory();
    db.exec(`ATTACH DATABASE ':memory:' AS ref; ${referenceSchema("ref")}`);
    db.prepare("INSERT INTO ref.ref_meta (key, value) VALUES ('built_at', 'x')").run();
    expect(db.prepare("SELECT value FROM ref_meta").get()).toEqual({ value: "x" });
  });
});

describe("the API on wasm SQLite", () => {
  const call = async (app: ReturnType<typeof api>, method: string, path: string, body?: unknown) => {
    const r = await app.request(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  it("adds a word, reviews it and searches the dictionary", async () => {
    const app = api(wasmFixture());
    expect((await call(app, "GET", "/dashboard")).status).toBe(200);
    const added = await call(app, "POST", "/items", { kind: "vocab", ref: "1193910" });
    expect(added.status).toBe(200);
    expect(added.json.addedKanji).toEqual(expect.arrayContaining(["火", "山"]));
    const q = await call(app, "GET", "/review/queue?limit=20");
    expect(q.json.cards.length).toBeGreaterThan(0);
    const card = q.json.cards[0];
    const rev = await call(app, "POST", "/review", { id: uid(), cardId: card.id, rating: 3, reviewedAt: Date.now() });
    expect(rev.json.results[0].ok).toBe(true);
    const s = await call(app, "GET", "/dict/search?q=volcano");
    expect(s.json.results?.[0]?.id ?? s.json[0]?.id).toBe(1193910);
    expect((await call(app, "GET", "/kanji/%E7%81%AB")).json.literal).toBe("火");
  });

  it("serves word recordings, and none from a reference file built before they existed", async () => {
    const db = wasmFixture();
    db.prepare(`INSERT INTO word_audio (entry_id, reading, audio_key, file, url, page, speaker, license, source, text) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(1193910, "かざん", "w42", "LL-Q5287 (jpn)-X-火山.wav", "https://upload.wikimedia.org/wikipedia/commons/a/ab/x.wav",
        "https://commons.wikimedia.org/wiki/File:x.wav", "X", "CC0", "lingualibre", "火山");
    const w = await call(api(db), "GET", "/words/1193910");
    expect(w.json.wordAudio).toMatchObject({ key: "w42", speaker: "X", license: "CC0", source: "lingualibre" });

    const old = wasmFixture();
    old.exec("DROP TABLE word_audio");
    const o = await call(api(old), "GET", "/words/1193910");
    expect(o.status).toBe(200);
    expect(o.json.wordAudio).toBeNull();
    expect((await call(api(old), "GET", "/audio/wanted")).json.words).toEqual([]);
  });

  it("serves Japanese definitions (Wiktionary), and none from a reference file built before them", async () => {
    const db = wasmFixture();
    db.prepare(`INSERT INTO wikt_ja (entry_id, reading, pos, page, glosses) VALUES (?,?,?,?,?)`)
      .run(1193910, "かざん", "名詞", "火山", JSON.stringify(["地下のマグマが噴出してできた山。"]));
    const w = await call(api(db), "GET", "/words/1193910");
    expect(w.json.userDefinitions).toEqual([expect.objectContaining({
      language: "ja", dictionaryId: null, definitions: ["地下のマグマが噴出してできた山。"], url: "https://ja.wiktionary.org/wiki/%E7%81%AB%E5%B1%B1",
    })]);

    const old = wasmFixture();
    old.exec("DROP TABLE wikt_ja");
    const o = await call(api(old), "GET", "/words/1193910");
    expect(o.status).toBe(200);
    expect(o.json.userDefinitions).toEqual([]);
  });
});
