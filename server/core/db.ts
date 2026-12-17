// Portable database layer: the interface every module uses, transactions, the learner-data
// migrations and the reference-data schema. No Node-only imports, so the same engine runs on the
// desktop (node:sqlite) and in the phone app (SQLite compiled to WebAssembly).
//
// Two files: the learner database (your progress; synced, backed up) is "main", and the reference
// database (dictionary, kanji, sentences, grammar; downloaded or rebuilt, never edited) is attached
// as "ref". Table names are unique across both, so queries use them unqualified.

export interface Statement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}
export interface DB {
  prepare(sql: string): Statement;
  exec(sql: string): void;
  readonly isTransaction: boolean;
  close(): void;
}

// Each entry runs once, in order; PRAGMA user_version records how many have run.
export const LEARNER_MIGRATIONS: string[] = [
  `
  -- Where every piece of content came from.
  CREATE TABLE sources (
    id TEXT PRIMARY KEY,            -- e.g. 'jmdict', 'kanjidic2', 'kradfile'
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('dataset','official','licensed','manual','ai')),
    version TEXT,
    url TEXT,
    license TEXT,
    imported_at TEXT NOT NULL
  );

  -- ===== Reference data (rebuilt by npm run import; never edited by the learner) =====
  CREATE TABLE kanji (
    literal TEXT PRIMARY KEY,
    strokes INTEGER,
    grade INTEGER,                  -- Japanese school grade (KANJIDIC2)
    freq INTEGER,                   -- newspaper frequency rank 1..2500 (KANJIDIC2), NULL if outside
    jlpt_old INTEGER,               -- pre-2010 JLPT level 1..4 (KANJIDIC2); NOT an N-level
    radical INTEGER,                -- classical (Kangxi) radical number
    common_words INTEGER NOT NULL DEFAULT 0,  -- JMdict common words containing this kanji
    reuse INTEGER NOT NULL DEFAULT 0,         -- kanji that contain this one as a KRADFILE element
    data TEXT NOT NULL              -- JSON: meanings, on, kun, nanori, variants
  );
  CREATE INDEX kanji_freq ON kanji(freq);

  CREATE TABLE kanji_components (
    kanji TEXT NOT NULL,
    component TEXT NOT NULL,        -- display character (KRADFILE stand-ins mapped, e.g. 化 -> ⺅)
    role TEXT NOT NULL CHECK (role IN ('element','classical_radical','semantic','phonetic','lookalike')),
    source TEXT NOT NULL REFERENCES sources(id),
    PRIMARY KEY (kanji, component, role)
  );
  CREATE INDEX kanji_components_by_component ON kanji_components(component, role);

  CREATE TABLE dict_entries (
    id INTEGER PRIMARY KEY,         -- JMdict entry sequence number
    common INTEGER NOT NULL,        -- 1 if any form carries a JMdict priority marker
    data TEXT NOT NULL              -- JSON (jmdict-simplified word, with Tatoeba examples)
  );
  CREATE TABLE dict_forms (
    entry_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('kanji','kana')),
    common INTEGER NOT NULL,
    position INTEGER NOT NULL
  );
  CREATE INDEX dict_forms_text ON dict_forms(text);
  CREATE INDEX dict_forms_entry ON dict_forms(entry_id);
  CREATE VIRTUAL TABLE dict_gloss_fts USING fts5(gloss, entry_id UNINDEXED, tokenize = 'porter unicode61');

  CREATE TABLE kanji_words (
    kanji TEXT NOT NULL,
    entry_id INTEGER NOT NULL,
    common INTEGER NOT NULL,
    PRIMARY KEY (kanji, entry_id)
  ) WITHOUT ROWID;
  CREATE INDEX kanji_words_entry ON kanji_words(entry_id);

  -- ===== Learner data (backed up, exported, never dropped by an import) =====
  CREATE TABLE items (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('kanji','vocab','grammar')),
    ref TEXT NOT NULL,              -- kanji literal, JMdict id, or grammar id
    notes TEXT NOT NULL DEFAULT '',
    origin TEXT NOT NULL DEFAULT 'app',  -- app | mcp | import | mining
    created_at INTEGER NOT NULL,
    UNIQUE (kind, ref)
  );

  CREATE TABLE cards (
    id INTEGER PRIMARY KEY,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    dimension TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','known')),
    state INTEGER NOT NULL DEFAULT 0,     -- FSRS state: 0 new, 1 learning, 2 review, 3 relearning
    due_at INTEGER NOT NULL,              -- epoch ms
    fsrs TEXT NOT NULL,                   -- JSON card from ts-fsrs
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (item_id, dimension)
  );
  CREATE INDEX cards_due ON cards(status, due_at);

  CREATE TABLE review_logs (
    id TEXT PRIMARY KEY,                  -- client-generated UUID: replaying a sync is a no-op
    card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
    reviewed_at INTEGER NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('scheduled','practice')),  -- practice never changes the schedule
    duration_ms INTEGER,
    state_before INTEGER,
    stability_before REAL,
    stability_after REAL,
    due_after INTEGER,
    origin TEXT NOT NULL DEFAULT 'app',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX review_logs_card ON review_logs(card_id, reviewed_at);
  CREATE INDEX review_logs_time ON review_logs(reviewed_at);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL                   -- JSON
  );

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,                  -- 'mcp', 'app', ...
    action TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  `,
  // ---- 2: word-first path, sentences, grammar, pitch, strokes, and the later-phase learner tables ----
  `
  ALTER TABLE dict_entries ADD COLUMN jlpt INTEGER;        -- Waller list level 5..1 (unofficial; NULL if not listed)
  ALTER TABLE dict_entries ADD COLUMN freq_rank INTEGER;   -- rank in Japanese Wikipedia word frequency (Kanjium); NULL if unranked
  CREATE INDEX dict_entries_path ON dict_entries(jlpt, freq_rank);
  ALTER TABLE kanji_words ADD COLUMN reading TEXT;         -- this kanji's reading inside the word (hiragana), when it could be aligned

  CREATE TABLE kanji_strokes (literal TEXT PRIMARY KEY, paths TEXT NOT NULL) WITHOUT ROWID;   -- KanjiVG stroke paths, in order
  CREATE TABLE kanji_lookalikes (kanji TEXT NOT NULL, other TEXT NOT NULL, PRIMARY KEY (kanji, other)) WITHOUT ROWID;
  CREATE TABLE phonetic_components (component TEXT PRIMARY KEY, readings TEXT NOT NULL, kind TEXT) WITHOUT ROWID;
  CREATE TABLE pitch (form TEXT NOT NULL, reading TEXT NOT NULL, patterns TEXT NOT NULL, PRIMARY KEY (form, reading)) WITHOUT ROWID;

  CREATE TABLE sentences (id INTEGER PRIMARY KEY, jp TEXT NOT NULL, en TEXT, source TEXT NOT NULL DEFAULT 'tatoeba');
  CREATE VIRTUAL TABLE sentences_fts USING fts5(jp, content = 'sentences', content_rowid = 'id', tokenize = 'trigram');
  CREATE TABLE sentence_words (sentence_id INTEGER NOT NULL, entry_id INTEGER NOT NULL, form TEXT NOT NULL,
                               PRIMARY KEY (entry_id, sentence_id)) WITHOUT ROWID;

  CREATE TABLE grammar_points (
    id TEXT PRIMARY KEY,
    level INTEGER,                         -- commonly listed N-level (unofficial)
    data TEXT NOT NULL,                    -- JSON: pattern, meaning, formation, explanation, contrasts...
    source_kind TEXT NOT NULL,             -- 'ai' | 'manual'
    validation TEXT NOT NULL DEFAULT 'unreviewed'
  );
  CREATE TABLE grammar_examples (grammar_id TEXT NOT NULL, sentence_id INTEGER NOT NULL, PRIMARY KEY (grammar_id, sentence_id)) WITHOUT ROWID;

  -- Learner data for later phases
  CREATE TABLE mined_sentences (
    id INTEGER PRIMARY KEY, text TEXT NOT NULL, translation TEXT, source TEXT, source_url TEXT, context TEXT,
    entry_ids TEXT NOT NULL DEFAULT '[]', origin TEXT NOT NULL DEFAULT 'app', created_at INTEGER NOT NULL
  );
  CREATE TABLE texts (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, source TEXT, source_url TEXT,
    created_at INTEGER NOT NULL, last_read_at INTEGER, position INTEGER NOT NULL DEFAULT 0, finished_at INTEGER
  );
  CREATE TABLE study_templates (id INTEGER PRIMARY KEY, name TEXT NOT NULL, weekdays TEXT NOT NULL DEFAULT '[]', blocks TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE study_plans (day TEXT PRIMARY KEY, blocks TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'app', updated_at INTEGER NOT NULL);
  CREATE TABLE study_sessions (id INTEGER PRIMARY KEY, day TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, blocks TEXT NOT NULL);
  CREATE TABLE practice_tests (
    id INTEGER PRIMARY KEY, level INTEGER NOT NULL, section TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER,
    time_limit_s INTEGER, questions TEXT NOT NULL, answers TEXT NOT NULL DEFAULT '{}', score REAL, origin TEXT NOT NULL DEFAULT 'app'
  );
  CREATE TABLE lookup_inbox (id INTEGER PRIMARY KEY, text TEXT NOT NULL, source TEXT, created_at INTEGER NOT NULL, handled_at INTEGER);
  CREATE TABLE media (id TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT, created_at INTEGER NOT NULL);
  `,
  // ---- 3: the learner's own Yomitan-format dictionaries (imported locally, never redistributed) ----
  `
  CREATE TABLE user_dictionaries (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, revision TEXT, format INTEGER, author TEXT, attribution TEXT, url TEXT,
    source_language TEXT, target_language TEXT, enabled INTEGER NOT NULL DEFAULT 1, imported_at INTEGER NOT NULL
  );
  CREATE TABLE user_dict_terms (
    dict_id INTEGER NOT NULL REFERENCES user_dictionaries(id) ON DELETE CASCADE,
    term TEXT NOT NULL, reading TEXT, definitions TEXT NOT NULL, score INTEGER, sequence INTEGER
  );
  CREATE INDEX user_dict_terms_term ON user_dict_terms(term, reading);
  `,
  // ---- 4: kana items, native Tatoeba audio, personal FSRS parameters ----
  // items.kind's CHECK can't be altered in place: rebuild the table (SQLite's documented procedure;
  // foreign keys are off during migrations, and checked afterwards).
  `
  CREATE TABLE items_new (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('kanji','vocab','grammar','kana')),
    ref TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    origin TEXT NOT NULL DEFAULT 'app',
    created_at INTEGER NOT NULL,
    UNIQUE (kind, ref)
  );
  INSERT INTO items_new (id, kind, ref, notes, origin, created_at) SELECT id, kind, ref, notes, origin, created_at FROM items;
  DROP TABLE items;
  ALTER TABLE items_new RENAME TO items;

  -- Native recordings of Tatoeba sentences (streamed from tatoeba.org; licence per recording).
  CREATE TABLE sentence_audio (
    sentence_id INTEGER NOT NULL, audio_id INTEGER NOT NULL, author TEXT, license TEXT, attribution_url TEXT,
    PRIMARY KEY (sentence_id, audio_id)
  ) WITHOUT ROWID;

  -- FSRS weights fitted to the learner's own review history (newest active row wins).
  CREATE TABLE fsrs_params (
    id INTEGER PRIMARY KEY, weights TEXT NOT NULL, reviews INTEGER NOT NULL, metrics TEXT,
    active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
  );

  -- Where in the sentence the grammar point occurs (char offset + length), when known precisely
  -- (particles found by the tokenizer); NULL means "highlight with the point's regex".
  ALTER TABLE grammar_examples ADD COLUMN span_start INTEGER;
  ALTER TABLE grammar_examples ADD COLUMN span_length INTEGER;

  -- Answers from generated drills (particles, conjugation, numbers, katakana words...), for
  -- progress and weak-spot views. Drills don't use FSRS: each question is freshly generated.
  CREATE TABLE practice_log (
    id INTEGER PRIMARY KEY, drill TEXT NOT NULL, key TEXT NOT NULL, correct INTEGER NOT NULL,
    answer TEXT, expected TEXT, ms INTEGER, at INTEGER NOT NULL
  );
  CREATE INDEX practice_log_drill ON practice_log(drill, key, at);
  `,
  // ---- 5: look up a sentence's words quickly (listening difficulty, particle drill) ----
  `
  CREATE INDEX sentence_words_sentence ON sentence_words(sentence_id, entry_id);
  `,
  // ---- 6: reference data moves to its own file (reference.db, attached as "ref"); drop the old copies ----
  // (openDb extracts them into reference.db first when that file doesn't exist yet.)
  `
  DROP TABLE IF EXISTS dict_gloss_fts;
  DROP TABLE IF EXISTS sentences_fts;
  DROP TABLE IF EXISTS grammar_examples;
  DROP TABLE IF EXISTS grammar_points;
  DROP TABLE IF EXISTS sentence_audio;
  DROP TABLE IF EXISTS sentence_words;
  DROP TABLE IF EXISTS sentences;
  DROP TABLE IF EXISTS pitch;
  DROP TABLE IF EXISTS phonetic_components;
  DROP TABLE IF EXISTS kanji_lookalikes;
  DROP TABLE IF EXISTS kanji_strokes;
  DROP TABLE IF EXISTS kanji_words;
  DROP TABLE IF EXISTS dict_forms;
  DROP TABLE IF EXISTS dict_entries;
  DROP TABLE IF EXISTS kanji_components;
  DROP TABLE IF EXISTS kanji;
  DROP TABLE IF EXISTS sources;
  `,
  // ---- 7: cross-device sync (server/sync, docs/SYNC.md) ----
  // Triggers record every learner change as an op in sync_outbox, identified by natural keys
  // (item = kind+ref, card = kind:ref:dimension, review = its UUID), never local ids. Capture is off
  // until the first sync (which enqueues a full snapshot) and while remote ops are being applied.
  `
  CREATE TABLE sync_control (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 0,   -- 1 once this device has taken its first snapshot
    applying INTEGER NOT NULL DEFAULT 0   -- 1 while remote ops are applied (triggers stay quiet)
  );
  INSERT INTO sync_control (id, enabled, applying) VALUES (1, 0, 0);
  CREATE TABLE sync_outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,  -- never reused: op id = deviceId:seq
    at INTEGER NOT NULL,                    -- device clock, epoch ms (last-writer-wins stamp)
    type TEXT NOT NULL,
    reg TEXT,                               -- last-writer-wins register this op writes, if any
    data TEXT NOT NULL                      -- JSON payload
  );
  CREATE INDEX sync_outbox_reg ON sync_outbox(reg) WHERE reg IS NOT NULL;
  CREATE TABLE sync_applied (id TEXT PRIMARY KEY) WITHOUT ROWID;                       -- remote op ids already applied
  CREATE TABLE sync_seen (path TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;   -- repo files already pulled
  CREATE TABLE sync_lww (reg TEXT PRIMARY KEY, at INTEGER NOT NULL, device TEXT NOT NULL, seq INTEGER NOT NULL) WITHOUT ROWID;
  -- Manual reschedules/resets per card (replayed with the reviews) and imported starting states.
  CREATE TABLE sync_card_events (
    card_key TEXT NOT NULL, at INTEGER NOT NULL, type TEXT NOT NULL CHECK (type IN ('reset','reschedule')), due INTEGER,
    PRIMARY KEY (card_key, at, type)
  ) WITHOUT ROWID;
  CREATE TABLE sync_card_base (card_key TEXT PRIMARY KEY, at INTEGER NOT NULL, fsrs TEXT NOT NULL) WITHOUT ROWID;

  ALTER TABLE review_logs ADD COLUMN params_at INTEGER;   -- fsrs_params.created_at of the weights used (NULL = defaults)
  ALTER TABLE texts ADD COLUMN uid TEXT;                  -- stable id across devices
  ALTER TABLE lookup_inbox ADD COLUMN uid TEXT;
  UPDATE texts SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL;
  UPDATE lookup_inbox SET uid = lower(hex(randomblob(16))) WHERE uid IS NULL;
  CREATE UNIQUE INDEX texts_uid ON texts(uid);
  CREATE UNIQUE INDEX lookup_inbox_uid ON lookup_inbox(uid);

  -- The FSRS fuzz is seeded with the card's cardId: make it the natural key so every device
  -- computes the same intervals.
  UPDATE cards SET fsrs = json_set(fsrs, '$.cardId', (SELECT i.kind || ':' || i.ref || ':' || cards.dimension FROM items i WHERE i.id = cards.item_id));
  CREATE TRIGGER sync_card_id_ins AFTER INSERT ON cards BEGIN
    UPDATE cards SET fsrs = json_set(fsrs, '$.cardId', (SELECT kind || ':' || ref FROM items WHERE id = NEW.item_id) || ':' || NEW.dimension) WHERE id = NEW.id;
  END;
  CREATE TRIGGER sync_card_id_upd AFTER UPDATE OF fsrs ON cards
    WHEN json_extract(NEW.fsrs, '$.cardId') IS NOT (SELECT kind || ':' || ref FROM items WHERE id = NEW.item_id) || ':' || NEW.dimension
  BEGIN
    UPDATE cards SET fsrs = json_set(fsrs, '$.cardId', (SELECT kind || ':' || ref FROM items WHERE id = NEW.item_id) || ':' || NEW.dimension) WHERE id = NEW.id;
  END;
  CREATE TRIGGER sync_cards_gone AFTER DELETE ON cards BEGIN
    DELETE FROM sync_card_events WHERE card_key = json_extract(OLD.fsrs, '$.cardId');
    DELETE FROM sync_card_base WHERE card_key = json_extract(OLD.fsrs, '$.cardId');
  END;

  -- ===== Capture =====
  CREATE TRIGGER sync_items_ins AFTER INSERT ON items WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'item.add',
      'item:' || NEW.kind || ':' || NEW.ref,
      json_object('kind', NEW.kind, 'ref', NEW.ref, 'notes', NEW.notes, 'origin', NEW.origin, 'created_at', NEW.created_at));
  END;
  CREATE TRIGGER sync_items_del AFTER DELETE ON items WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'item.del',
      'item:' || OLD.kind || ':' || OLD.ref, json_object('kind', OLD.kind, 'ref', OLD.ref));
  END;
  CREATE TRIGGER sync_items_notes AFTER UPDATE OF notes ON items
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND OLD.notes IS NOT NEW.notes
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'item.notes',
      'notes:' || NEW.kind || ':' || NEW.ref, json_object('kind', NEW.kind, 'ref', NEW.ref, 'notes', NEW.notes));
  END;

  CREATE TRIGGER sync_cards_ins AFTER INSERT ON cards WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data)
      SELECT CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'card.add', NULL,
        json_object('kind', i.kind, 'ref', i.ref, 'dim', NEW.dimension, 'status', NEW.status, 'created_at', NEW.created_at)
      FROM items i WHERE i.id = NEW.item_id;
  END;
  CREATE TRIGGER sync_cards_status AFTER UPDATE OF status ON cards
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND OLD.status IS NOT NEW.status
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data)
      SELECT CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'card.status', 'status:' || i.kind || ':' || i.ref || ':' || NEW.dimension,
        json_object('kind', i.kind, 'ref', i.ref, 'dim', NEW.dimension, 'status', NEW.status)
      FROM items i WHERE i.id = NEW.item_id;
  END;

  -- Reviews (scheduled and practice). params_at records which FSRS weights were active, so another
  -- device replays this review with the same weights.
  CREATE TRIGGER sync_reviews_ins AFTER INSERT ON review_logs WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    UPDATE review_logs SET params_at = (SELECT created_at FROM fsrs_params WHERE active = 1 ORDER BY id DESC LIMIT 1) WHERE id = NEW.id;
    INSERT INTO sync_outbox (at, type, reg, data)
      SELECT CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'review', NULL,
        json_object('id', r.id, 'kind', i.kind, 'ref', i.ref, 'dim', c.dimension, 'rating', r.rating, 'reviewed_at', r.reviewed_at,
          'mode', r.mode, 'duration_ms', r.duration_ms, 'state_before', r.state_before, 'stability_before', r.stability_before,
          'stability_after', r.stability_after, 'due_after', r.due_after, 'origin', r.origin, 'created_at', r.created_at, 'params_at', r.params_at)
      FROM review_logs r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id WHERE r.id = NEW.id;
  END;

  -- Manual reschedule / reset (progress.ts writes these audit rows in the same transaction).
  CREATE TRIGGER sync_card_events_ins AFTER INSERT ON audit_log
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND NEW.action IN ('card.reset', 'card.reschedule')
  BEGIN
    INSERT OR IGNORE INTO sync_card_events (card_key, at, type, due)
      SELECT i.kind || ':' || i.ref || ':' || c.dimension, NEW.at, substr(NEW.action, 6),
        CASE WHEN NEW.action = 'card.reschedule' THEN json_extract(NEW.payload, '$.to') END
      FROM cards c JOIN items i ON i.id = c.item_id WHERE c.id = json_extract(NEW.payload, '$.cardId');
    INSERT INTO sync_outbox (at, type, reg, data)
      SELECT CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), NEW.action, NULL,
        json_object('kind', i.kind, 'ref', i.ref, 'dim', c.dimension, 'at', NEW.at,
          'due', CASE WHEN NEW.action = 'card.reschedule' THEN json_extract(NEW.payload, '$.to') END)
      FROM cards c JOIN items i ON i.id = c.item_id WHERE c.id = json_extract(NEW.payload, '$.cardId');
  END;

  -- Settings, except device-local ones (sync.*: token, device id, last sync...).
  CREATE TRIGGER sync_settings_ins AFTER INSERT ON settings
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND NEW.key NOT LIKE 'sync.%'
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'setting',
      'setting:' || NEW.key, json_object('key', NEW.key, 'value', NEW.value));
  END;
  CREATE TRIGGER sync_settings_upd AFTER UPDATE ON settings
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND NEW.key NOT LIKE 'sync.%' AND OLD.value IS NOT NEW.value
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'setting',
      'setting:' || NEW.key, json_object('key', NEW.key, 'value', NEW.value));
  END;

  -- Personal FSRS weights (fitted on the desktop; the phone only receives them).
  CREATE TRIGGER sync_fsrs_ins AFTER INSERT ON fsrs_params WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'fsrs.params', NULL,
      json_object('created_at', NEW.created_at, 'weights', NEW.weights, 'reviews', NEW.reviews, 'metrics', NEW.metrics));
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'fsrs.active', 'fsrs.active',
      json_object('created_at', (SELECT created_at FROM fsrs_params WHERE active = 1 ORDER BY id DESC LIMIT 1)));
  END;
  CREATE TRIGGER sync_fsrs_active AFTER UPDATE OF active ON fsrs_params
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND OLD.active IS NOT NEW.active
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'fsrs.active', 'fsrs.active',
      json_object('created_at', (SELECT created_at FROM fsrs_params WHERE active = 1 ORDER BY id DESC LIMIT 1)));
  END;

  CREATE TRIGGER sync_practice_ins AFTER INSERT ON practice_log WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'practice', NULL,
      json_object('drill', NEW.drill, 'key', NEW.key, 'correct', NEW.correct, 'answer', NEW.answer, 'expected', NEW.expected, 'ms', NEW.ms, 'at', NEW.at));
  END;

  -- Mined sentences: identified by their text (mining the same sentence again merges words).
  CREATE TRIGGER sync_mined_ins AFTER INSERT ON mined_sentences WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'mined.add', 'mined:' || NEW.text,
      json_object('text', NEW.text, 'translation', NEW.translation, 'source', NEW.source, 'source_url', NEW.source_url, 'context', NEW.context,
        'entry_ids', NEW.entry_ids, 'origin', NEW.origin, 'created_at', NEW.created_at));
  END;
  CREATE TRIGGER sync_mined_words AFTER UPDATE OF entry_ids ON mined_sentences
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND OLD.entry_ids IS NOT NEW.entry_ids
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'mined.words', NULL,
      json_object('text', NEW.text, 'entry_ids', NEW.entry_ids));
  END;
  CREATE TRIGGER sync_mined_del AFTER DELETE ON mined_sentences WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'mined.del', 'mined:' || OLD.text,
      json_object('text', OLD.text));
  END;

  -- Reader texts (by uid) and reading progress.
  CREATE TRIGGER sync_texts_ins AFTER INSERT ON texts BEGIN
    UPDATE texts SET uid = lower(hex(randomblob(16))) WHERE id = NEW.id AND uid IS NULL;
    INSERT INTO sync_outbox (at, type, reg, data)
      SELECT CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'text.set', 'text:' || t.uid,
        json_object('uid', t.uid, 'title', t.title, 'body', t.body, 'source', t.source, 'source_url', t.source_url, 'created_at', t.created_at)
      FROM texts t WHERE t.id = NEW.id AND (SELECT enabled AND NOT applying FROM sync_control);
  END;
  CREATE TRIGGER sync_texts_edit AFTER UPDATE OF title, body, source, source_url ON texts
    WHEN (SELECT enabled AND NOT applying FROM sync_control)
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'text.set', 'text:' || NEW.uid,
      json_object('uid', NEW.uid, 'title', NEW.title, 'body', NEW.body, 'source', NEW.source, 'source_url', NEW.source_url, 'created_at', NEW.created_at));
  END;
  CREATE TRIGGER sync_texts_progress AFTER UPDATE OF position, finished_at, last_read_at ON texts
    WHEN (SELECT enabled AND NOT applying FROM sync_control)
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'text.progress', 'textp:' || NEW.uid,
      json_object('uid', NEW.uid, 'position', NEW.position, 'finished_at', NEW.finished_at, 'last_read_at', NEW.last_read_at));
  END;
  CREATE TRIGGER sync_texts_del AFTER DELETE ON texts WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'text.del', 'text:' || OLD.uid,
      json_object('uid', OLD.uid));
  END;

  -- Study templates (by name) and day plans (by day).
  CREATE TRIGGER sync_templates_ins AFTER INSERT ON study_templates WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'template.set', 'template:' || NEW.name,
      json_object('name', NEW.name, 'weekdays', NEW.weekdays, 'blocks', NEW.blocks, 'updated_at', NEW.updated_at));
  END;
  CREATE TRIGGER sync_templates_upd AFTER UPDATE ON study_templates WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data)
      SELECT CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'template.del', 'template:' || OLD.name, json_object('name', OLD.name)
      WHERE OLD.name IS NOT NEW.name;
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'template.set', 'template:' || NEW.name,
      json_object('name', NEW.name, 'weekdays', NEW.weekdays, 'blocks', NEW.blocks, 'updated_at', NEW.updated_at));
  END;
  CREATE TRIGGER sync_templates_del AFTER DELETE ON study_templates WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'template.del', 'template:' || OLD.name,
      json_object('name', OLD.name));
  END;
  CREATE TRIGGER sync_plans_ins AFTER INSERT ON study_plans WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'plan.set', 'plan:' || NEW.day,
      json_object('day', NEW.day, 'blocks', NEW.blocks, 'origin', NEW.origin, 'updated_at', NEW.updated_at));
  END;
  CREATE TRIGGER sync_plans_upd AFTER UPDATE ON study_plans WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'plan.set', 'plan:' || NEW.day,
      json_object('day', NEW.day, 'blocks', NEW.blocks, 'origin', NEW.origin, 'updated_at', NEW.updated_at));
  END;
  CREATE TRIGGER sync_plans_del AFTER DELETE ON study_plans WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'plan.del', 'plan:' || OLD.day,
      json_object('day', OLD.day));
  END;

  -- Lookup inbox (by uid).
  CREATE TRIGGER sync_inbox_ins AFTER INSERT ON lookup_inbox BEGIN
    UPDATE lookup_inbox SET uid = lower(hex(randomblob(16))) WHERE id = NEW.id AND uid IS NULL;
    INSERT INTO sync_outbox (at, type, reg, data)
      SELECT CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'inbox.add', 'inbox:' || x.uid,
        json_object('uid', x.uid, 'text', x.text, 'source', x.source, 'created_at', x.created_at, 'handled_at', x.handled_at)
      FROM lookup_inbox x WHERE x.id = NEW.id AND (SELECT enabled AND NOT applying FROM sync_control);
  END;
  CREATE TRIGGER sync_inbox_handled AFTER UPDATE OF handled_at ON lookup_inbox
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND OLD.handled_at IS NOT NEW.handled_at
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'inbox.handled', 'inboxh:' || NEW.uid,
      json_object('uid', NEW.uid, 'handled_at', NEW.handled_at));
  END;
  CREATE TRIGGER sync_inbox_del AFTER DELETE ON lookup_inbox WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'inbox.del', 'inbox:' || OLD.uid,
      json_object('uid', OLD.uid));
  END;
  `,
  // ---- 8: conversation cards (items.kind 'convo') ----
  // items is rebuilt without a CHECK on kind (the API validates kinds), so later kinds need no
  // rebuild. legacy_alter_table stops the rename from re-parsing the triggers on cards and
  // review_logs that mention items; the triggers on items itself go with the old table and are
  // recreated as they were.
  `
  PRAGMA legacy_alter_table = ON;
  CREATE TABLE items_new (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    origin TEXT NOT NULL DEFAULT 'app',
    created_at INTEGER NOT NULL,
    UNIQUE (kind, ref)
  );
  INSERT INTO items_new (id, kind, ref, notes, origin, created_at) SELECT id, kind, ref, notes, origin, created_at FROM items;
  DROP TABLE items;
  ALTER TABLE items_new RENAME TO items;
  PRAGMA legacy_alter_table = OFF;

  CREATE TRIGGER sync_items_ins AFTER INSERT ON items WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'item.add',
      'item:' || NEW.kind || ':' || NEW.ref,
      json_object('kind', NEW.kind, 'ref', NEW.ref, 'notes', NEW.notes, 'origin', NEW.origin, 'created_at', NEW.created_at));
  END;
  CREATE TRIGGER sync_items_del AFTER DELETE ON items WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'item.del',
      'item:' || OLD.kind || ':' || OLD.ref, json_object('kind', OLD.kind, 'ref', OLD.ref));
  END;
  CREATE TRIGGER sync_items_notes AFTER UPDATE OF notes ON items
    WHEN (SELECT enabled AND NOT applying FROM sync_control) AND OLD.notes IS NOT NEW.notes
  BEGIN
    INSERT INTO sync_outbox (at, type, reg, data) VALUES (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'item.notes',
      'notes:' || NEW.kind || ':' || NEW.ref, json_object('kind', NEW.kind, 'ref', NEW.ref, 'notes', NEW.notes));
  END;
  `,
  // ---- 9: bury, undo and target retention ----
  // buried_until: hidden from Review on this device until then (not synced: a "not today" here).
  // review_undo: each card's state before a recent answer, so the answer can be taken back while it
  // hasn't synced yet. review_logs.retention: the target retention the answer was scheduled with
  // (NULL = 0.9), sent with the review so every device replays it the same way.
  `
  ALTER TABLE cards ADD COLUMN buried_until INTEGER;
  CREATE TABLE review_undo (
    review_id TEXT PRIMARY KEY,
    card_id INTEGER NOT NULL,
    fsrs TEXT NOT NULL, state INTEGER NOT NULL, due_at INTEGER NOT NULL, buried_until INTEGER,
    at INTEGER NOT NULL
  );
  ALTER TABLE review_logs ADD COLUMN retention REAL;
  DROP TRIGGER sync_reviews_ins;
  CREATE TRIGGER sync_reviews_ins AFTER INSERT ON review_logs WHEN (SELECT enabled AND NOT applying FROM sync_control) BEGIN
    UPDATE review_logs SET params_at = (SELECT created_at FROM fsrs_params WHERE active = 1 ORDER BY id DESC LIMIT 1) WHERE id = NEW.id;
    INSERT INTO sync_outbox (at, type, reg, data)
      SELECT CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), 'review', NULL,
        json_object('id', r.id, 'kind', i.kind, 'ref', i.ref, 'dim', c.dimension, 'rating', r.rating, 'reviewed_at', r.reviewed_at,
          'mode', r.mode, 'duration_ms', r.duration_ms, 'state_before', r.state_before, 'stability_before', r.stability_before,
          'stability_after', r.stability_after, 'due_after', r.due_after, 'origin', r.origin, 'created_at', r.created_at, 'params_at', r.params_at,
          'retention', r.retention)
      FROM review_logs r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id WHERE r.id = NEW.id;
  END;
  `,
];

// Runs pending learner migrations with foreign keys off (table rebuilds), checking references after
// each one. `before` runs once when anything is pending (the desktop takes a backup there).
export function migrateLearner(db: DB, before?: (fromVersion: number) => void) {
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  if (user_version >= LEARNER_MIGRATIONS.length) return;
  before?.(user_version);
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    for (let v = user_version; v < LEARNER_MIGRATIONS.length; v++) {
      tx(db, () => {
        db.exec(LEARNER_MIGRATIONS[v]);
        const broken = db.prepare("PRAGMA foreign_key_check").all();
        if (broken.length) throw new Error(`Migration ${v + 1} would break ${broken.length} foreign key references`);
        db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

// Bump when the reference schema changes; apps refuse/replace reference files with another version.
export const REFERENCE_SCHEMA_VERSION = 1;

// The reference database: rebuilt by the importer (desktop/CI) and downloaded by the apps.
// `schema` lets tests put these tables into the main database ("main").
export function referenceSchema(schema = "main") {
  const s = schema === "main" ? "" : `${schema}.`;
  return `
  CREATE TABLE IF NOT EXISTS ${s}ref_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS ${s}sources (
    id TEXT PRIMARY KEY, name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('dataset','official','licensed','manual','ai')),
    version TEXT, url TEXT, license TEXT, imported_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ${s}kanji (
    literal TEXT PRIMARY KEY, strokes INTEGER, grade INTEGER, freq INTEGER, jlpt_old INTEGER, radical INTEGER,
    common_words INTEGER NOT NULL DEFAULT 0, reuse INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ${s}kanji_freq ON kanji(freq);
  CREATE TABLE IF NOT EXISTS ${s}kanji_components (
    kanji TEXT NOT NULL, component TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('element','classical_radical','semantic','phonetic','lookalike')),
    source TEXT NOT NULL, PRIMARY KEY (kanji, component, role)
  );
  CREATE INDEX IF NOT EXISTS ${s}kanji_components_by_component ON kanji_components(component, role);
  CREATE TABLE IF NOT EXISTS ${s}dict_entries (
    id INTEGER PRIMARY KEY, common INTEGER NOT NULL, data TEXT NOT NULL, jlpt INTEGER, freq_rank INTEGER
  );
  CREATE INDEX IF NOT EXISTS ${s}dict_entries_path ON dict_entries(jlpt, freq_rank);
  CREATE TABLE IF NOT EXISTS ${s}dict_forms (
    entry_id INTEGER NOT NULL, text TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('kanji','kana')),
    common INTEGER NOT NULL, position INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ${s}dict_forms_text ON dict_forms(text);
  CREATE INDEX IF NOT EXISTS ${s}dict_forms_entry ON dict_forms(entry_id);
  CREATE VIRTUAL TABLE IF NOT EXISTS ${s}dict_gloss_fts USING fts5(gloss, entry_id UNINDEXED, tokenize = 'porter unicode61');
  CREATE TABLE IF NOT EXISTS ${s}kanji_words (
    kanji TEXT NOT NULL, entry_id INTEGER NOT NULL, common INTEGER NOT NULL, reading TEXT, PRIMARY KEY (kanji, entry_id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS ${s}kanji_words_entry ON kanji_words(entry_id);
  CREATE TABLE IF NOT EXISTS ${s}kanji_strokes (literal TEXT PRIMARY KEY, paths TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS ${s}kanji_lookalikes (kanji TEXT NOT NULL, other TEXT NOT NULL, PRIMARY KEY (kanji, other)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS ${s}phonetic_components (component TEXT PRIMARY KEY, readings TEXT NOT NULL, kind TEXT) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS ${s}pitch (form TEXT NOT NULL, reading TEXT NOT NULL, patterns TEXT NOT NULL, PRIMARY KEY (form, reading)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS ${s}sentences (id INTEGER PRIMARY KEY, jp TEXT NOT NULL, en TEXT, source TEXT NOT NULL DEFAULT 'tatoeba');
  CREATE VIRTUAL TABLE IF NOT EXISTS ${s}sentences_fts USING fts5(jp, content = 'sentences', content_rowid = 'id', tokenize = 'trigram');
  CREATE TABLE IF NOT EXISTS ${s}sentence_words (
    sentence_id INTEGER NOT NULL, entry_id INTEGER NOT NULL, form TEXT NOT NULL, PRIMARY KEY (entry_id, sentence_id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS ${s}sentence_words_sentence ON sentence_words(sentence_id, entry_id);
  CREATE TABLE IF NOT EXISTS ${s}grammar_points (
    id TEXT PRIMARY KEY, level INTEGER, data TEXT NOT NULL, source_kind TEXT NOT NULL, validation TEXT NOT NULL DEFAULT 'unreviewed'
  );
  CREATE TABLE IF NOT EXISTS ${s}grammar_examples (
    grammar_id TEXT NOT NULL, sentence_id INTEGER NOT NULL, span_start INTEGER, span_length INTEGER, PRIMARY KEY (grammar_id, sentence_id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS ${s}sentence_audio (
    sentence_id INTEGER NOT NULL, audio_id INTEGER NOT NULL, author TEXT, license TEXT, attribution_url TEXT,
    PRIMARY KEY (sentence_id, audio_id)
  ) WITHOUT ROWID;
  -- Native recordings of single words (Wikimedia Commons, Tofugu / WaniKani on GitHub; streamed),
  -- matched to JMdict entries by server/import/wordAudio.ts. audio_key: "w<Commons page id>" or
  -- "t<git blob id prefix>", also the name of a copy saved for offline use. Added without a schema
  -- version bump: older reference files lack the table (or have an earlier shape of it), and
  -- server/audio.ts treats that as "no recordings".
  CREATE TABLE IF NOT EXISTS ${s}word_audio (
    entry_id INTEGER NOT NULL, reading TEXT NOT NULL, audio_key TEXT NOT NULL, file TEXT NOT NULL, url TEXT NOT NULL,
    page TEXT NOT NULL, speaker TEXT, license TEXT NOT NULL, source TEXT NOT NULL, text TEXT NOT NULL,
    PRIMARY KEY (entry_id, audio_key)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS ${s}word_audio_key ON word_audio(audio_key);
  -- Japanese definitions from Japanese Wiktionary (CC BY-SA 4.0), matched to JMdict entries by
  -- server/import/wiktionary.ts: the reading they are for, Wiktionary's part(s) of speech, the
  -- page they come from (credit link) and up to six senses (JSON array of strings). Added without
  -- a schema version bump: older reference files lack the table, and server/dict.ts treats that
  -- as "no Japanese definitions".
  CREATE TABLE IF NOT EXISTS ${s}wikt_ja (
    entry_id INTEGER PRIMARY KEY, reading TEXT NOT NULL, pos TEXT NOT NULL, page TEXT NOT NULL, glosses TEXT NOT NULL
  ) WITHOUT ROWID;
  `;
}

// Runs fn in a transaction; inside an existing transaction it just joins it (all-or-nothing as a whole).
export function tx<T>(db: DB, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function json<T>(text: string | null | undefined): T {
  return JSON.parse(text ?? "null") as T;
}
