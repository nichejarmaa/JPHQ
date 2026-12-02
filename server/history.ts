// Review history queries (read-only), shared by the MCP server and future API routes.
import type { DB } from "./core/db.ts";
import type { Dimension, ItemKind } from "../shared/model.ts";

export interface HistoryQuery {
  kind?: ItemKind;
  ref?: string;
  days?: number;
  limit?: number;
}

export interface HistoryRow {
  reviewedAt: string;
  kind: ItemKind;
  ref: string;
  dimension: Dimension;
  rating: number;
  mode: "scheduled" | "practice";
  durationMs: number | null;
  stabilityBefore: number | null;
  stabilityAfter: number | null;
  dueAfter: string | null;
  origin: string;
}

export function reviewHistory(db: DB, q: HistoryQuery = {}, now = Date.now()): HistoryRow[] {
  const where: string[] = ["r.reviewed_at >= ?"];
  const params: (string | number)[] = [now - (q.days ?? 30) * 86_400_000];
  if (q.kind) { where.push("i.kind = ?"); params.push(q.kind); }
  if (q.ref) { where.push("i.ref = ?"); params.push(q.ref); }
  const rows = db.prepare(
    `SELECT r.reviewed_at, i.kind, i.ref, c.dimension, r.rating, r.mode, r.duration_ms,
            r.stability_before, r.stability_after, r.due_after, r.origin
     FROM review_logs r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id
     WHERE ${where.join(" AND ")} ORDER BY r.reviewed_at DESC LIMIT ?`,
  ).all(...params, Math.min(q.limit ?? 100, 1000)) as Record<string, unknown>[];
  return rows.map((r) => ({
    reviewedAt: new Date(r.reviewed_at as number).toISOString(),
    kind: r.kind as ItemKind,
    ref: r.ref as string,
    dimension: r.dimension as Dimension,
    rating: r.rating as number,
    mode: r.mode as HistoryRow["mode"],
    durationMs: (r.duration_ms as number | null) ?? null,
    stabilityBefore: (r.stability_before as number | null) ?? null,
    stabilityAfter: (r.stability_after as number | null) ?? null,
    dueAfter: r.due_after == null ? null : new Date(r.due_after as number).toISOString(),
    origin: r.origin as string,
  }));
}
