// Routes mounted at /api/reader: tokenizing, the texts library (reading history), mined sentences
// and listening material. Logic lives in server/reader.ts.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import {
  analyze, listTexts, getText, addText, updateText, saveProgress, mineSentence, listMined, studyMinedWord,
  listeningSentences, readingOf,
} from "../reader.ts";
import { gradedText, listGraded, setRead } from "../graded.ts";

const id = (s: string) => z.coerce.number().int().positive().parse(s);
const MAX_BODY = 100_000;
const textFields = {
  title: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(MAX_BODY),
  source: z.string().trim().max(500).nullish(),
  source_url: z.string().trim().max(2000).url().nullish().or(z.literal("").transform(() => null)),
};

export function readerRoutes(db: DB) {
  const app = new Hono();

  app.post("/tokenize", async (c) => {
    const b = z.object({ text: z.string().max(20_000) }).parse(await c.req.json());
    return c.json(await analyze(db, b.text));
  });
  app.post("/reading", async (c) => {
    const b = z.object({ text: z.string().max(2000) }).parse(await c.req.json());
    return c.json({ reading: await readingOf(b.text) });
  });

  // ----- Built-in graded texts (server/graded.ts) -----
  app.get("/graded", (c) => c.json(listGraded(db, Number(c.req.query("level") ?? 5))));
  app.get("/graded/:id", async (c) => c.json(await gradedText(db, c.req.param("id"))));
  app.put("/graded/:id/read", async (c) => {
    const b = z.object({ read: z.boolean() }).parse(await c.req.json());
    return c.json(setRead(db, c.req.param("id"), b.read));
  });

  // ----- Texts library -----
  app.get("/texts", (c) => c.json(listTexts(db)));
  app.post("/texts", async (c) => {
    const b = z.object(textFields).parse(await c.req.json());
    return c.json({ id: addText(db, b) });
  });
  app.get("/texts/:id", async (c) => {
    const t = getText(db, id(c.req.param("id")));
    return c.json({ ...t, ...(await analyze(db, t.body)) });
  });
  app.patch("/texts/:id", async (c) => {
    const b = z.object(textFields).partial().parse(await c.req.json());
    const t = updateText(db, id(c.req.param("id")), b);
    return c.json({ ...t, body: undefined });
  });
  app.patch("/texts/:id/progress", async (c) => {
    const b = z.object({ position: z.number().int().min(0), finished: z.boolean().optional() }).parse(await c.req.json());
    return c.json(saveProgress(db, id(c.req.param("id")), b));
  });
  app.delete("/texts/:id", (c) => {
    db.prepare(`DELETE FROM texts WHERE id = ?`).run(id(c.req.param("id")));
    return c.json({ ok: true });
  });

  // ----- Mined sentences (from the reader, the inbox and Yomitan) -----
  app.post("/mine", async (c) => {
    const b = z.object({
      text: z.string().trim().min(1).max(2000),
      translation: z.string().max(2000).nullish(),
      source: z.string().max(500).nullish(),
      source_url: z.string().max(2000).nullish(),
      context: z.string().max(5000).nullish(),
      entryIds: z.array(z.number().int().positive()).max(50).default([]),
    }).parse(await c.req.json());
    return c.json(mineSentence(db, b));
  });
  app.get("/mined", (c) => c.json(listMined(db)));
  app.delete("/mined/:id", (c) => {
    db.prepare(`DELETE FROM mined_sentences WHERE id = ?`).run(id(c.req.param("id")));
    return c.json({ ok: true });
  });
  app.post("/mine/:id/study", async (c) => {
    const b = z.object({ entryId: z.number().int().positive() }).parse(await c.req.json());
    return c.json(studyMinedWord(db, id(c.req.param("id")), b.entryId));
  });

  // ----- Listening -----
  app.get("/listen/sentences", async (c) => c.json(await listeningSentences(db, {
    limit: Number(c.req.query("limit") ?? 20),
    entryId: Number(c.req.query("entryId")) || undefined,
    maxLength: Number(c.req.query("maxLength")) || undefined,
    recordedOnly: c.req.query("recorded") === "1",
  })));

  return app;
}
