// Routes mounted at /api/progress — progress over time, FSRS optimisation, rescheduling.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { HttpError, refreshScheduler } from "../srs.ts";
import { progress, rescheduleCard, resetCard } from "../progress.ts";
import { fsrsStatus, optimize, resetParams } from "../optimizer.ts";

export function progressRoutes(db: DB) {
  const app = new Hono();
  // Load the learner's personal FSRS weights (if any) into the scheduler at start-up.
  refreshScheduler(db).catch((e) => console.error(e));

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof z.ZodError) return c.json({ error: "Invalid input", issues: err.issues }, 400);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  app.get("/", (c) => c.json(progress(db, Number(c.req.query("days") ?? 90) || 90)));

  app.get("/fsrs", (c) => c.json(fsrsStatus(db)));
  app.post("/optimize", async (c) => c.json(await optimize(db)));
  app.post("/fsrs/reset", async (c) => c.json(await resetParams(db)));

  const id = (s: string) => z.coerce.number().int().positive().parse(s);
  app.post("/cards/:id/reschedule", async (c) => {
    const b = z.object({ dueAt: z.number().int() }).parse(await c.req.json());
    return c.json(rescheduleCard(db, id(c.req.param("id")), b.dueAt));
  });
  app.post("/cards/:id/reset", (c) => c.json(resetCard(db, id(c.req.param("id")))));

  return app;
}
