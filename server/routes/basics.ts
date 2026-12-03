// Routes mounted at /api/basics — particles, conjugation, numbers/counters/time drills.
// Every answer is checked here (never trusted from the client) and written to practice_log.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { PARTICLES, answerParticle, particleQuestion } from "../basics/particles.ts";
import { FORMS } from "../basics/conjugate.ts";
import { answerConjugation, conjugationQuestion } from "../basics/conjugation.ts";
import { NUMBER_CATEGORIES } from "../basics/numbers.ts";
import { NUMBER_MODES, answerNumbers, numbersQuestion } from "../basics/numbers-drill.ts";
import { practiceStats } from "../basics/log.ts";
import { KEIGO, KEIGO_KINDS, answerKeigo, keigoQuestion } from "../basics/keigo.ts";
import { reference } from "../basics/reference.ts";

const particle = z.enum(PARTICLES);
const form = z.enum(FORMS);
const group = z.enum(["ichidan", "godan", "irregular", "i-adj", "na-adj"]);
const category = z.enum(NUMBER_CATEGORIES);
const seed = z.coerce.number().int().min(0).max(2 ** 32 - 1).optional();
const list = <T extends z.ZodType<unknown, string>>(t: T) =>
  z.string().optional().transform((s) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : undefined)).pipe(z.array(t).max(40).optional());
const ms = z.number().int().min(0).max(3_600_000).optional();

export function basicsRoutes(db: DB) {
  const app = new Hono();
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof z.ZodError) return c.json({ error: "Invalid input", issues: err.issues }, 400);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  app.get("/stats", (c) => c.json(practiceStats(db, z.coerce.number().int().min(1).max(365).default(30).parse(c.req.query("days")))));
  app.get("/reference", (c) => c.json(reference(db)));

  // ----- Particles -----
  app.get("/particles/question", async (c) => {
    const q = z.object({ seed, p: list(particle), prefer: z.enum(["audio", "translation"]).optional() }).parse(c.req.query());
    return c.json(await particleQuestion(db, { seed: q.seed, particles: q.p, prefer: q.prefer }));
  });
  app.post("/particles/answer", async (c) => {
    const b = z.object({ sentenceId: z.number().int().positive(), index: z.number().int().min(0).max(500), choice: particle, ms }).parse(await c.req.json());
    return c.json(await answerParticle(db, b));
  });

  // ----- Conjugation -----
  app.get("/conjugation/question", (c) => {
    const q = z.object({
      seed, mode: z.enum(["type", "listen"]).default("type"), forms: list(form), groups: list(group),
      form: form.optional(), wordId: z.coerce.number().int().positive().optional(),
    }).parse(c.req.query());
    return c.json(conjugationQuestion(db, { seed: q.seed, mode: q.mode, forms: q.form ? [q.form] : q.forms, groups: q.groups, wordId: q.wordId }));
  });
  app.post("/conjugation/answer", async (c) => {
    const b = z.object({
      wordId: z.number().int().positive(), form, mode: z.enum(["type", "listen"]).default("type"), answer: z.string().max(200), ms,
    }).parse(await c.req.json());
    return c.json(answerConjugation(db, b));
  });

  // ----- Keigo -----
  app.get("/keigo/question", (c) => {
    const q = z.object({ seed, mode: z.enum(["form", "context"]).default("context"), kinds: list(z.enum(KEIGO_KINDS)) }).parse(c.req.query());
    return c.json(keigoQuestion({ seed: q.seed, mode: q.mode, kinds: q.kinds }));
  });
  app.post("/keigo/answer", async (c) => {
    const b = z.object({
      index: z.number().int().min(0).max(KEIGO.length - 1), kind: z.enum(KEIGO_KINDS), mode: z.enum(["form", "context"]), answer: z.string().max(100), ms,
    }).parse(await c.req.json());
    return c.json(answerKeigo(db, b));
  });

  // ----- Numbers, dates, time, counters -----
  app.get("/numbers/question", (c) => {
    const q = z.object({ seed, mode: z.enum(NUMBER_MODES).default("read"), cats: list(category), category: category.optional() }).parse(c.req.query());
    return c.json(numbersQuestion({ seed: q.seed, mode: q.mode, categories: q.category ? [q.category] : q.cats }));
  });
  app.post("/numbers/answer", async (c) => {
    const b = z.object({
      item: z.object({ category, n: z.number().int().min(0).max(99_999_999), m: z.number().int().min(0).max(59).optional() }),
      mode: z.enum(NUMBER_MODES), answer: z.string().max(100), ms,
    }).parse(await c.req.json());
    return c.json(answerNumbers(db, b));
  });

  return app;
}
