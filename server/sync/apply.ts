// Applies remote ops to the local learner database. Idempotent (applied op ids are recorded) and
// order-independent: unions for things that only grow, last-writer-wins registers for values,
// and card schedules recomputed from their full history (replay.ts). Runs with capture off, so
// nothing applied here is echoed back.
import { tx, json, type DB } from "../core/db.ts";
import { cardKey, cmpStamp, isLocalSetting, PHASE, type Op, type Stamp } from "./ops.ts";
import { newCardJson, rebuildCards } from "./replay.ts";
import { ITEM_KINDS, RETENTIONS } from "../../shared/model.ts";

export interface ApplyResult { applied: number; skipped: number; errors: string[]; touchedCards: number; fsrsChanged: boolean }

// Runs fn with change capture suppressed (inside one transaction).
export function withCaptureOff<T>(db: DB, fn: () => T): T {
  return tx(db, () => {
    db.prepare(`UPDATE sync_control SET applying = 1`).run();
    try { return fn(); } finally { db.prepare(`UPDATE sync_control SET applying = 0`).run(); }
  });
}

const str = (d: Record<string, unknown>, k: string) => {
  const v = d[k];
  if (typeof v !== "string") throw new Error(`${k} must be a string`);
  return v;
};
const num = (d: Record<string, unknown>, k: string) => {
  const v = d[k];
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${k} must be a number`);
  return v;
};
const optStr = (d: Record<string, unknown>, k: string) => (d[k] == null ? null : str(d, k));
const optNum = (d: Record<string, unknown>, k: string) => (d[k] == null ? null : num(d, k));
// A target retention the app doesn't offer is ignored (replayed with the default).
const retentionOf = (r: number | null) => (r != null && (RETENTIONS as readonly number[]).includes(r) ? r : null);

/**
 * `me`: this device's id (its unsent outbox ops count as its newest writes).
 * `join`: first sync of this device; the repo's values win over this device's unsent ones (so a
 * fresh install never overwrites real data with its defaults), and those unsent ops are dropped.
 */
export function applyOps(db: DB, ops: Op[], o: { me: string; join?: boolean; now?: number }): ApplyResult {
  const now = o.now ?? Date.now();
  const res: ApplyResult = { applied: 0, skipped: 0, errors: [], touchedCards: 0, fsrsChanged: false };
  const touched = new Set<number>();
  return withCaptureOff(db, () => {
    const isApplied = db.prepare(`SELECT 1 FROM sync_applied WHERE id = ?`);
    const markApplied = db.prepare(`INSERT OR IGNORE INTO sync_applied (id) VALUES (?)`);
    const seen = new Set<string>();
    const todo = ops.filter((op) => {
      if (op.device === o.me || seen.has(op.id) || isApplied.get(op.id)) return false;
      seen.add(op.id);
      return true;
    }).sort((a, b) => PHASE[a.type] - PHASE[b.type] || cmpStamp(a, b));

    const lwwGet = db.prepare(`SELECT at, device, seq FROM sync_lww WHERE reg = ?`);
    const lwwSet = db.prepare(`INSERT INTO sync_lww (reg, at, device, seq) VALUES (?,?,?,?)
      ON CONFLICT(reg) DO UPDATE SET at = excluded.at, device = excluded.device, seq = excluded.seq`);
    const pendingQ = db.prepare(`SELECT at, seq FROM sync_outbox WHERE reg = ? ORDER BY at DESC, seq DESC LIMIT 1`);
    const dropPending = db.prepare(`DELETE FROM sync_outbox WHERE reg = ?`);
    // Does this op beat everything this device knows about the register? If so, record it.
    const wins = (reg: string, s: Stamp) => {
      const cur = lwwGet.get(reg) as Stamp | undefined;
      if (cur && cmpStamp(s, cur) <= 0) return false;
      if (o.join) dropPending.run(reg);
      else {
        const p = pendingQ.get(reg) as { at: number; seq: number } | undefined;
        if (p && cmpStamp(s, { at: p.at, device: o.me, seq: p.seq }) <= 0) return false;
      }
      lwwSet.run(reg, s.at, s.device, s.seq);
      return true;
    };

    const itemQ = db.prepare(`SELECT id, created_at FROM items WHERE kind = ? AND ref = ?`);
    const cardQ = db.prepare(`SELECT c.id, c.created_at FROM cards c JOIN items i ON i.id = c.item_id WHERE i.kind = ? AND i.ref = ? AND c.dimension = ?`);
    const item = (d: Record<string, unknown>) => itemQ.get(str(d, "kind"), str(d, "ref")) as { id: number; created_at: number } | undefined;
    const card = (d: Record<string, unknown>) => cardQ.get(str(d, "kind"), str(d, "ref"), str(d, "dim")) as { id: number; created_at: number } | undefined;
    const keyOf = (d: Record<string, unknown>) => cardKey(str(d, "kind"), str(d, "ref"), str(d, "dim"));
    // A card's natural key also names it on devices that haven't seen it yet: create it (new) if its item exists.
    const ensureCard = (d: Record<string, unknown>, createdAt: number, status = "active") => {
      const found = card(d);
      if (found) {
        if (createdAt < found.created_at) {
          db.prepare(`UPDATE cards SET created_at = ? WHERE id = ?`).run(createdAt, found.id);
          touched.add(found.id);
        }
        return found.id;
      }
      const it = item(d);
      if (!it) return null;
      const id = Number(db.prepare(
        `INSERT INTO cards (item_id, dimension, status, state, due_at, fsrs, created_at, updated_at) VALUES (?,?,?,0,?,?,?,?)`,
      ).run(it.id, str(d, "dim"), status, createdAt, newCardJson(keyOf(d), createdAt), createdAt, now).lastInsertRowid);
      return id;
    };

    for (const op of todo) {
      const d = op.data;
      try {
        let ok = true;
        switch (op.type) {
          case "setting": {
            const key = str(d, "key");
            if (isLocalSetting(key)) { ok = false; break; }
            const value = str(d, "value");
            JSON.parse(value);
            if (wins(`setting:${key}`, op)) {
              db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
            }
            break;
          }
          case "fsrs.params": {
            const createdAt = num(d, "created_at");
            const weights = str(d, "weights");
            if (!Array.isArray(JSON.parse(weights))) throw new Error("weights must be a JSON array");
            if (!db.prepare(`SELECT 1 FROM fsrs_params WHERE created_at = ? AND weights = ?`).get(createdAt, weights)) {
              db.prepare(`INSERT INTO fsrs_params (weights, reviews, metrics, active, created_at) VALUES (?,?,?,0,?)`)
                .run(weights, num(d, "reviews"), optStr(d, "metrics"), createdAt);
              res.fsrsChanged = true;
            }
            break;
          }
          case "fsrs.active":
            if (wins("fsrs.active", op)) {
              db.prepare(`UPDATE fsrs_params SET active = CASE WHEN created_at IS ? THEN 1 ELSE 0 END`).run(optNum(d, "created_at"));
              res.fsrsChanged = true;
            }
            break;

          case "item.add": {
            const kind = str(d, "kind"), ref = str(d, "ref"), createdAt = num(d, "created_at");
            // An item kind this version doesn't know (from a newer app on another device) is skipped.
            if (!(ITEM_KINDS as readonly string[]).includes(kind)) { ok = false; break; }
            const existing = item(d);
            if (wins(`item:${kind}:${ref}`, op) && !existing) {
              db.prepare(`INSERT INTO items (kind, ref, notes, origin, created_at) VALUES (?,?,?,?,?)`)
                .run(kind, ref, optStr(d, "notes") ?? "", optStr(d, "origin") ?? "app", createdAt);
            } else if (existing && createdAt < existing.created_at) {
              db.prepare(`UPDATE items SET created_at = ? WHERE id = ?`).run(createdAt, existing.id);
            } else if (!existing) ok = false; // deleted later than this add
            break;
          }
          case "item.del":
            if (wins(`item:${str(d, "kind")}:${str(d, "ref")}`, op)) {
              db.prepare(`DELETE FROM items WHERE kind = ? AND ref = ?`).run(str(d, "kind"), str(d, "ref"));
            } else ok = false;
            break;
          case "item.notes":
            if (wins(`notes:${str(d, "kind")}:${str(d, "ref")}`, op)) {
              db.prepare(`UPDATE items SET notes = ? WHERE kind = ? AND ref = ?`).run(str(d, "notes"), str(d, "kind"), str(d, "ref"));
            }
            break;

          case "card.add": {
            const status = optStr(d, "status") ?? "active";
            if (!["active", "suspended", "known"].includes(status)) throw new Error(`bad status ${status}`);
            if (ensureCard(d, num(d, "created_at"), status) == null) ok = false;
            break;
          }
          case "card.status": {
            const status = str(d, "status");
            if (!["active", "suspended", "known"].includes(status)) throw new Error(`bad status ${status}`);
            if (wins(`status:${keyOf(d)}`, op)) {
              const c = card(d);
              if (c) db.prepare(`UPDATE cards SET status = ?, updated_at = ? WHERE id = ?`).run(status, op.at, c.id);
            }
            break;
          }
          case "card.base": {
            const key = keyOf(d), at = num(d, "at"), fsrs = str(d, "fsrs");
            if (typeof json<{ state?: unknown }>(fsrs)?.state !== "number") throw new Error("fsrs must be an FSRS card");
            const r = db.prepare(`INSERT INTO sync_card_base (card_key, at, fsrs) VALUES (?,?,?)
              ON CONFLICT(card_key) DO UPDATE SET at = excluded.at, fsrs = excluded.fsrs
              WHERE excluded.at > sync_card_base.at OR (excluded.at = sync_card_base.at AND excluded.fsrs > sync_card_base.fsrs)`).run(key, at, fsrs);
            const c = card(d);
            if (r.changes && c) touched.add(c.id);
            break;
          }
          case "card.reset":
          case "card.reschedule": {
            const at = num(d, "at");
            const type = op.type === "card.reset" ? "reset" : "reschedule";
            const due = type === "reschedule" ? num(d, "due") : null;
            const c = card(d);
            if (!c) { ok = false; break; }
            const r = db.prepare(`INSERT OR IGNORE INTO sync_card_events (card_key, at, type, due) VALUES (?,?,?,?)`).run(keyOf(d), at, type, due);
            if (r.changes) {
              // Also in this device's audit log, so progress charts show the reset here too.
              db.prepare(`INSERT INTO audit_log (at, actor, action, payload) VALUES (?, 'sync', ?, ?)`)
                .run(at, op.type, JSON.stringify(type === "reset" ? { cardId: c.id } : { cardId: c.id, to: due }));
              touched.add(c.id);
            }
            break;
          }
          case "review": {
            const id = str(d, "id");
            const mode = str(d, "mode");
            if (mode !== "scheduled" && mode !== "practice") throw new Error(`bad mode ${mode}`);
            const rating = num(d, "rating");
            if (![1, 2, 3, 4].includes(rating)) throw new Error(`bad rating ${rating}`);
            if (db.prepare(`SELECT 1 FROM review_logs WHERE id = ?`).get(id)) { ok = false; break; }
            const reviewedAt = num(d, "reviewed_at");
            const cardId = ensureCard(d, reviewedAt);
            if (cardId == null) { ok = false; break; } // its item was deleted
            db.prepare(
              `INSERT INTO review_logs (id, card_id, rating, reviewed_at, mode, duration_ms, state_before, stability_before,
                 stability_after, due_after, origin, created_at, params_at, retention) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            ).run(id, cardId, rating, reviewedAt, mode, optNum(d, "duration_ms"), optNum(d, "state_before"), optNum(d, "stability_before"),
              optNum(d, "stability_after"), optNum(d, "due_after"), optStr(d, "origin") ?? "app", optNum(d, "created_at") ?? reviewedAt, optNum(d, "params_at"),
              retentionOf(optNum(d, "retention")));
            if (mode === "scheduled") touched.add(cardId);
            break;
          }

          case "practice": {
            const v = [str(d, "drill"), str(d, "key"), num(d, "correct") ? 1 : 0, optStr(d, "answer"), optStr(d, "expected"), optNum(d, "ms"), num(d, "at")] as const;
            if (db.prepare(`SELECT 1 FROM practice_log WHERE drill = ? AND key = ? AND correct = ? AND answer IS ? AND at = ?`).get(v[0], v[1], v[2], v[3], v[6])) { ok = false; break; }
            db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES (?,?,?,?,?,?,?)`).run(...v);
            break;
          }

          case "mined.add": {
            const text = str(d, "text");
            const won = wins(`mined:${text}`, op);
            const existing = db.prepare(`SELECT id FROM mined_sentences WHERE text = ?`).get(text);
            if (existing) mergeMinedWords(db, text, str(d, "entry_ids"));
            else if (won) {
              db.prepare(`INSERT INTO mined_sentences (text, translation, source, source_url, context, entry_ids, origin, created_at) VALUES (?,?,?,?,?,?,?,?)`)
                .run(text, optStr(d, "translation"), optStr(d, "source"), optStr(d, "source_url"), optStr(d, "context"),
                  JSON.stringify(ids(str(d, "entry_ids"))), optStr(d, "origin") ?? "app", num(d, "created_at"));
            } else ok = false;
            break;
          }
          case "mined.words":
            mergeMinedWords(db, str(d, "text"), str(d, "entry_ids"));
            break;
          case "mined.del":
            if (wins(`mined:${str(d, "text")}`, op)) db.prepare(`DELETE FROM mined_sentences WHERE text = ?`).run(str(d, "text"));
            else ok = false;
            break;

          case "text.set": {
            const uid = str(d, "uid");
            if (!wins(`text:${uid}`, op)) { ok = false; break; }
            const v = [str(d, "title"), str(d, "body"), optStr(d, "source"), optStr(d, "source_url")] as const;
            const r = db.prepare(`UPDATE texts SET title = ?, body = ?, source = ?, source_url = ? WHERE uid = ?`).run(...v, uid);
            if (!r.changes) db.prepare(`INSERT INTO texts (title, body, source, source_url, created_at, uid) VALUES (?,?,?,?,?,?)`).run(...v, num(d, "created_at"), uid);
            break;
          }
          case "text.progress":
            if (wins(`textp:${str(d, "uid")}`, op)) {
              db.prepare(`UPDATE texts SET position = ?, finished_at = ?, last_read_at = ? WHERE uid = ?`)
                .run(num(d, "position"), optNum(d, "finished_at"), optNum(d, "last_read_at"), str(d, "uid"));
            }
            break;
          case "text.del":
            if (wins(`text:${str(d, "uid")}`, op)) db.prepare(`DELETE FROM texts WHERE uid = ?`).run(str(d, "uid"));
            else ok = false;
            break;

          case "template.set": {
            const name = str(d, "name");
            if (!wins(`template:${name}`, op)) { ok = false; break; }
            const v = [str(d, "weekdays"), str(d, "blocks"), num(d, "updated_at")] as const;
            const r = db.prepare(`UPDATE study_templates SET weekdays = ?, blocks = ?, updated_at = ? WHERE name = ?`).run(...v, name);
            if (!r.changes) db.prepare(`INSERT INTO study_templates (name, weekdays, blocks, updated_at) VALUES (?,?,?,?)`).run(name, ...v);
            break;
          }
          case "template.del":
            if (wins(`template:${str(d, "name")}`, op)) db.prepare(`DELETE FROM study_templates WHERE name = ?`).run(str(d, "name"));
            else ok = false;
            break;
          case "plan.set":
            if (wins(`plan:${str(d, "day")}`, op)) {
              db.prepare(`INSERT INTO study_plans (day, blocks, origin, updated_at) VALUES (?,?,?,?)
                ON CONFLICT(day) DO UPDATE SET blocks = excluded.blocks, origin = excluded.origin, updated_at = excluded.updated_at`)
                .run(str(d, "day"), str(d, "blocks"), optStr(d, "origin") ?? "app", num(d, "updated_at"));
            } else ok = false;
            break;
          case "plan.del":
            if (wins(`plan:${str(d, "day")}`, op)) db.prepare(`DELETE FROM study_plans WHERE day = ?`).run(str(d, "day"));
            else ok = false;
            break;

          case "inbox.add": {
            const uid = str(d, "uid");
            if (wins(`inbox:${uid}`, op) && !db.prepare(`SELECT 1 FROM lookup_inbox WHERE uid = ?`).get(uid)) {
              db.prepare(`INSERT INTO lookup_inbox (text, source, created_at, handled_at, uid) VALUES (?,?,?,?,?)`)
                .run(str(d, "text"), optStr(d, "source"), num(d, "created_at"), optNum(d, "handled_at"), uid);
            } else ok = false;
            break;
          }
          case "inbox.handled":
            if (wins(`inboxh:${str(d, "uid")}`, op)) {
              db.prepare(`UPDATE lookup_inbox SET handled_at = ? WHERE uid = ?`).run(optNum(d, "handled_at"), str(d, "uid"));
            }
            break;
          case "inbox.del":
            if (wins(`inbox:${str(d, "uid")}`, op)) db.prepare(`DELETE FROM lookup_inbox WHERE uid = ?`).run(str(d, "uid"));
            else ok = false;
            break;
        }
        if (ok) res.applied++; else res.skipped++;
      } catch (e) {
        res.errors.push(`${op.type} ${op.id}: ${(e as Error).message}`);
      }
      markApplied.run(op.id);
    }
    res.touchedCards = rebuildCards(db, touched, now);
    return res;
  });
}

function ids(text: string): number[] {
  const v = JSON.parse(text);
  if (!Array.isArray(v) || !v.every((x) => Number.isInteger(x))) throw new Error("entry_ids must be a JSON array of integers");
  return v;
}

// Words linked to a mined sentence only ever grow: union (the set converges; the display order may differ).
function mergeMinedWords(db: DB, text: string, entryIds: string) {
  const rows = db.prepare(`SELECT id, entry_ids FROM mined_sentences WHERE text = ?`).all(text) as { id: number; entry_ids: string }[];
  for (const r of rows) {
    const mine = ids(r.entry_ids);
    const merged = [...new Set([...mine, ...ids(entryIds)])];
    if (merged.length !== mine.length) db.prepare(`UPDATE mined_sentences SET entry_ids = ? WHERE id = ?`).run(JSON.stringify(merged), r.id);
  }
}
