// Routes mounted at /api/kana — kana charts, kana study items, katakana word reading.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { heardWords } from "../kanaListen.ts";
import { exampleWords, kanaProgress, kanaWords, logPractice, studyKana } from "../kana.ts";

const entry = z.object({
  drill: z.enum(["kana", "kana_word"]),
  key: z.string().min(1).max(32),
  correct: z.boolean(),
  answer: z.string().max(64).optional(),
  expected: z.string().max(64).optional(),
  ms: z.number().int().min(0).max(600_000).optional(),
  at: z.number().int().positive().optional(),
});

export function kanaRoutes(db: DB) {
  const app = new Hono();

  // Per-kana mastery (kana_reading / kana_listening) and drill accuracy over the last 30 days.
  app.get("/progress", (c) => c.json(kanaProgress(db)));

  // Start studying kana: one item per kana with reading + listening cards.
  app.post("/study", async (c) => {
    const b = z.object({ kana: z.array(z.string().min(1).max(2)).min(1).max(300) }).parse(await c.req.json());
    return c.json(studyKana(db, b.kana));
  });

  // Common words that start with / contain a kana (chart detail, review answers).
  app.get("/examples", (c) => {
    const kana = c.req.query("kana") ?? "";
    return c.json(exampleWords(db, kana, Math.min(Number(c.req.query("limit") ?? 3) || 3, 10)));
  });

  // Recorded words for a kana's listening card, best first; none = the synthetic voice.
  app.get("/heard", (c) => c.json(heardWords(db, c.req.query("kana") ?? "")));

  // Real words written in one script, for the word-reading drills.
  app.get("/words", (c) => {
    const script = z.enum(["hiragana", "katakana"]).parse(c.req.query("script") ?? "katakana");
    return c.json(kanaWords(db, { script, level: Number(c.req.query("level")) || undefined, limit: Number(c.req.query("limit") ?? 20) || 20 }));
  });

  // Drill answers (not SRS): {entries: [...]} or a single entry.
  app.post("/log", async (c) => {
    const body = await c.req.json();
    const list = z.array(entry).max(500).parse(Array.isArray(body?.entries) ? body.entries : [body]);
    return c.json(logPractice(db, list));
  });

  return app;
}
