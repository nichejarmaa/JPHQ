// Routes mounted at /api/kansai: the Kansai-ben track (server/kansai/). It writes only practice_log
// rows whose drill starts with "kansai" and its own setting; never items, cards or reviews.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { compareSpoken } from "../speech.ts";
import { KANSAI_GUIDE, KANSAI_MELODY, KANSAI_TALKS } from "../../shared/kansai.ts";
import { answer, dueCount, finishTalk, kansaiCard, overview, session, setNewPerDay, unitDetail } from "../kansai/track.ts";
import { check, KFORM_INFO, KFORMS, question } from "../kansai/convert.ts";

const id = z.string().min(1).max(60);
const ms = z.number().min(0).max(3_600_000).optional();
const heard = z.array(z.string().max(300)).min(1).max(5);

export function kansaiRoutes(db: DB) {
  const app = new Hono();
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof z.ZodError) return c.json({ error: "Invalid input", issues: err.issues }, 400);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  app.get("/", (c) => c.json(overview(db)));
  app.get("/due", (c) => c.json(dueCount(db)));
  app.get("/guide", (c) => c.json({ guide: KANSAI_GUIDE, melody: KANSAI_MELODY }));
  app.get("/unit/:id", (c) => c.json(unitDetail(db, id.parse(c.req.param("id")))));
  app.put("/settings", async (c) => {
    setNewPerDay(db, z.object({ newPerDay: z.number().int() }).parse(await c.req.json()).newPerDay);
    return c.json(overview(db));
  });

  app.get("/session", (c) => c.json(session(db, { unit: c.req.query("unit") || undefined, more: c.req.query("more") === "1" })));
  app.post("/answer", async (c) => {
    const b = z.object({
      key: id, ms, rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(), action: z.enum(["known", "forget", "undo"]).optional(),
    }).parse(await c.req.json());
    return c.json(answer(db, b));
  });
  // What you said against a phrase. Nothing is saved: you rate yourself.
  app.post("/hear", async (c) => {
    const b = z.object({ card: id.optional(), talk: id.optional(), line: z.number().int().min(0).max(50).optional(), heard }).parse(await c.req.json());
    const t = b.card ? kansaiCard(b.card) : KANSAI_TALKS.find((x) => x.id === b.talk)?.lines[b.line ?? -1];
    if (!t) throw new HttpError(404, "No such phrase");
    // Dialect trips up the tokenizer now and then, so the phrase's own kana counts as well.
    const [a, k] = [await compareSpoken(b.heard, t.k), await compareSpoken(b.heard, t.r)];
    return c.json(k.score > a.score ? k : a);
  });

  app.get("/convert/forms", (c) => c.json(KFORMS.map((f) => ({ id: f, ...KFORM_INFO[f] }))));
  app.get("/convert", (c) => {
    const forms = (c.req.query("forms") ?? "").split(",").filter((f): f is (typeof KFORMS)[number] => (KFORMS as readonly string[]).includes(f));
    return c.json(question(db, { forms, last: c.req.query("last") }));
  });
  app.post("/convert", async (c) => {
    const b = z.object({ word: id, form: id, answers: heard, ms, log: z.boolean().optional() }).parse(await c.req.json());
    return c.json(await check(db, b));
  });

  app.get("/talk/:id", (c) => {
    const t = KANSAI_TALKS.find((x) => x.id === c.req.param("id"));
    if (!t) throw new HttpError(404, "No such conversation");
    return c.json(t);
  });
  app.post("/talk/:id/done", (c) => { finishTalk(db, id.parse(c.req.param("id"))); return c.json({ ok: true }); });
  return app;
}
