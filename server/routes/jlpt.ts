// Routes mounted at /api/jlpt: JLPT-style practice tests and readiness.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { SECTIONS, SECTION_INFO, DISCLAIMER, OFFICIAL_SAMPLES, createTest, getTest, answerQuestion, finishTest, history, readiness } from "../jlpt.ts";

const level = z.coerce.number().int().min(1).max(5);
const testId = (s: string) => z.coerce.number().int().positive().parse(s);

export function jlptRoutes(db: DB) {
  const app = new Hono();

  app.get("/sections", (c) => c.json({ sections: SECTIONS.map((s) => ({ id: s, ...SECTION_INFO[s] })), disclaimer: DISCLAIMER, officialSamples: OFFICIAL_SAMPLES }));

  app.post("/tests", async (c) => {
    const b = z.object({
      level,
      sections: z.array(z.enum(SECTIONS)).min(1),
      count: z.number().int().min(1).max(100),
      timeLimit: z.number().int().min(30).max(4 * 3600).nullable().optional(),   // seconds
      seed: z.number().int().min(0).max(2 ** 31).optional(),
      weakFirst: z.boolean().optional(),
    }).parse(await c.req.json());
    return c.json(createTest(db, b), 201);
  });

  app.get("/tests/:id", (c) => c.json(getTest(db, testId(c.req.param("id")))));

  app.post("/tests/:id/answer", async (c) => {
    const b = z.object({ questionId: z.string().min(1).max(16), choice: z.number().int().min(0).max(3), ms: z.number().min(0).max(3_600_000).optional() })
      .parse(await c.req.json());
    return c.json(answerQuestion(db, testId(c.req.param("id")), b));
  });

  app.post("/tests/:id/finish", (c) => c.json(finishTest(db, testId(c.req.param("id")))));

  app.get("/history", (c) => c.json(history(db, z.coerce.number().int().min(1).max(200).catch(50).parse(c.req.query("limit")))));

  app.get("/readiness", (c) => c.json(readiness(db, level.parse(c.req.query("level") ?? 5))));

  return app;
}
