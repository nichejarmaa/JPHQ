// Cards you write yourself, like Anki's Basic, "Basic (and reversed)" and Cloze notes.
//
// A basic card is one "note" item (ref = the card's id) with a front card and, if wanted, a reverse
// card. A cloze card is one "note" item per deletion number (ref = `${id}.${n}`), each with a cloze
// card, so every blank is scheduled on its own. The text lives in the item's notes field as JSON:
// that field already syncs between devices (item.add carries it, later edits go as item.notes), so
// no new kind of sync change is needed.
import { tx, json, type DB } from "./core/db.ts";
import { addItem, HttpError } from "./srs.ts";

export const MAX_TEXT = 4000;
const MAX_CLOZES = 20;

export type NoteContent =
  | { type: "basic"; front: string; back: string }
  | { type: "cloze"; text: string; extra: string; n: number };

// {{c1::answer}} or {{c1::answer::hint}}
const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;

export function clozeNumbers(text: string): number[] {
  return [...new Set([...text.matchAll(CLOZE)].map((m) => Number(m[1])))].filter((n) => n >= 1).sort((a, b) => a - b);
}

// The cloze text as parts: plain text, and the deletions (with whether each is the one asked).
export function clozeParts(text: string, n: number) {
  const out: ({ text: string } | { answer: string; hint: string | null; asked: boolean })[] = [];
  let last = 0;
  for (const m of text.matchAll(CLOZE)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ answer: m[2], hint: m[3] ?? null, asked: Number(m[1]) === n });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function noteContent(db: DB, ref: string): NoteContent | null {
  const row = db.prepare(`SELECT notes FROM items WHERE kind = 'note' AND ref = ?`).get(ref) as { notes: string } | undefined;
  if (!row) return null;
  try {
    const c = json<NoteContent>(row.notes);
    return c && (c.type === "basic" || c.type === "cloze") ? c : null;
  } catch {
    return null;
  }
}

// The note a card belongs to: "k3j9x2m1qa" for basic cards and "k3j9x2m1qa.2" for cloze deletion 2.
export const noteIdOf = (ref: string) => ref.split(".")[0];

export interface NoteInput { type: "basic" | "cloze"; front?: string; back?: string; reverse?: boolean; text?: string; extra?: string }

function check(input: NoteInput) {
  if (input.type === "basic") {
    const front = input.front?.trim() ?? "", back = input.back?.trim() ?? "";
    if (!front || !back) throw new HttpError(400, "A card needs both a front and a back.");
    if (front.length > MAX_TEXT || back.length > MAX_TEXT) throw new HttpError(400, `Keep each side under ${MAX_TEXT} characters.`);
    return { type: "basic" as const, front, back };
  }
  const text = input.text?.trim() ?? "", extra = input.extra?.trim() ?? "";
  if (text.length > MAX_TEXT || extra.length > MAX_TEXT) throw new HttpError(400, `Keep the text under ${MAX_TEXT} characters.`);
  const ns = clozeNumbers(text);
  if (!ns.length) throw new HttpError(400, "Mark at least one blank like {{c1::答え}}.");
  if (ns.length > MAX_CLOZES) throw new HttpError(400, `At most ${MAX_CLOZES} different blanks per card.`);
  return { type: "cloze" as const, text, extra, ns };
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");

function putItem(db: DB, ref: string, content: NoteContent, now: number) {
  const notes = JSON.stringify(content);
  // Insert with the text, so the item travels to other devices in one change.
  db.prepare(`INSERT INTO items (kind, ref, notes, origin, created_at) VALUES ('note', ?, ?, 'app', ?)
    ON CONFLICT(kind, ref) DO UPDATE SET notes = excluded.notes WHERE items.notes IS NOT excluded.notes`).run(ref, notes, now);
}

export function createNote(db: DB, input: NoteInput, now = Date.now()) {
  const v = check(input);
  const id = newId();
  tx(db, () => {
    if (v.type === "basic") {
      putItem(db, id, { type: "basic", front: v.front, back: v.back }, now);
      addItem(db, "note", id, { dimensions: input.reverse ? ["note_front", "note_back"] : ["note_front"], now });
    } else {
      for (const n of v.ns) {
        putItem(db, `${id}.${n}`, { type: "cloze", text: v.text, extra: v.extra, n }, now);
        addItem(db, "note", `${id}.${n}`, { dimensions: ["note_cloze"], now });
      }
    }
  });
  return getNote(db, id)!;
}

// Changes the text (schedules are kept). A cloze card gains or loses blanks as its numbers change;
// a basic card gains its reverse card, or has it suspended when turned off.
export function updateNote(db: DB, id: string, input: NoteInput, now = Date.now()) {
  const cur = getNote(db, id);
  if (!cur) throw new HttpError(404, "No such card");
  if (cur.type !== input.type) throw new HttpError(400, "A card can't change between basic and cloze; make a new one.");
  const v = check(input);
  tx(db, () => {
    if (v.type === "basic") {
      putItem(db, id, { type: "basic", front: v.front, back: v.back }, now);
      const back = db.prepare(`SELECT c.id, c.status FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = 'note' AND i.ref = ? AND c.dimension = 'note_back'`)
        .get(id) as { id: number; status: string } | undefined;
      if (input.reverse && !back) addItem(db, "note", id, { dimensions: ["note_back"], now });
      else if (back && (input.reverse ? back.status === "suspended" : back.status === "active")) {
        db.prepare(`UPDATE cards SET status = ?, updated_at = ? WHERE id = ?`).run(input.reverse ? "active" : "suspended", now, back.id);
      }
    } else {
      for (const n of cur.blanks.filter((b) => !v.ns.includes(b))) db.prepare(`DELETE FROM items WHERE kind = 'note' AND ref = ?`).run(`${id}.${n}`);
      for (const n of v.ns) {
        putItem(db, `${id}.${n}`, { type: "cloze", text: v.text, extra: v.extra, n }, now);
        addItem(db, "note", `${id}.${n}`, { dimensions: ["note_cloze"], now });
      }
    }
  });
  return getNote(db, id)!;
}

export function deleteNote(db: DB, id: string) {
  const r = db.prepare(`DELETE FROM items WHERE kind = 'note' AND (ref = ? OR ref LIKE ? || '.%')`).run(id, id);
  if (!r.changes) throw new HttpError(404, "No such card");
}

export function getNote(db: DB, id: string) {
  if (!/^[a-z0-9]{1,20}$/.test(id)) return null;
  const rows = db.prepare(`SELECT ref, notes, created_at FROM items WHERE kind = 'note' AND (ref = ? OR ref LIKE ? || '.%') ORDER BY ref`).all(id, id) as
    { ref: string; notes: string; created_at: number }[];
  const contents = rows.map((r) => noteContent(db, r.ref)).filter((c): c is NoteContent => c != null);
  const first = contents[0];
  if (!first) return null;
  if (first.type === "basic") {
    const reverse = !!db.prepare(`SELECT 1 FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = 'note' AND i.ref = ? AND c.dimension = 'note_back' AND c.status != 'suspended'`).get(id);
    return { id, type: "basic" as const, front: first.front, back: first.back, reverse, blanks: [] as number[], createdAt: rows[0].created_at };
  }
  return { id, type: "cloze" as const, text: first.text, extra: first.extra, reverse: false, blanks: contents.map((c) => (c as { n: number }).n).sort((a, b) => a - b), createdAt: rows[0].created_at };
}

// A one-line label for lists (the card browser, struggling cards).
export function noteLabel(c: NoteContent | null): string {
  if (!c) return "(card)";
  const s = c.type === "basic" ? c.front : c.text.replace(CLOZE, (_m, _n, a) => a);
  return s.replace(/\s+/g, " ").slice(0, 80);
}
export function noteGloss(c: NoteContent | null): string {
  if (!c) return "";
  if (c.type === "basic") return c.back.replace(/\s+/g, " ").slice(0, 80);
  const blank = clozeParts(c.text, c.n).flatMap((p) => ("asked" in p && p.asked ? [p.answer] : [])).join("・");
  return `Blank ${c.n}: ${blank}${c.extra ? ` · ${c.extra}` : ""}`.replace(/\s+/g, " ").slice(0, 80);
}
