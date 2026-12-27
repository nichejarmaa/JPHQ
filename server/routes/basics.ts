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
import { SOUND_KINDS, answerSound, soundQuestion } from "../basics/sounds.ts";
import { answerLoan, loanQuestion } from "../basics/loanwords.ts";
import { answerVerbPair, verbPairQuestion } from "../basics/verbpairs.ts";
import { LOOKALIKE_MODES, answerLookalike, lookalikeQuestion } from "../basics/lookalike.ts";
import { answerUnscramble, unscrambleQuestion } from "../basics/unscramble.ts";
import { USAGE_LEVELS, answerUsage, usageQuestion } from "../basics/usage.ts";
import { WRITING_SOURCES, answerWriting, writingQuestion } from "../basics/writing.ts";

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

  // ----- Sound pairs -----
  app.get("/sounds/question", (c) => {
    const q = z.object({ seed, kinds: list(z.enum(SOUND_KINDS)) }).parse(c.req.query());
    return c.json(soundQuestion(db, { seed: q.seed, kinds: q.kinds }));
  });
  app.post("/sounds/answer", async (c) => {
    const id = z.number().int().positive();
    const b = z.object({ kind: z.enum(SOUND_KINDS), said: id, other: id, choice: id, ms }).parse(await c.req.json());
    return c.json(answerSound(db, b));
  });

  // ----- Loanwords -----
  app.get("/loanwords/question", (c) => {
    const q = z.object({ seed, level: z.coerce.number().int().min(1).max(5).optional(), mode: z.enum(["choose", "type"]).default("choose") }).parse(c.req.query());
    return c.json(loanQuestion(db, q));
  });
  app.post("/loanwords/answer", async (c) => {
    const b = z.object({ id: z.number().int().positive(), choice: z.number().int().positive().optional(), typed: z.string().max(100).optional(), ms }).parse(await c.req.json());
    return c.json(answerLoan(db, b));
  });

  // ----- Verb pairs (transitive / intransitive) -----
  app.get("/verbpairs/question", (c) => {
    const q = z.object({ seed, pairs: list(z.string().max(10)) }).parse(c.req.query());
    return c.json(verbPairQuestion(db, { seed: q.seed, pairs: q.pairs }));
  });
  app.post("/verbpairs/answer", async (c) => {
    const b = z.object({ sentenceId: z.number().int().positive(), pair: z.string().max(10), choice: z.string().max(30), ms }).parse(await c.req.json());
    return c.json(answerVerbPair(db, b));
  });

  // ----- Look-alike kanji -----
  const kanjiChar = z.string().min(1).max(2);
  app.get("/lookalike/question", (c) => {
    const q = z.object({ seed, mode: z.enum(LOOKALIKE_MODES).default("word"), k: list(kanjiChar) }).parse(c.req.query());
    return c.json(lookalikeQuestion(db, { seed: q.seed, mode: q.mode, kanji: q.k }));
  });
  app.post("/lookalike/answer", async (c) => {
    const b = z.object({
      mode: z.enum(LOOKALIKE_MODES), target: kanjiChar, choice: kanjiChar, options: z.array(kanjiChar).min(2).max(4),
      entryId: z.number().int().positive().optional(), ms,
    }).parse(await c.req.json());
    return c.json(answerLookalike(db, b));
  });

  // ----- Unscramble -----
  app.get("/unscramble/question", async (c) => {
    const q = z.object({ seed, size: z.enum(["short", "long"]).default("short") }).parse(c.req.query());
    return c.json(await unscrambleQuestion(db, q));
  });
  app.post("/unscramble/answer", async (c) => {
    const b = z.object({ sentenceId: z.number().int().positive(), order: z.array(z.string().max(60)).min(1).max(12), ms }).parse(await c.req.json());
    return c.json(await answerUnscramble(db, b));
  });

  // ----- Word choice (collocations, near-synonyms) and sound words -----
  const usageDrill = z.enum(["wordchoice", "soundword"]);
  app.get("/usage/:drill/question", async (c) => {
    const q = z.object({ seed, levels: list(z.enum(USAGE_LEVELS.map(String))), kinds: list(z.enum(["collocation", "synonym", "sound"])), k: list(z.string().max(40)) }).parse(c.req.query());
    return c.json(await usageQuestion(db, usageDrill.parse(c.req.param("drill")), { seed: q.seed, levels: q.levels?.map(Number), kinds: q.kinds, keys: q.k }));
  });
  app.post("/usage/:drill/answer", async (c) => {
    const b = z.object({ id: z.string().max(20), index: z.number().int().min(0).max(20), choice: z.string().max(40), ms }).parse(await c.req.json());
    return c.json(await answerUsage(db, usageDrill.parse(c.req.param("drill")), b));
  });

  // ----- Writing -----
  app.get("/writing/question", (c) => {
    const q = z.object({ seed, source: z.enum(WRITING_SOURCES).default("hiragana"), chars: list(kanjiChar) }).parse(c.req.query());
    return c.json(writingQuestion(db, q));
  });
  app.post("/writing/answer", async (c) => {
    const b = z.object({ char: kanjiChar, mistakes: z.number().int().min(0).max(200), ms }).parse(await c.req.json());
    return c.json(answerWriting(db, b));
  });

  return app;
}
