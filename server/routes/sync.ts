// Routes mounted at /api/sync: cross-device sync through a private GitHub repo (docs/SYNC.md).
// The token is write-only here: status only says whether one is saved.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { resetSync, setSyncConfig, syncNow, syncStatus } from "../sync/engine.ts";
import { SyncError, type Transport } from "../sync/ops.ts";

const config = z.object({
  repo: z.string().max(200).optional(),
  token: z.string().max(500).optional(),
  deviceName: z.string().max(60).optional(),
});

// `transport` replaces GitHub (tests).
export function syncRoutes(db: DB, o: { transport?: () => Transport } = {}) {
  const app = new Hono();
  app.get("/status", (c) => c.json(syncStatus(db)));
  app.put("/config", async (c) => {
    const b = config.safeParse(await c.req.json());
    if (!b.success) return c.json({ error: "Invalid sync settings" }, 400);
    try { return c.json(setSyncConfig(db, b.data)); }
    catch (e) { if (e instanceof SyncError) return c.json({ error: e.message }, 400); throw e; }
  });
  app.post("/now", async (c) => c.json({ ...(await syncNow(db, { transport: o.transport?.() })), status: syncStatus(db) }));
  app.post("/reset", (c) => { resetSync(db); return c.json(syncStatus(db)); });
  return app;
}
