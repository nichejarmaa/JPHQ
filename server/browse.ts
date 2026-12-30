// The card browser: every card, searchable and filterable, with bulk changes (like Anki's Browse).
import { json, type DB } from "./core/db.ts";
import { askedSql } from "./kanaAsked.ts";
import { itemLabels } from "./labels.ts";
import { buryCards, HttpError, sectionSql, setCardStatus } from "./srs.ts";
import { rescheduleCard, resetCard } from "./progress.ts";
import type { Dimension, ItemKind, Section } from "../shared/model.ts";

export const BROWSE_STATES = ["all", "due", "new", "learning", "review", "suspended", "buried", "known"] as const;
export const BROWSE_SORTS = ["due", "added", "lapses", "weakest", "text"] as const;

export interface BrowseOptions {
  q?: string;
  section?: Section;
  state?: (typeof BROWSE_STATES)[number];
  sort?: (typeof BROWSE_SORTS)[number];
  limit?: number;
  offset?: number;
  now?: number;
}

export function browseCards(db: DB, o: BrowseOptions = {}) {
  const now = o.now ?? Date.now();
  const sec = sectionSql(o.section);
  const filters = [askedSql(db, "c"), ...(sec.sql ? [sec.sql] : [])];
  const params: (string | number)[] = [...sec.params];
  switch (o.state ?? "all") {
    case "due": filters.push("c.status = 'active' AND c.state != 0 AND c.due_at <= ?"); params.push(now); break;
    case "new": filters.push("c.status = 'active' AND c.state = 0"); break;
    case "learning": filters.push("c.status = 'active' AND c.state IN (1, 3)"); break;
    case "review": filters.push("c.status = 'active' AND c.state = 2"); break;
    case "suspended": filters.push("c.status = 'suspended'"); break;
    case "known": filters.push("c.status = 'known'"); break;
    case "buried": filters.push("c.buried_until > ?"); params.push(now); break;
  }
  const rows = db.prepare(
    `SELECT c.id, c.dimension, c.status, c.state, c.due_at, c.buried_until, c.fsrs, c.created_at, i.kind, i.ref,
            count(r.id) reviews, coalesce(sum(r.rating = 1 AND r.state_before = 2), 0) lapses, max(r.reviewed_at) last
     FROM cards c JOIN items i ON i.id = c.item_id LEFT JOIN review_logs r ON r.card_id = c.id AND r.mode = 'scheduled'
     WHERE ${filters.join(" AND ")} GROUP BY c.id`,
  ).all(...params) as { id: number; dimension: Dimension; status: string; state: number; due_at: number; buried_until: number | null; fsrs: string;
    created_at: number; kind: ItemKind; ref: string; reviews: number; lapses: number; last: number | null }[];

  const labels = itemLabels(db, rows);
  const q = o.q?.trim().toLowerCase();
  let cards = rows.map((r) => {
    const f = json<{ stability: number; difficulty: number }>(r.fsrs);
    const label = labels.get(`${r.kind}:${r.ref}`) ?? { text: r.ref, reading: null, gloss: "", href: "/" };
    return {
      id: r.id, kind: r.kind, ref: r.ref, dimension: r.dimension, status: r.status, state: r.state,
      dueAt: r.state === 0 ? null : r.due_at, buriedUntil: r.buried_until && r.buried_until > now ? r.buried_until : null,
      stability: r.state === 0 ? null : f.stability, difficulty: r.state === 0 ? null : f.difficulty,
      reviews: r.reviews, lapses: r.lapses, lastReview: r.last, addedAt: r.created_at, ...label,
    };
  });
  if (q) cards = cards.filter((c) => [c.text, c.reading ?? "", c.gloss, c.ref].some((s) => s.toLowerCase().includes(q)));
  const sort = o.sort ?? "due";
  cards.sort((a, b) =>
    sort === "added" ? b.addedAt - a.addedAt || b.id - a.id
    : sort === "lapses" ? b.lapses - a.lapses || b.reviews - a.reviews
    : sort === "weakest" ? (a.stability ?? Infinity) - (b.stability ?? Infinity)
    : sort === "text" ? a.text.localeCompare(b.text, "ja")
    : (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || a.id - b.id);
  const offset = Math.max(0, o.offset ?? 0), limit = Math.min(Math.max(1, o.limit ?? 100), 500);
  return { total: cards.length, cards: cards.slice(offset, offset + limit), ids: cards.map((c) => c.id) };
}

export const BULK_ACTIONS = ["suspend", "unsuspend", "bury", "unbury", "forget", "due-now"] as const;

// One change to many cards. Cards it doesn't apply to (e.g. "due now" on a card never studied) are skipped.
export function bulkAction(db: DB, ids: number[], action: (typeof BULK_ACTIONS)[number], now = Date.now()) {
  if (action === "bury" || action === "unbury") {
    const r = buryCards(db, ids, action === "bury" ? undefined : null);
    return { changed: r.changed, skipped: ids.length - r.changed };
  }
  let changed = 0;
  for (const id of ids) {
    try {
      if (action === "suspend") setCardStatus(db, id, "suspended");
      else if (action === "unsuspend") setCardStatus(db, id, "active");
      else if (action === "forget") resetCard(db, id, now);
      else rescheduleCard(db, id, now, now);
      changed++;
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
    }
  }
  return { changed, skipped: ids.length - changed };
}
