// The learner's own dictionaries in Yomitan format (a zip with index.json + term_bank_*.json).
// Imported into the local database for personal use and never redistributed: licences of
// dictionaries a user brings (Jitendex, monolingual dictionaries...) vary.
import { Hono } from "hono";
import { unzipSync, strFromU8 } from "fflate";
import { tx, json, type DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";

interface Index { title: string; revision?: string; format?: number; version?: number; author?: string; attribution?: string; url?: string; sourceLanguage?: string; targetLanguage?: string }

export function userdictRoutes(db: DB) {
  const app = new Hono();
  app.get("/", (c) => c.json(listDictionaries(db)));
  // Body: the raw .zip file (Content-Type: application/zip).
  app.post("/import", async (c) => {
    const buf = new Uint8Array(await c.req.arrayBuffer());
    if (!buf.length) throw new HttpError(400, "Send the dictionary .zip as the request body");
    return c.json(importYomitanZip(db, buf));
  });
  app.patch("/:id", async (c) => {
    const b = await c.req.json<{ enabled?: boolean }>();
    db.prepare(`UPDATE user_dictionaries SET enabled = ? WHERE id = ?`).run(b.enabled ? 1 : 0, Number(c.req.param("id")));
    return c.json({ ok: true });
  });
  app.delete("/:id", (c) => {
    db.prepare(`DELETE FROM user_dictionaries WHERE id = ?`).run(Number(c.req.param("id")));
    return c.json({ ok: true });
  });
  app.get("/lookup", (c) => c.json(lookupUserDicts(db, c.req.query("term") ?? "", c.req.query("reading"))));
  return app;
}

export function listDictionaries(db: DB) {
  return db.prepare(
    `SELECT d.*, (SELECT count(*) FROM user_dict_terms t WHERE t.dict_id = d.id) terms FROM user_dictionaries d ORDER BY d.id`,
  ).all();
}

export function importYomitanZip(db: DB, zip: Uint8Array) {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(zip); } catch { throw new HttpError(400, "Not a valid zip file"); }
  const indexFile = files["index.json"];
  if (!indexFile) throw new HttpError(400, "No index.json: this doesn't look like a Yomitan dictionary");
  const index = JSON.parse(strFromU8(indexFile)) as Index;
  if (!index.title) throw new HttpError(400, "index.json has no title");
  const banks = Object.keys(files).filter((f) => /^term_bank_\d+\.json$/.test(f)).sort((a, b) => num(a) - num(b));
  if (!banks.length) throw new HttpError(400, "This dictionary has no term banks (frequency/kanji-only dictionaries aren't supported yet)");

  return tx(db, () => {
    const prev = db.prepare(`SELECT id FROM user_dictionaries WHERE title = ?`).get(index.title) as { id: number } | undefined;
    if (prev) db.prepare(`DELETE FROM user_dictionaries WHERE id = ?`).run(prev.id); // re-import replaces
    const { lastInsertRowid } = db.prepare(
      `INSERT INTO user_dictionaries (title, revision, format, author, attribution, url, source_language, target_language, imported_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(index.title, index.revision ?? null, index.format ?? index.version ?? null, index.author ?? null, index.attribution ?? null,
      index.url ?? null, index.sourceLanguage ?? null, index.targetLanguage ?? null, Date.now());
    const id = Number(lastInsertRowid);
    const ins = db.prepare(`INSERT INTO user_dict_terms (dict_id, term, reading, definitions, score, sequence) VALUES (?,?,?,?,?,?)`);
    let terms = 0;
    for (const bank of banks) {
      // Format 3 rows: [term, reading, defTags, rules, score, definitions[], sequence, termTags]
      for (const row of JSON.parse(strFromU8(files[bank])) as unknown[][]) {
        const defs = (row[5] as unknown[] ?? []).map((x) => definitionText(x).trim()).filter(Boolean);
        if (!defs.length) continue;
        ins.run(id, String(row[0]), row[1] ? String(row[1]) : null, JSON.stringify(defs), Number(row[4]) || 0, Number(row[6]) || null);
        terms++;
      }
    }
    return { id, title: index.title, terms };
  });
}

const num = (f: string) => Number(f.match(/\d+/)![0]);

// Yomitan definitions are plain strings or structured content (nested nodes); flatten to text.
export function definitionText(d: unknown): string {
  if (typeof d === "string") return d.trim();
  if (Array.isArray(d)) return d.map(definitionText).join(""); // Japanese text: no spaces between parts
  if (d && typeof d === "object") {
    const o = d as { type?: string; text?: string; content?: unknown; tag?: string };
    if (o.type === "text") return o.text ?? "";
    if (o.type === "image" || o.tag === "img") return "";
    if (o.type === "deinflection") return "";
    const inner = definitionText(o.content);
    return o.tag && ["li", "div", "p", "tr", "br"].includes(o.tag) ? `${inner}\n` : inner;
  }
  return "";
}

// Definitions of a word from one dictionary, as the word page and the lookup popup show them.
export interface Definitions {
  dictionary: string;
  dictionaryId: number | null; // null: built in (Wiktionary)
  language: string | null; // "ja…": shown as the Japanese definitions in the Japanese-first and immersion profiles
  reading: string | null;
  definitions: string[];
  credit?: string; // built-in sources: attribution, linked to `url`
  url?: string;
}

export function lookupUserDicts(db: DB, term: string, reading?: string): Definitions[] {
  if (!term) return [];
  const rows = db.prepare(
    `SELECT d.id, d.title, d.target_language lang, t.reading, t.definitions FROM user_dict_terms t JOIN user_dictionaries d ON d.id = t.dict_id
     WHERE d.enabled = 1 AND t.term = ? ${reading ? "AND (t.reading = ? OR t.reading IS NULL OR t.reading = '')" : ""}
     ORDER BY d.id, t.score DESC LIMIT 30`,
  ).all(...(reading ? [term, reading] : [term])) as { id: number; title: string; lang: string | null; reading: string | null; definitions: string }[];
  return rows.map((r) => ({ dictionary: r.title, dictionaryId: r.id, language: r.lang, reading: r.reading, definitions: json<string[]>(r.definitions) }));
}
