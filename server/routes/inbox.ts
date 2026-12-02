// Lookup inbox: text captured outside the app (phone share sheet, OCR tools, clipboard bridges)
// lands here to be read and mined in the app.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";

export function inboxRoutes(db: DB) {
  const app = new Hono();
  app.get("/", (c) => c.json(listInbox(db, c.req.query("all") === "1")));
  app.post("/", async (c) => {
    const b = z.object({ text: z.string().trim().min(1).max(20000), source: z.string().max(500).optional() }).parse(await c.req.json());
    return c.json({ id: addToInbox(db, b.text, b.source ?? null) });
  });
  app.post("/:id/handled", (c) => {
    db.prepare(`UPDATE lookup_inbox SET handled_at = ? WHERE id = ?`).run(Date.now(), Number(c.req.param("id")));
    return c.json({ ok: true });
  });
  app.delete("/:id", (c) => {
    db.prepare(`DELETE FROM lookup_inbox WHERE id = ?`).run(Number(c.req.param("id")));
    return c.json({ ok: true });
  });
  return app;
}

export function addToInbox(db: DB, text: string, source: string | null) {
  // The same capture arriving twice in a row (OCR tools re-send on every frame) is stored once.
  const last = db.prepare(`SELECT id, text FROM lookup_inbox ORDER BY id DESC LIMIT 1`).get() as { id: number; text: string } | undefined;
  if (last?.text === text) return last.id;
  return Number(db.prepare(`INSERT INTO lookup_inbox (text, source, created_at) VALUES (?,?,?)`).run(text, source, Date.now()).lastInsertRowid);
}

export function listInbox(db: DB, all = false) {
  return db.prepare(`SELECT * FROM lookup_inbox ${all ? "" : "WHERE handled_at IS NULL"} ORDER BY id DESC LIMIT 200`).all() as
    { id: number; text: string; source: string | null; created_at: number; handled_at: number | null }[];
}
