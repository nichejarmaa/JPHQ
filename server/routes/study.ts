// Routes mounted at /api/study: templates, day plans, the session timer, stats and the Markdown vault.
// All logic lives in server/study.ts and server/vault.ts (shared with the MCP tools).
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import {
  SUBJECTS, adjustBlock, clearPlan, currentSession, deleteTemplate, editSessionBlocks, endSession, ensureExampleTemplate,
  finishBlock, getPlan, listTemplates, pauseSession, resumeSession, saveTemplate, scalePlan, setPlan, skipBlock,
  startSession, studyStats, today,
} from "../study.ts";
import { exportVault, syncVault } from "../vault.ts";

const subject = z.enum(SUBJECTS);
const block = z.object({
  id: z.string().max(80).optional(),
  subject,
  minutes: z.number().int().min(1).max(600),
  label: z.string().max(60).optional(),
  note: z.string().max(500).optional(),
});
const blocks = z.array(block).max(40);
const template = z.object({ name: z.string().max(60), weekdays: z.array(z.number().int().min(0).max(6)).max(7), blocks });

export function studyRoutes(db: DB) {
  const app = new Hono();
  ensureExampleTemplate(db);

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof z.ZodError) return c.json({ error: "Invalid input", issues: err.issues }, 400);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  // "today" is accepted wherever a day is expected.
  const day = (d: string) => (d === "today" ? today(db) : d);

  app.get("/today", (c) => c.json({ day: today(db) }));

  // ----- Templates -----
  app.get("/templates", (c) => c.json(listTemplates(db)));
  app.post("/templates", async (c) => c.json(saveTemplate(db, template.parse(await c.req.json()))));
  app.put("/templates/:id", async (c) => c.json(saveTemplate(db, { ...template.parse(await c.req.json()), id: Number(c.req.param("id")) })));
  app.delete("/templates/:id", (c) => { deleteTemplate(db, Number(c.req.param("id"))); return c.json({ ok: true }); });

  // ----- Day plans -----
  app.get("/plan/:day", (c) => c.json(getPlan(db, day(c.req.param("day")))));
  app.put("/plan/:day", async (c) => {
    const b = z.object({ blocks, origin: z.enum(["app", "mcp"]).optional() }).parse(await c.req.json());
    return c.json(setPlan(db, day(c.req.param("day")), b.blocks, b.origin));
  });
  app.delete("/plan/:day", (c) => c.json(clearPlan(db, day(c.req.param("day")))));
  app.post("/plan/:day/scale", async (c) => {
    const b = z.object({ totalMinutes: z.number().int().min(0).max(1440), prioritize: z.array(subject).optional(), origin: z.enum(["app", "mcp"]).optional() })
      .parse(await c.req.json());
    return c.json(scalePlan(db, day(c.req.param("day")), b.totalMinutes, b.prioritize, b.origin));
  });

  // ----- Session timer (state lives here, so a reload or another device picks it up) -----
  app.get("/session/current", (c) => c.json({ session: currentSession(db) }));
  app.post("/session/start", async (c) => {
    const b = z.object({ day: z.string().optional() }).parse(await c.req.json().catch(() => ({})));
    return c.json({ session: startSession(db, day(b.day ?? "today")) });
  });
  app.post("/session/pause", (c) => c.json({ session: pauseSession(db) }));
  app.post("/session/resume", (c) => c.json({ session: resumeSession(db) }));
  app.post("/session/skip", (c) => c.json({ session: skipBlock(db) }));
  app.post("/session/next", (c) => c.json({ session: finishBlock(db) }));
  app.post("/session/adjust", async (c) => {
    const b = z.object({ deltaMinutes: z.number().int().min(-120).max(120), blockId: z.string().optional() }).parse(await c.req.json());
    return c.json({ session: adjustBlock(db, b.deltaMinutes, b.blockId) });
  });
  app.put("/session/blocks", async (c) => {
    const b = z.object({ blocks }).parse(await c.req.json());
    return c.json({ session: editSessionBlocks(db, b.blocks) });
  });
  app.post("/session/end", (c) => c.json({ session: endSession(db) }));

  app.get("/stats", (c) => c.json(studyStats(db, Math.min(Math.max(Number(c.req.query("days") ?? 14) || 14, 1), 90))));

  // ----- Markdown vault (fixed location: JHQ_VAULT_DIR or data/vault; the CLI takes other paths) -----
  app.post("/vault/export", (c) => c.json(exportVault(db)));
  app.post("/vault/sync", (c) => c.json(syncVault(db)));

  return app;
}
