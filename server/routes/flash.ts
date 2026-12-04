// Routes mounted at /api/flash — the flash reading drill: a deck of items and the answer log.
import { Hono } from "hono";
import { z } from "zod";
import type { DB } from "../core/db.ts";
import { FLASH_TYPES, flashDeck } from "../flash.ts";

const entry = z.object({
  key: z.string().min(1).max(40),
  correct: z.boolean(),
  answer: z.string().max(64).optional(),
  expected: z.string().max(64).optional(),
  ms: z.number().int().min(0).max(600_000).optional(),
});

export function flashRoutes(db: DB) {
  const app = new Hono();

  // ?types=kana,kanji,word&pool=studied|level&level=5&script=hiragana|katakana|both&length=3&count=20
  app.get("/deck", (c) => {
    const q = c.req.query();
    const types = (q.types ?? "kana").split(",").filter((t): t is (typeof FLASH_TYPES)[number] => (FLASH_TYPES as readonly string[]).includes(t));
    return c.json(flashDeck(db, {
      types,
      pool: q.pool === "studied" ? "studied" : "level",
      level: Number(q.level) || undefined,
      script: z.enum(["hiragana", "katakana", "both"]).catch("hiragana").parse(q.script),
      length: Number(q.length) || undefined,
      count: Number(q.count) || undefined,
    }));
  });

  // One answer. key carries the type ("kana:あいう", "kanji:食", "word:1358280").
  app.post("/log", async (c) => {
    const e = entry.parse(await c.req.json());
    db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES ('flash',?,?,?,?,?,?)`)
      .run(e.key, e.correct ? 1 : 0, e.answer ?? null, e.expected ?? null, e.ms ?? null, Date.now());
    return c.json({ ok: true });
  });

  return app;
}
