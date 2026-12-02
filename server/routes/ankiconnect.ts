// AnkiConnect-compatible endpoint, so Yomitan (and other AnkiConnect clients such as Kotobapop or
// Hoshi Reader) can save words straight into Japanese HQ. In Yomitan: Settings → Anki → AnkiConnect
// server address = http://127.0.0.1:8787/ankiconnect, deck "Japanese HQ", model "Japanese HQ",
// and map the fields below to Yomitan markers ({expression}, {reading}, {glossary}, {sentence}, ...).
//
// Protocol: POST {action, version, params, key?}. Version ≥ 5 answers {result, error}; older
// versions (Yomitan sends 2) get the bare result, or {error} on failure — like AnkiConnect itself.
import { Hono } from "hono";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { DATA_DIR, json, type DB } from "../db.ts";
import { studyWord } from "../learn.ts";
import { headword } from "../dict.ts";
import { itemCards } from "../srs.ts";
import type { JmdictWord } from "../../shared/model.ts";

export const DECK = "Japanese HQ";
export const MODEL = "Japanese HQ";
export const FIELDS = ["Expression", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Audio", "Source", "Notes"];
const MEDIA_DIR = join(DATA_DIR, "media");

// Browser requests must come from an extension or this machine; tools without an Origin (Python
// scripts like Kotobapop) are allowed. Stops an arbitrary website from adding words via your browser.
const ALLOWED_ORIGIN = /^(chrome-extension|moz-extension|safari-web-extension):\/\/|^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

interface Note {
  deckName?: string;
  modelName?: string;
  fields: Record<string, string>;
  tags?: string[];
  options?: { allowDuplicate?: boolean };
  audio?: { url?: string; filename?: string; data?: string; fields?: string[] }[];
}

const strip = (html: string | undefined) =>
  (html ?? "").replace(/<rt>.*?<\/rt>/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();

export function ankiConnectRoutes(db: DB, token?: string) {
  const app = new Hono();

  app.options("/", (c) => {
    const origin = c.req.header("origin");
    if (origin && !ALLOWED_ORIGIN.test(origin)) return c.body(null, 403);
    return c.body(null, 204, cors(origin));
  });

  app.post("/", async (c) => {
    const origin = c.req.header("origin");
    if (origin && !ALLOWED_ORIGIN.test(origin)) return c.json({ result: null, error: "Origin not allowed" }, 403);
    const req = await c.req.json<{ action: string; version?: number; params?: Record<string, unknown>; key?: string }>().catch(() => null);
    const version = req?.version ?? 4;
    const reply = (result: unknown, error: string | null = null) =>
      c.json(version >= 5 ? { result, error } : error ? { error } : (result as object), 200, cors(origin));
    if (!req?.action) return reply(null, "Missing action");
    if (token && req.key !== token && req.action !== "requestPermission") return reply(null, "valid api key must be provided");
    try {
      return reply(run(db, req.action, req.params ?? {}, token));
    } catch (e) {
      return reply(null, (e as Error).message);
    }
  });

  return app;
}

function cors(origin: string | undefined): Record<string, string> {
  return origin
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" }
    : {};
}

export function run(db: DB, action: string, p: Record<string, unknown>, token?: string): unknown {
  switch (action) {
    case "version": return 6;
    case "requestPermission": return { permission: "granted", requireApikey: !!token, version: 6 };
    case "apiReflect": return { scopes: ["actions"], actions: ACTIONS };
    case "deckNames": return [DECK];
    case "deckNamesAndIds": return { [DECK]: 1 };
    case "modelNames": return [MODEL];
    case "modelNamesAndIds": return { [MODEL]: 1 };
    case "modelFieldNames": return FIELDS;
    // Inner actions follow their own version: Yomitan sends none, so it expects bare results.
    case "multi": return (p.actions as { action: string; params?: Record<string, unknown>; version?: number }[]).map((a) => {
      const wrapped = (a.version ?? 4) >= 5;
      try { const result = run(db, a.action, a.params ?? {}, token); return wrapped ? { result, error: null } : result; }
      catch (e) { return wrapped ? { result: null, error: (e as Error).message } : { error: (e as Error).message }; }
    });
    case "canAddNotes": return (p.notes as Note[]).map((n) => check(db, n).canAdd);
    case "canAddNotesWithErrorDetail": return (p.notes as Note[]).map((n) => check(db, n));
    case "addNote": return addNote(db, p.note as Note);
    case "addNotes": return (p.notes as Note[]).map((n) => { try { return addNote(db, n); } catch { return null; } });
    case "storeMediaFile": return storeMedia(db, p as { filename: string; data?: string; url?: string; path?: string });
    case "findNotes": return findNotes(db, String(p.query ?? ""));
    case "findCards": return findNotes(db, String(p.query ?? "")).flatMap((id) => cardIds(db, id));
    case "notesInfo": return (p.notes as number[]).map((id) => noteInfo(db, id)).filter(Boolean);
    case "cardsInfo": return [];
    case "updateNoteFields": return updateNote(db, p.note as { id: number; fields: Record<string, string> });
    // Anki GUI / sync actions have no equivalent here: accept and do nothing.
    case "guiBrowse": case "guiEditNote": case "guiAddCards": case "sync": case "suspend": case "unsuspend":
    case "addTags": case "removeTags": case "createDeck": return null;
    default: throw new Error(`unsupported action: ${action}`);
  }
}

const ACTIONS = ["version", "requestPermission", "apiReflect", "deckNames", "deckNamesAndIds", "modelNames", "modelNamesAndIds",
  "modelFieldNames", "multi", "canAddNotes", "canAddNotesWithErrorDetail", "addNote", "addNotes", "storeMediaFile", "findNotes",
  "findCards", "notesInfo", "cardsInfo", "updateNoteFields", "guiBrowse", "guiEditNote", "sync"];

// Finds the JMdict entry for a Yomitan expression + reading: exact spelling, the reading must be
// one of the entry's readings when given, common entries first.
export function resolveEntry(db: DB, expression: string, reading: string): number | null {
  if (!expression) return null;
  const rows = db.prepare(
    `SELECT DISTINCT e.id, e.common, e.data FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
     WHERE f.text = ? ORDER BY e.common DESC, f.position LIMIT 20`,
  ).all(expression) as { id: number; common: number; data: string }[];
  const match = rows.find((r) => !reading || json<JmdictWord>(r.data).kana.some((k) => k.text === reading));
  return match?.id ?? null;
}

function noteWord(db: DB, n: Note) {
  const expression = strip(n.fields?.Expression);
  const reading = strip(n.fields?.Reading);
  return { expression, reading, id: resolveEntry(db, expression, reading) };
}

function check(db: DB, n: Note): { canAdd: boolean; error?: string } {
  const { expression, id } = noteWord(db, n);
  if (!expression) return { canAdd: false, error: "Expression field is empty" };
  if (!id) return { canAdd: false, error: `"${expression}" was not found in JMdict` };
  const dup = db.prepare(`SELECT 1 FROM items WHERE kind = 'vocab' AND ref = ?`).get(String(id));
  if (dup && !n.options?.allowDuplicate) return { canAdd: false, error: "cannot create note because it is a duplicate" };
  return { canAdd: true };
}

function addNote(db: DB, n: Note): number {
  const c = check(db, n);
  const { id } = noteWord(db, n);
  if (!id) throw new Error(c.error ?? "Word not found");
  const already = db.prepare(`SELECT id FROM items WHERE kind = 'vocab' AND ref = ?`).get(String(id)) as { id: number } | undefined;
  if (already && !n.options?.allowDuplicate) throw new Error("cannot create note because it is a duplicate");
  const itemId = already?.id ?? studyWord(db, id, { origin: "yomitan" }).itemId;
  const sentence = strip(n.fields.Sentence);
  const audio = (n.audio ?? []).map((a) => (a.data ? storeMedia(db, { filename: a.filename ?? "audio.mp3", data: a.data }) : null)).filter(Boolean);
  if (sentence) {
    db.prepare(
      `INSERT INTO mined_sentences (text, translation, source, source_url, context, entry_ids, origin, created_at) VALUES (?,?,?,?,?,?, 'yomitan', ?)`,
    ).run(sentence, strip(n.fields.SentenceTranslation) || null, strip(n.fields.Source) || null,
      /^https?:\/\//.test(strip(n.fields.Source)) ? strip(n.fields.Source) : null,
      JSON.stringify({ audio, tags: n.tags ?? [] }), JSON.stringify([id]), Date.now());
  }
  const notes = strip(n.fields.Notes);
  if (notes) db.prepare(`UPDATE items SET notes = CASE WHEN notes = '' THEN ? ELSE notes || char(10) || ? END WHERE id = ?`).run(notes, notes, itemId);
  db.prepare(`INSERT INTO audit_log (at, actor, action, payload) VALUES (?, 'ankiconnect', 'addNote', ?)`)
    .run(Date.now(), JSON.stringify({ entry: id, itemId, sentence: !!sentence }));
  return itemId;
}

// Stores media sent inline (base64). URL/path sources are recorded by name only: the server never
// fetches a URL or reads a path it was handed.
function storeMedia(db: DB, p: { filename: string; data?: string; url?: string; path?: string }) {
  const name = basename(p.filename).replace(/[^\w.\-]/g, "_");
  if (p.data) {
    mkdirSync(MEDIA_DIR, { recursive: true });
    writeFileSync(join(MEDIA_DIR, name), Buffer.from(p.data, "base64"));
  }
  db.prepare(`INSERT OR REPLACE INTO media (id, filename, mime, created_at) VALUES (?,?,?,?)`)
    .run(name, name, /\.(mp3|ogg|opus|m4a|wav)$/i.test(name) ? "audio" : null, Date.now());
  return name;
}

// Supports the query shapes Yomitan sends: optional "deck:..." , one or more "<field>:<value>"
// terms joined with "or", and an optional nid:1,2,3 filter.
export function findNotes(db: DB, query: string): number[] {
  const terms = [...query.matchAll(/"([a-z]+):([^"]*)"/gi)].filter((m) => m[1].toLowerCase() !== "deck").map((m) => strip(m[2]));
  const nid = query.match(/nid:([\d,]+)/)?.[1].split(",").map(Number);
  const out = new Set<number>();
  for (const t of terms) {
    if (!t) continue;
    const ids = (db.prepare(`SELECT DISTINCT entry_id FROM dict_forms WHERE text = ?`).all(t) as { entry_id: number }[]).map((r) => String(r.entry_id));
    if (!ids.length) continue;
    for (const r of db.prepare(`SELECT id FROM items WHERE kind = 'vocab' AND ref IN (${ids.map(() => "?").join(",")})`).all(...ids) as { id: number }[]) {
      if (!nid || nid.includes(r.id)) out.add(r.id);
    }
  }
  return [...out];
}

function cardIds(db: DB, itemId: number) {
  return (db.prepare(`SELECT id FROM cards WHERE item_id = ?`).all(itemId) as { id: number }[]).map((r) => r.id);
}

function noteInfo(db: DB, itemId: number) {
  const item = db.prepare(`SELECT * FROM items WHERE id = ? AND kind = 'vocab'`).get(itemId) as { ref: string; notes: string } | undefined;
  if (!item) return null;
  const e = db.prepare(`SELECT data FROM dict_entries WHERE id = ?`).get(Number(item.ref)) as { data: string } | undefined;
  const w = e ? json<JmdictWord>(e.data) : null;
  const value = (v: string, order: number) => ({ value: v, order });
  return {
    noteId: itemId, modelName: MODEL, tags: [],
    fields: {
      Expression: value(w ? headword(w) : "", 0), Reading: value(w?.kana[0]?.text ?? "", 1),
      Meaning: value(w ? w.sense.map((s) => s.gloss.map((g) => g.text).join("; ")).join(" / ") : "", 2),
      Sentence: value("", 3), SentenceTranslation: value("", 4), Audio: value("", 5), Source: value("", 6), Notes: value(item.notes, 7),
    },
    cards: itemCards(db, "vocab", item.ref).map((c) => c.id),
  };
}

function updateNote(db: DB, note: { id: number; fields: Record<string, string> }) {
  if (note?.fields?.Notes !== undefined) db.prepare(`UPDATE items SET notes = ? WHERE id = ? AND kind = 'vocab'`).run(strip(note.fields.Notes), note.id);
  return null;
}
