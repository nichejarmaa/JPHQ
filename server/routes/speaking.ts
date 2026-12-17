// Routes mounted at /api/speakdrills: the speaking drills (server/speaking.ts). Answers only go to
// practice_log; the review schedule is never touched.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { answerSay, logPitch, logShadow, pitchWords, shadowItems, speakWords } from "../speaking.ts";

const limit = z.coerce.number().int().min(1).max(60).optional();

export function speakingRoutes(db: DB) {
  const app = new Hono();
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof z.ZodError) return c.json({ error: "Invalid input", issues: err.issues }, 400);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  app.get("/words", (c) => c.json(speakWords(db, { limit: limit.parse(c.req.query("limit")) })));
  app.post("/say", async (c) => {
    const b = z.object({
      wordId: z.number().int().positive(), heard: z.array(z.string().max(200)).max(5), mode: z.enum(["ja", "en"]),
      log: z.boolean().default(true), ms: z.number().int().min(0).max(3_600_000).optional(),
    }).parse(await c.req.json());
    return c.json(await answerSay(db, b));
  });

  app.get("/shadow", async (c) => c.json(await shadowItems(db, { limit: limit.parse(c.req.query("limit")) })));
  app.post("/shadow", async (c) => {
    const b = z.object({
      kind: z.enum(["word", "sentence"]), id: z.number().int().positive(), ok: z.boolean(), score: z.number().int().min(0).max(100).nullable(),
    }).parse(await c.req.json());
    logShadow(db, b);
    return c.json({ ok: true });
  });

  app.get("/pitch", (c) => c.json(pitchWords(db, { limit: limit.parse(c.req.query("limit")), withoutPitch: c.req.query("withoutPitch") === "1" })));
  app.post("/pitch", async (c) => {
    const b = z.object({
      wordId: z.number().int().positive(), expected: z.array(z.number().int().min(0).max(30)).min(1).max(5),
      heardDrop: z.number().int().min(0).max(31), verdict: z.enum(["match", "close", "different"]),
    }).parse(await c.req.json());
    logPitch(db, b);
    return c.json({ ok: true });
  });
  return app;
}
