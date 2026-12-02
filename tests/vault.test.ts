import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, type DB } from "../server/db.ts";
import { addItem } from "../server/srs.ts";
import { exportVault, importVaultNotes, parseNotes, restoreBackup, syncVault } from "../server/vault.ts";
import { fixtureDb } from "./fixture.ts";

let db: DB;
let dir: string;
beforeEach(() => {
  db = fixtureDb();
  dir = mkdtempSync(join(tmpdir(), "jhq-vault-"));
  addItem(db, "vocab", "1193910");
  addItem(db, "kanji", "火");
  addItem(db, "kanji", "山");
  db.prepare(`UPDATE dict_entries SET jlpt = 3 WHERE id = 1193910`).run();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const VOCAB = "Vocabulary/火山 (1193910).md";
const read = (rel: string) => readFileSync(join(dir, rel), "utf8");
const notes = (kind: string, ref: string) => (db.prepare(`SELECT notes FROM items WHERE kind = ? AND ref = ?`).get(kind, ref) as { notes: string }).notes;
const editNotes = (rel: string, text: string) => writeFileSync(join(dir, rel), read(rel).replace(/## Notes[\s\S]*$/, `## Notes\n\n${text}\n`));

describe("vault export", () => {
  it("writes one note per studied item with frontmatter, links and folders", () => {
    db.prepare(`UPDATE items SET notes = 'Sounds like "kazan".' WHERE ref = '1193910'`).run();
    const r = exportVault(db, dir);
    expect(r.skipped).toEqual([]);
    const v = read(VOCAB);
    expect(v).toMatch(/^---\nid: \d+\nkind: vocab\nref: "1193910"\njlpt: N3\ntags: \["japanese-hq\/vocab", "jlpt\/n3"\]\nmastery:\n {2}vocab_meaning: new\n/);
    expect(v).toContain("updated: ");
    expect(v).toContain("# 火山 (かざん)");
    expect(v).toContain("volcano");
    expect(v).toContain("[[Kanji/火|火]]");
    expect(v.trimEnd().endsWith('## Notes\n\nSounds like "kazan".')).toBe(true);
    expect(read("Kanji/火.md")).toContain("[[Vocabulary/火山 (1193910)|火山]]");
    expect(read("JLPT/JLPT N3.md")).toContain("[[Vocabulary/火山 (1193910)|火山 かざん]]");
    expect(read("JLPT/JLPT N3.md")).toContain("[[Kanji/火|火]]");
    expect(read("Statistics/Statistics.md")).toContain("# Statistics");
    expect(read("Sources/jmdict.md")).toContain("CC BY-SA 4.0");
    expect(existsSync(join(dir, "Personal notes"))).toBe(true);
    expect(existsSync(join(dir, ".jhq-vault.json"))).toBe(true);
    expect(exportVault(db, dir).written).toBeLessThanOrEqual(1); // at most the Statistics timestamp changes
  });
});

describe("vault notes sync", () => {
  it("round-trips notes from the file into the app, never touching reviews", () => {
    exportVault(db, dir);
    const cardsBefore = JSON.stringify(db.prepare(`SELECT * FROM cards`).all());
    editNotes(VOCAB, "Mnemonic: fire mountain.\n\n- erupts");
    const r = syncVault(db, dir);
    expect(r.imported.updated).toEqual([{ kind: "vocab", ref: "1193910", file: VOCAB }]);
    expect(notes("vocab", "1193910")).toBe("Mnemonic: fire mountain.\n\n- erupts");
    expect(parseNotes(read(VOCAB))).toBe("Mnemonic: fire mountain.\n\n- erupts");
    expect(JSON.stringify(db.prepare(`SELECT * FROM cards`).all())).toBe(cardsBefore);
    // Running again changes nothing.
    expect(syncVault(db, dir).imported).toMatchObject({ updated: [], conflicts: [] });
  });

  it("app edits flow out on export; unedited files are not imported", () => {
    exportVault(db, dir);
    db.prepare(`UPDATE items SET notes = 'from the app' WHERE kind = 'kanji' AND ref = '火'`).run();
    const r = syncVault(db, dir);
    expect(r.imported.updated).toEqual([]);
    expect(parseNotes(read("Kanji/火.md"))).toBe("from the app");
  });

  it("keeps the app's note and writes a conflict file when both changed", () => {
    exportVault(db, dir);
    db.prepare(`UPDATE items SET notes = 'app version' WHERE kind = 'kanji' AND ref = '火'`).run();
    editNotes("Kanji/火.md", "file version");
    const r = syncVault(db, dir);
    expect(r.imported.conflicts).toEqual([{ kind: "kanji", ref: "火", file: "Kanji/火.md", conflictFile: "Kanji/火.conflict.md" }]);
    expect(notes("kanji", "火")).toBe("app version");
    expect(parseNotes(read("Kanji/火.conflict.md"))).toBe("file version");
    expect(parseNotes(read("Kanji/火.md"))).toBe("app version");
    expect(syncVault(db, dir).imported.conflicts).toEqual([]);
  });

  it("export alone never overwrites an edited note", () => {
    exportVault(db, dir);
    editNotes("Kanji/山.md", "mine");
    const r = exportVault(db, dir);
    expect(r.skipped.map((s) => s.file)).toEqual(["Kanji/山.md"]);
    expect(parseNotes(read("Kanji/山.md"))).toBe("mine");
  });

  it("leaves Personal notes alone, even ones that look like item notes", () => {
    exportVault(db, dir);
    mkdirSync(join(dir, "Personal notes"), { recursive: true });
    const mine = `---\nkind: kanji\nref: "火"\n---\n# my page\n\n## Notes\n\nhands off\n`;
    writeFileSync(join(dir, "Personal notes", "Fire.md"), mine);
    syncVault(db, dir);
    syncVault(db, dir);
    expect(read("Personal notes/Fire.md")).toBe(mine);
    expect(notes("kanji", "火")).toBe("");
  });

  it("removes untouched notes of items no longer studied", () => {
    exportVault(db, dir);
    db.prepare(`DELETE FROM items WHERE kind = 'kanji' AND ref = '山'`).run();
    expect(exportVault(db, dir).removed).toBe(1);
    expect(existsSync(join(dir, "Kanji/山.md"))).toBe(false);
  });

  it("skips notes for items that are not studied", () => {
    exportVault(db, dir);
    writeFileSync(join(dir, "Kanji/木.md"), `---\nkind: kanji\nref: "木"\n---\n## Notes\n\nx\n`);
    expect(importVaultNotes(db, dir).skipped).toEqual([{ file: "Kanji/木.md", reason: "not studying kanji 木" }]);
  });
});

describe("restoreBackup", () => {
  it("validates the file, saves the current database and refuses while it is open", () => {
    const live = join(dir, "live", "jhq.db");
    const a = openDb(live);
    addItem(a, "kanji", "火");
    a.close();
    const backupFile = join(dir, "backup.db");
    const b = openDb(backupFile);
    b.prepare(`VACUUM INTO ?`).run(join(dir, "backup2.db"));
    b.close();

    writeFileSync(join(dir, "junk.db"), "not a database");
    expect(() => restoreBackup(join(dir, "junk.db"), live)).toThrow(/Not a usable/);

    const r = restoreBackup(join(dir, "backup2.db"), live);
    expect(r.items).toBe(0);
    expect(r.savedAs && existsSync(r.savedAs)).toBeTruthy();

    const held = openDb(live);   // a running server keeps the -wal file
    held.exec(`CREATE TABLE IF NOT EXISTS t (x)`);
    try {
      expect(() => restoreBackup(join(dir, "backup2.db"), live)).toThrow(/-wal/);
    } finally { held.close(); }
  });
});
