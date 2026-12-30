// Routes mounted at /api/exams: answers, finished mocks and deck words of the exam sections.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { addDeckWords, addedWords, EXAM_DRILLS, examProgress, examResults, logAnswers, saveResult } from "../exams.ts";

const exam = z.enum(["auto", "jft"]);
const qid = z.string().regex(/^[a-z0-9-]{1,40}$/i);
const count = z.number().int().min(0).max(200);
const answer = z.object({
  drill: z.enum(EXAM_DRILLS), key: qid, correct: z.boolean(), ms: z.number().int().min(0).max(3_600_000).optional(), at: z.number().int().positive().optional(),
});
const result = z.object({
  id: z.uuid(), exam, mock: z.number().int().min(1).max(20), seed: z.number().int().min(0), at: z.number().int().positive(), ms: z.number().int().min(0),
  parts: z.array(z.object({ key: qid, correct: count, total: count })).min(1).max(8), answers: z.record(qid, z.number().int().min(0).max(5)),
});

export function examRoutes(db: DB) {
  const app = new Hono();
  app.get("/progress/:exam", (c) => c.json(examProgress(db, exam.parse(c.req.param("exam")))));
  app.post("/log", async (c) => c.json(logAnswers(db, z.object({ answers: z.array(answer).min(1).max(100) }).parse(await c.req.json()).answers)));
  app.get("/results/:exam", (c) => c.json(examResults(db, exam.parse(c.req.param("exam")))));
  app.post("/results", async (c) => c.json(saveResult(db, result.parse(await c.req.json()))));
  app.get("/words", (c) => c.json(addedWords(db)));
  app.post("/words", async (c) => c.json(addDeckWords(db, z.object({ ids: z.array(qid).min(1).max(200) }).parse(await c.req.json()).ids)));
  return app;
}
