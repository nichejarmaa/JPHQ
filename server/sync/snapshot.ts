// The first sync of a device enqueues its whole learner state as ops (replacing whatever the outbox
// held), then turns change capture on. Cards that have been reviewed also get a starting state
// ("card.base": the card's FSRS state as it is now), so history recorded before sync existed, with
// whatever weights were active back then, never has to be replayed.
import { tx, type DB } from "../core/db.ts";

const K = `i.kind || ':' || i.ref || ':' || c.dimension`;

export function enqueueSnapshot(db: DB, now = Date.now()) {
  return tx(db, () => {
    db.exec(`DELETE FROM sync_outbox`);
    const q = (sql: string, ...params: unknown[]) => db.prepare(`INSERT INTO sync_outbox (at, type, reg, data) ${sql}`).run(now, ...params);
    q(`SELECT ?, 'setting', 'setting:' || key, json_object('key', key, 'value', value) FROM settings WHERE key NOT LIKE 'sync.%' ORDER BY key`);
    q(`SELECT ?, 'fsrs.params', NULL, json_object('created_at', created_at, 'weights', weights, 'reviews', reviews, 'metrics', metrics) FROM fsrs_params ORDER BY id`);
    q(`SELECT ?, 'fsrs.active', 'fsrs.active', json_object('created_at', (SELECT created_at FROM fsrs_params WHERE active = 1 ORDER BY id DESC LIMIT 1))
       WHERE EXISTS (SELECT 1 FROM fsrs_params)`);
    q(`SELECT ?, 'item.add', 'item:' || kind || ':' || ref,
         json_object('kind', kind, 'ref', ref, 'notes', notes, 'origin', origin, 'created_at', created_at) FROM items ORDER BY id`);
    q(`SELECT ?, 'item.notes', 'notes:' || kind || ':' || ref, json_object('kind', kind, 'ref', ref, 'notes', notes) FROM items WHERE notes != '' ORDER BY id`);
    q(`SELECT ?, 'card.add', NULL, json_object('kind', i.kind, 'ref', i.ref, 'dim', c.dimension, 'status', c.status, 'created_at', c.created_at)
       FROM cards c JOIN items i ON i.id = c.item_id ORDER BY c.id`);
    q(`SELECT ?, 'card.status', 'status:' || ${K}, json_object('kind', i.kind, 'ref', i.ref, 'dim', c.dimension, 'status', c.status)
       FROM cards c JOIN items i ON i.id = c.item_id WHERE c.status != 'active' ORDER BY c.id`);
    // Starting states: everything up to `at` is folded in; replay continues from there.
    const studied = `FROM cards c JOIN items i ON i.id = c.item_id
       WHERE c.state != 0 OR EXISTS (SELECT 1 FROM review_logs r WHERE r.card_id = c.id AND r.mode = 'scheduled')`;
    // The last event folded into it: newest scheduled review or manual reset/reschedule.
    const at = `max(coalesce((SELECT max(reviewed_at) FROM review_logs r WHERE r.card_id = c.id AND r.mode = 'scheduled'), 0),
      coalesce((SELECT max(a.at) FROM audit_log a WHERE a.action IN ('card.reset', 'card.reschedule') AND json_extract(a.payload, '$.cardId') = c.id), 0))`;
    db.prepare(`INSERT INTO sync_card_base (card_key, at, fsrs) SELECT ${K}, ${at}, c.fsrs ${studied}
                ON CONFLICT(card_key) DO UPDATE SET at = excluded.at, fsrs = excluded.fsrs WHERE excluded.at >= sync_card_base.at`).run();
    q(`SELECT ?, 'card.base', NULL, json_object('kind', i.kind, 'ref', i.ref, 'dim', c.dimension, 'at', b.at, 'fsrs', b.fsrs)
       FROM cards c JOIN items i ON i.id = c.item_id JOIN sync_card_base b ON b.card_key = ${K} ORDER BY c.id`);
    q(`SELECT ?, 'review', NULL, json_object('id', r.id, 'kind', i.kind, 'ref', i.ref, 'dim', c.dimension, 'rating', r.rating,
         'reviewed_at', r.reviewed_at, 'mode', r.mode, 'duration_ms', r.duration_ms, 'state_before', r.state_before,
         'stability_before', r.stability_before, 'stability_after', r.stability_after, 'due_after', r.due_after, 'origin', r.origin,
         'created_at', r.created_at, 'params_at', r.params_at, 'retention', r.retention)
       FROM review_logs r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id ORDER BY r.reviewed_at, r.id`);
    q(`SELECT ?, 'practice', NULL, json_object('drill', drill, 'key', key, 'correct', correct, 'answer', answer, 'expected', expected, 'ms', ms, 'at', at)
       FROM practice_log ORDER BY at, id`);
    q(`SELECT ?, 'mined.add', 'mined:' || text, json_object('text', text, 'translation', translation, 'source', source, 'source_url', source_url,
         'context', context, 'entry_ids', entry_ids, 'origin', origin, 'created_at', created_at) FROM mined_sentences ORDER BY id`);
    q(`SELECT ?, 'text.set', 'text:' || uid, json_object('uid', uid, 'title', title, 'body', body, 'source', source, 'source_url', source_url,
         'created_at', created_at) FROM texts ORDER BY id`);
    q(`SELECT ?, 'text.progress', 'textp:' || uid, json_object('uid', uid, 'position', position, 'finished_at', finished_at, 'last_read_at', last_read_at)
       FROM texts WHERE position != 0 OR finished_at IS NOT NULL OR last_read_at IS NOT NULL ORDER BY id`);
    q(`SELECT ?, 'template.set', 'template:' || name, json_object('name', name, 'weekdays', weekdays, 'blocks', blocks, 'updated_at', updated_at)
       FROM study_templates ORDER BY id`);
    q(`SELECT ?, 'plan.set', 'plan:' || day, json_object('day', day, 'blocks', blocks, 'origin', origin, 'updated_at', updated_at) FROM study_plans ORDER BY day`);
    q(`SELECT ?, 'inbox.add', 'inbox:' || uid, json_object('uid', uid, 'text', text, 'source', source, 'created_at', created_at, 'handled_at', handled_at)
       FROM lookup_inbox ORDER BY id`);
    db.prepare(`UPDATE sync_control SET enabled = 1`).run();
    return (db.prepare(`SELECT count(*) n FROM sync_outbox`).get() as { n: number }).n;
  });
}
