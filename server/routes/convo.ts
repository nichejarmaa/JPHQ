// Routes mounted at /api/convo — conversation cards (see server/convo.ts).
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { acceptCheck, addQuestion, deleteQuestion, dismissCheck, forgetAnswer, getConvo, listConvo, saveAnswer } from "../convo.ts";
import { HttpError } from "../srs.ts";

const ref = z.string().min(1).max(80);

export function convoRoutes(db: DB) {
  const app = new Hono();
  app.get("/", (c) => c.json(listConvo(db)));
  app.get("/q/:ref", (c) => {
    const v = getConvo(db, ref.parse(c.req.param("ref")));
    if (!v) throw new HttpError(404, "No such question");
    return c.json(v);
  });
  app.put("/answer", async (c) => {
    const b = z.object({ ref, answer: z.string().max(2000) }).parse(await c.req.json());
    return c.json(saveAnswer(db, b.ref, b.answer));
  });
  app.delete("/answer/:ref", (c) => c.json(forgetAnswer(db, ref.parse(c.req.param("ref")))));
  app.post("/questions", async (c) => {
    const b = z.object({ jp: z.string().max(1000), en: z.string().max(1000).optional() }).parse(await c.req.json());
    return c.json(addQuestion(db, b));
  });
  // Claude's check of an answer: use its correction, or put it away.
  app.post("/check/:ref/accept", (c) => c.json(acceptCheck(db, ref.parse(c.req.param("ref")))));
  app.delete("/check/:ref", (c) => c.json(dismissCheck(db, ref.parse(c.req.param("ref")))));
  app.delete("/questions/:ref", (c) => c.json(deleteQuestion(db, ref.parse(c.req.param("ref")))));
  return app;
}
