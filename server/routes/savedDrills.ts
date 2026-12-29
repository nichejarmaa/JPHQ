// Routes mounted at /api/drills — saved drills (see server/savedDrills.ts).
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { deleteSavedDrill, getSavedDrill, listSavedDrills, saveDrill, updateSavedDrill } from "../savedDrills.ts";

const item = z.object({
  type: z.enum(["kana", "kanji", "word"]),
  key: z.string().max(40),
  text: z.string().min(1).max(20),
  readings: z.array(z.string().max(30)).max(20),
  gloss: z.string().max(300).optional(),
});

export function savedDrillRoutes(db: DB) {
  const app = new Hono();
  app.get("/", (c) => c.json(listSavedDrills(db)));
  app.get("/:id", (c) => c.json(getSavedDrill(db, c.req.param("id"))));
  app.post("/", async (c) => {
    const b = z.object({ name: z.string().max(200), path: z.string().max(2000), desc: z.string().max(500).optional(), items: z.array(item).max(100).optional() })
      .parse(await c.req.json());
    return c.json(saveDrill(db, b));
  });
  app.patch("/:id", async (c) => {
    const b = z.object({ name: z.string().max(200).optional(), used: z.boolean().optional() }).parse(await c.req.json());
    return c.json(updateSavedDrill(db, c.req.param("id"), b));
  });
  app.delete("/:id", (c) => c.json(deleteSavedDrill(db, c.req.param("id"))));
  return app;
}
