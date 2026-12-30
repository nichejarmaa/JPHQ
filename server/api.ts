// HTTP API used by the web app. All learning logic lives in the domain modules; this file only
// validates input and shapes responses.
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { DB } from "./core/db.ts";
import {
  addItem, queue, submitReview, weakCards, knownCards, setCardStatus, removeItem, previewIntervals, mastery, itemCards,
  HttpError, refreshScheduler, undoReview, buryCards, type QueueCard,
} from "./srs.ts";
import { kanjiDetail, listKanji, graphFor, recommend } from "./kanji.ts";
import { browseCards, bulkAction, BROWSE_SORTS, BROWSE_STATES, BULK_ACTIONS } from "./browse.ts";
import { clozeParts, createNote, deleteNote, getNote, noteContent, updateNote, MAX_TEXT } from "./custom.ts";
import { search, getWord, wordSummaries, wordDetail } from "./dict.ts";
import { dashboard } from "./stats.ts";
import { reminderCounts } from "./reminders.ts";
import { readerRoutes } from "./routes/reader.ts";
import { jlptRoutes } from "./routes/jlpt.ts";
import { studyRoutes } from "./routes/study.ts";
import { userdictRoutes } from "./routes/userdict.ts";
import { inboxRoutes } from "./routes/inbox.ts";
import { kanaRoutes } from "./routes/kana.ts";
import { basicsRoutes } from "./routes/basics.ts";
import { flashRoutes } from "./routes/flash.ts";
import { savedDrillRoutes } from "./routes/savedDrills.ts";
import { convoRoutes } from "./routes/convo.ts";
import { convoExists, getConvo, logSpoken } from "./convo.ts";
import { compareSpoken } from "./speech.ts";
import { speakingRoutes } from "./routes/speaking.ts";
import { progressRoutes } from "./routes/progress.ts";
import { examRoutes } from "./routes/exams.ts";
import { kansaiRoutes } from "./routes/kansai.ts";
import { syncRoutes } from "./routes/sync.ts";
import { grammarCardContent, grammarDetail, listGrammar, setGrammarCheck } from "./grammar.ts";
import { detailReadings, readingsIn } from "./grammarReadings.ts";
import { exampleFurigana } from "./exampleFurigana.ts";
import { studyKanji, studyWord, nextWords, addNextWords, coverage } from "./learn.ts";
import { getSettings, updateSettings } from "./settings.ts";
import { exportLearnerData, reviewLogCsv, backup } from "./export.ts";
import { DIMENSIONS, ITEM_KINDS, SECTIONS, type Dimension, type ItemKind, type Section } from "../shared/model.ts";
import { kanaInfo } from "../shared/kana.ts";
import { wantedAudio, wantedWordAudio } from "./offlineAudio.ts";
import { wordAudioForMany } from "./audio.ts";
import { getNotepad, NOTEPAD_MAX, saveNotepad } from "./notepad.ts";
import { LESSON_AREAS, lesson } from "./lesson.ts";
import { listRadicals, radicalCardContent, radicalDetail, radicalExists, studyNextRadicals } from "./radicals.ts";
import { partsOf } from "./basics/lookalike.ts";

const dimension = z.enum(Object.keys(DIMENSIONS) as [Dimension, ...Dimension[]]);
const kind = z.enum(ITEM_KINDS);
const section = z.enum(SECTIONS);
const review = z.object({
  id: z.string().min(8).max(64),
  cardId: z.number().int().positive(),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  reviewedAt: z.number().int().positive(),
  durationMs: z.number().int().min(0).max(3_600_000).optional(),
  mode: z.enum(["scheduled", "practice"]).optional(),
});

// `extend` mounts host-only routes (the desktop's saved recordings) behind the same auth.
export function api(db: DB, token?: string, extend?: (app: Hono) => void) {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof z.ZodError) return c.json({ error: "Invalid input", issues: err.issues }, 400);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  // Optional shared-secret auth for use beyond localhost (phone over LAN/Tailscale).
  if (token) {
    app.post("/login", async (c) => {
      const body = await c.req.json<{ token?: string }>();
      if (body.token !== token) return c.json({ error: "Wrong token" }, 401);
      setCookie(c, "jhq_token", token, { httpOnly: true, sameSite: "Strict", maxAge: 60 * 60 * 24 * 365, path: "/" });
      return c.json({ ok: true });
    });
    app.use("*", async (c, next) => {
      const given = getCookie(c, "jhq_token") ?? c.req.header("authorization")?.replace(/^Bearer /, "");
      if (given !== token) return c.json({ error: "Not signed in" }, 401);
      await next();
    });
  }

  // Native recordings used by what you study, for the opt-in offline download.
  // ids: Tatoeba recordings of sentences; words: Commons recordings of single words.
  app.get("/audio/wanted", (c) => c.json({ ids: wantedAudio(db), words: wantedWordAudio(db) }));
  extend?.(app);

  // What a speech recogniser heard against the text you meant (server/speech.ts).
  app.post("/speech/compare", async (c) => {
    const b = z.object({
      heard: z.array(z.string().max(500)).max(5), expected: z.string().max(500),
      // Logs the attempt (Conversation: convo:<ref>, Speaking: sentence:<id>), so it can be looked at later.
      key: z.string().regex(/^(convo|sentence):[\w:-]{1,80}$/).optional(),
    }).parse(await c.req.json());
    const check = await compareSpoken(b.heard, b.expected);
    if (b.key && check.heard) logSpoken(db, b.key, check.heard, b.expected, check.score);
    return c.json(check);
  });
  // Speaking practice (shadowing): how you rated your attempt at a native recording's sentence.
  app.post("/speaking", async (c) => {
    const b = z.object({ sentenceId: z.number().int().positive(), ok: z.boolean(), score: z.number().int().min(0).max(100).nullable().optional() }).parse(await c.req.json());
    db.prepare(`INSERT INTO practice_log (drill, key, correct, answer, expected, ms, at) VALUES ('speaking', ?, ?, ?, NULL, NULL, ?)`)
      .run(String(b.sentenceId), b.ok ? 1 : 0, b.score == null ? null : `pitch match ${b.score}%`, Date.now());
    return c.json({ ok: true });
  });

  // The notepad shared by every device (server/notepad.ts).
  app.get("/notepad", (c) => c.json(getNotepad(db)));
  app.put("/notepad", async (c) => {
    const b = z.object({ text: z.string().max(NOTEPAD_MAX) }).parse(await c.req.json());
    return c.json(saveNotepad(db, b.text));
  });

  // Study reminders: reviews due at each upcoming reminder time (?at=ms,ms,...).
  app.get("/reminders", (c) => {
    const at = (c.req.query("at") ?? "").split(",").map(Number).filter((t) => Number.isFinite(t) && t > 0).slice(0, 14);
    return c.json(reminderCounts(db, at));
  });

  app.get("/dashboard", (c) => {
    const { dueTotal, newAvailable } = queue(db, { limit: 0 });
    return c.json({ ...dashboard(db), queue: { dueTotal, newAvailable }, due: dueBySection(), recommended: recommend(db, 6), path: nextWords(db, { limit: 8 }), coverage: coverage(db) });
  });

  // ----- Review -----
  // Cards due now in each section (Review's filter chips, the quick-study cards).
  const dueBySection = () => Object.fromEntries(SECTIONS.map((k) => [k, queue(db, { kind: k, limit: 0 }).dueTotal])) as Record<Section, number>;
  app.get("/review/due", (c) => c.json({ all: queue(db, { limit: 0 }).dueTotal, ...dueBySection() }));
  app.get("/review/queue", (c) => {
    const dims = c.req.query("dims")?.split(",").filter(Boolean).map((d) => dimension.parse(d));
    const k = c.req.query("kind") ? section.parse(c.req.query("kind")) : undefined;
    const q = queue(db, { kind: k, dimensions: dims, limit: Number(c.req.query("limit") ?? 50) });
    const cards = q.cards.map((card) => withContent(db, card));
    const ready = cards.filter((x) => x !== null);
    return c.json({ ...q, cards: ready, unavailable: cards.length - ready.length });
  });
  // Quick study of one area (server/lesson.ts): may add the next kana row, words, kanji or grammar.
  app.post("/lesson/:area", (c) => {
    const q = lesson(db, z.enum([...LESSON_AREAS, "all"]).parse(c.req.param("area")));
    const cards = q.cards.map((card) => withContent(db, card));
    const ready = cards.filter((x) => x !== null);
    return c.json({ ...q, cards: ready, unavailable: cards.length - ready.length });
  });
  app.get("/review/weak", (c) => c.json({
    cards: weakCards(db, Number(c.req.query("limit") ?? 30)).flatMap((card) => {
      const content = withContent(db, card);
      return content ? [{ ...content, agains: card.agains, reviews: card.reviews, intervals: previewIntervals(card.fsrs) }] : [];
    }),
  }));
  // Practise what you already know, everything or one kind (knownCards); never changes the schedule.
  app.get("/review/known", (c) => {
    const k = c.req.query("kind") ? section.parse(c.req.query("kind")) : undefined;
    return c.json({
      cards: knownCards(db, { kind: k, limit: Number(c.req.query("limit") ?? 30) }).flatMap((card) => {
        const content = withContent(db, card);
        return content ? [{ ...content, intervals: previewIntervals(card.fsrs) }] : [];
      }),
    });
  });
  // ----- Cards you write yourself (server/custom.ts) -----
  const noteInput = z.object({
    type: z.enum(["basic", "cloze"]), front: z.string().max(MAX_TEXT).optional(), back: z.string().max(MAX_TEXT).optional(),
    reverse: z.boolean().optional(), text: z.string().max(MAX_TEXT).optional(), extra: z.string().max(MAX_TEXT).optional(),
  });
  app.post("/notes", async (c) => c.json(createNote(db, noteInput.parse(await c.req.json()))));
  app.get("/notes/:id", (c) => {
    const n = getNote(db, c.req.param("id"));
    if (!n) throw new HttpError(404, "No such card");
    return c.json(n);
  });
  app.put("/notes/:id", async (c) => c.json(updateNote(db, c.req.param("id"), noteInput.parse(await c.req.json()))));
  app.delete("/notes/:id", (c) => { deleteNote(db, c.req.param("id")); return c.json({ ok: true }); });

  // ----- Card browser (server/browse.ts) -----
  app.get("/browse", (c) => c.json(browseCards(db, {
    q: c.req.query("q"), section: c.req.query("section") ? section.parse(c.req.query("section")) : undefined,
    state: c.req.query("state") ? z.enum(BROWSE_STATES).parse(c.req.query("state")) : undefined,
    sort: c.req.query("sort") ? z.enum(BROWSE_SORTS).parse(c.req.query("sort")) : undefined,
    limit: Number(c.req.query("limit") ?? 100), offset: Number(c.req.query("offset") ?? 0),
  })));
  app.post("/browse/bulk", async (c) => {
    const b = z.object({ ids: z.array(z.number().int()).min(1).max(5000), action: z.enum(BULK_ACTIONS) }).parse(await c.req.json());
    return c.json(bulkAction(db, b.ids, b.action));
  });

  // Take back an answer (srs.ts undoReview: the card's latest, while it hasn't synced yet).
  app.post("/review/:id/undo", (c) => c.json(undoReview(db, c.req.param("id"))));
  // Bury cards until tomorrow, or {until: null} to bring them back.
  app.post("/cards/bury", async (c) => {
    const b = z.object({ ids: z.array(z.number().int()).min(1).max(5000), until: z.null().optional() }).parse(await c.req.json());
    return c.json(buryCards(db, b.ids, b.until === null ? null : undefined));
  });
  // Accepts one review or {reviews: [...]} (the offline outbox). Each is idempotent by id.
  app.post("/review", async (c) => {
    const body = await c.req.json();
    const list = z.array(review).max(1000).parse(Array.isArray(body?.reviews) ? body.reviews : [body]);
    const results = list.sort((a, b) => a.reviewedAt - b.reviewedAt).map((r) => {
      try { return { id: r.id, ok: true, ...submitReview(db, r) }; }
      catch (e) { return { id: r.id, ok: false, error: (e as Error).message }; }
    });
    return c.json({ results });
  });

  // ----- Items and cards -----
  app.post("/items", async (c) => {
    const b = z.object({
      kind, ref: z.string().min(1).max(32), dimensions: z.array(dimension).optional(), skip: z.array(dimension).optional(),
    }).parse(await c.req.json());
    checkRef(db, b.kind, b.ref);
    let addedKanji: string[] = [];
    if (b.kind === "kanji") studyKanji(db, b.ref, { dimensions: b.dimensions });
    else if (b.kind === "vocab") addedKanji = studyWord(db, Number(b.ref), { dimensions: b.dimensions }).addedKanji;
    else addItem(db, b.kind, b.ref, { dimensions: b.dimensions });
    return c.json({ addedKanji, cards: itemCards(db, b.kind, b.ref).map((x) => ({ id: x.id, dimension: x.dimension, mastery: mastery(x) })) });
  });
  app.post("/items/bulk", async (c) => {
    const b = z.object({ kind: z.literal("kanji"), refs: z.array(z.string().min(1).max(4)).max(500) }).parse(await c.req.json());
    let added = 0;
    for (const ref of b.refs) {
      if (!db.prepare(`SELECT 1 FROM kanji WHERE literal = ?`).get(ref)) continue;
      studyKanji(db, ref);
      added++;
    }
    return c.json({ added });
  });
  // Opt in to a kanji's readings (or any other skill) for every kanji you study at once.
  app.post("/items/kanji/all-cards", async (c) => {
    const b = z.object({ dimensions: z.array(z.enum(["kanji_onyomi", "kanji_kunyomi", "kanji_writing"])).min(1) }).parse(await c.req.json());
    const refs = (db.prepare(`SELECT ref FROM items WHERE kind = 'kanji'`).all() as { ref: string }[]).map((r) => r.ref);
    for (const ref of refs) studyKanji(db, ref, { dimensions: b.dimensions });
    return c.json({ kanji: refs.length });
  });
  // Same for words: e.g. turn on listening or in-a-sentence cards for every word you study.
  app.post("/items/vocab/all-cards", async (c) => {
    const b = z.object({ dimensions: z.array(z.enum(["vocab_recall", "vocab_listening", "vocab_cloze", "vocab_context"])).min(1) }).parse(await c.req.json());
    const refs = (db.prepare(`SELECT ref FROM items WHERE kind = 'vocab'`).all() as { ref: string }[]).map((r) => r.ref);
    for (const ref of refs) addItem(db, "vocab", ref, { dimensions: b.dimensions });
    return c.json({ words: refs.length });
  });

  // ----- Word path (word-first learning) -----
  app.get("/path/next", (c) => c.json(nextWords(db, {
    level: Number(c.req.query("level")) || undefined, limit: Number(c.req.query("limit") ?? 20), offset: Number(c.req.query("offset") ?? 0),
  })));
  app.post("/path/add", async (c) => {
    const b = z.object({ count: z.number().int().min(1).max(100), level: z.number().int().min(1).max(5).optional() }).parse(await c.req.json());
    return c.json(addNextWords(db, b.count, { level: b.level }));
  });
  app.get("/path/coverage", (c) => c.json(coverage(db)));
  app.patch("/items/:kind/:ref", async (c) => {
    const b = z.object({ notes: z.string().max(20000) }).parse(await c.req.json());
    if (c.req.param("kind") === "note") throw new HttpError(400, "Edit your own cards from Cards.");
    const r = db.prepare(`UPDATE items SET notes = ? WHERE kind = ? AND ref = ?`).run(b.notes, kind.parse(c.req.param("kind")), c.req.param("ref"));
    if (!r.changes) throw new HttpError(404, "Not studying this item");
    return c.json({ ok: true });
  });
  app.delete("/items/:kind/:ref", (c) => {
    removeItem(db, kind.parse(c.req.param("kind")), c.req.param("ref"));
    return c.json({ ok: true });
  });
  app.patch("/cards/:id", async (c) => {
    const b = z.object({ status: z.enum(["active", "suspended", "known"]) }).parse(await c.req.json());
    setCardStatus(db, Number(c.req.param("id")), b.status);
    return c.json({ ok: true });
  });
  // Add one more dimension (e.g. writing) to an item already being studied.
  app.post("/items/:kind/:ref/cards", async (c) => {
    const b = z.object({ dimension }).parse(await c.req.json());
    const k = kind.parse(c.req.param("kind"));
    checkRef(db, k, c.req.param("ref"));
    addItem(db, k, c.req.param("ref"), { dimensions: [b.dimension] });
    return c.json({ ok: true });
  });

  // ----- Kanji -----
  // ----- Radicals (server/radicals.ts): studied only when you choose to -----
  app.get("/radicals", (c) => c.json({ radicals: listRadicals(db), due: queue(db, { kind: "radical", limit: 0 }).dueTotal }));
  app.get("/radicals/:radical", (c) => {
    const d = radicalDetail(db, c.req.param("radical"));
    if (!d) throw new HttpError(404, "Unknown radical");
    return c.json(d);
  });
  app.post("/radicals/next", async (c) => {
    const b = z.object({ count: z.number().int().min(1).max(20) }).parse(await c.req.json());
    return c.json({ added: studyNextRadicals(db, b.count) });
  });

  app.get("/kanji", (c) => c.json(listKanji(db, {
    filter: c.req.query("filter") as never, value: Number(c.req.query("value")) || undefined, q: c.req.query("q"),
    limit: Number(c.req.query("limit") ?? 120), offset: Number(c.req.query("offset") ?? 0),
  })));
  app.get("/kanji/recommend", (c) => c.json(recommend(db, Number(c.req.query("limit") ?? 12))));
  app.get("/kanji/:literal", (c) => {
    const d = kanjiDetail(db, c.req.param("literal"));
    return d ? c.json(d) : c.json({ error: "Unknown kanji" }, 404);
  });
  app.get("/graph/:literal", (c) => c.json(graphFor(db, c.req.param("literal"), { words: c.req.query("words") === "1" })));

  // ----- Dictionary and vocabulary -----
  app.get("/dict/search", (c) => c.json(search(db, c.req.query("q") ?? "", Number(c.req.query("limit") ?? 30))));
  app.get("/words/:id", (c) => {
    const id = Number(c.req.param("id"));
    const w = getWord(db, id);
    if (!w) return c.json({ error: "Unknown word" }, 404);
    return c.json(wordDetail(db, id, w.word, w.common));
  });
  app.get("/vocab", (c) => {
    const ids = (db.prepare(`SELECT ref FROM items WHERE kind = 'vocab' ORDER BY created_at DESC LIMIT 2000`).all() as { ref: string }[])
      .map((r) => Number(r.ref));
    const words = wordSummaries(db, ids);
    // Native recordings of the words themselves, for listening practice.
    const audio = wordAudioForMany(db, words.map((w) => ({ id: w.id, reading: w.reading })));
    return c.json(words.map((w) => ({ ...w, audio: audio.get(w.id) ?? null })));
  });

  // ----- Grammar -----
  app.get("/grammar", (c) => c.json(listGrammar(db, Number(c.req.query("level")) || undefined)));
  // Automatic furigana for the Tatoeba examples on grammar pages and cards.
  app.post("/grammar/example-furigana", async (c) => {
    const { texts } = z.object({ texts: z.array(z.string().max(500)).max(40) }).parse(await c.req.json());
    return c.json(await Promise.all(texts.map((t) => exampleFurigana(db, t))));
  });
  // Furigana for the list's titles (checked readings; N5 only so far).
  app.get("/grammar/readings", (c) => {
    const level = Number(c.req.query("level"));
    return c.json(level === 5 ? readingsIn(db, 5, listGrammar(db, 5).flatMap((g) => [g.pattern, g.meaning])) : {});
  });
  app.post("/grammar/:id/check", async (c) => {
    const b = z.object({ status: z.enum(["reviewed", "flagged", "unreviewed"]), note: z.string().max(2000).optional() }).parse(await c.req.json());
    const check = setGrammarCheck(db, c.req.param("id"), b.status, b.note);
    return check ? c.json(check) : c.json({ error: "No such grammar point" }, 404);
  });
  app.get("/grammar/:id", (c) => {
    const g = grammarDetail(db, c.req.param("id"));
    return g ? c.json({ ...g, readings: detailReadings(db, g) }) : c.json({ error: "Unknown grammar point" }, 404);
  });

  // ----- Feature modules (one file each under server/routes) -----
  app.route("/reader", readerRoutes(db));
  app.route("/jlpt", jlptRoutes(db));
  app.route("/study", studyRoutes(db));
  app.route("/userdict", userdictRoutes(db));
  app.route("/inbox", inboxRoutes(db));
  app.route("/kana", kanaRoutes(db));
  app.route("/basics", basicsRoutes(db));
  app.route("/speakdrills", speakingRoutes(db));
  app.route("/flash", flashRoutes(db));
  app.route("/drills", savedDrillRoutes(db));
  app.route("/convo", convoRoutes(db));
  app.route("/progress", progressRoutes(db));
  app.route("/kansai", kansaiRoutes(db));
  app.route("/exams", examRoutes(db));
  app.route("/sync", syncRoutes(db));

  // ----- Settings, data -----
  app.get("/settings", (c) => c.json(getSettings(db)));
  app.patch("/settings", async (c) => {
    let out;
    try { out = updateSettings(db, await c.req.json()); }
    catch (e) { throw new HttpError(400, (e as Error).message); }
    await refreshScheduler(db); // a new target retention applies from the next answer
    return c.json(out);
  });
  app.get("/audit", (c) => c.json((db.prepare(`SELECT * FROM audit_log ORDER BY id DESC LIMIT 100`).all() as { payload: string }[])
    .map((r) => ({ ...r, payload: JSON.parse(r.payload) }))));
  app.get("/sources", (c) => c.json(db.prepare(`SELECT * FROM sources ORDER BY id`).all()));
  app.get("/export", (c) => {
    c.header("Content-Disposition", `attachment; filename="japanese-hq-${new Date().toISOString().slice(0, 10)}.json"`);
    return c.json(exportLearnerData(db));
  });
  app.get("/export/reviews.csv", (c) => {
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="japanese-hq-reviews.csv"`);
    return c.body(reviewLogCsv(db));
  });
  app.post("/backup", (c) => c.json({ file: backup(db) }));

  return app;
}

export function checkRef(db: DB, k: ItemKind, ref: string) {
  const ok = k === "note" ? noteContent(db, ref) : k === "convo" ? convoExists(db, ref) : k === "radical" ? radicalExists(db, ref) : k === "kanji"
    ? db.prepare(`SELECT 1 FROM kanji WHERE literal = ?`).get(ref)
    : k === "grammar"
      ? db.prepare(`SELECT 1 FROM grammar_points WHERE id = ?`).get(ref)
      : k === "kana"
        ? kanaInfo(ref)
        : /^\d+$/.test(ref) && db.prepare(`SELECT 1 FROM dict_entries WHERE id = ?`).get(Number(ref));
  if (!ok) throw new HttpError(404, `Unknown ${k} ${ref}`);
}

// What a review card needs to render its prompt and answer.
function withContent(db: DB, card: QueueCard & { intervals?: Record<number, number> }) {
  const base = { id: card.id, dimension: card.dimension, kind: card.kind, ref: card.ref, state: card.state, dueAt: card.due_at, intervals: card.intervals };
  if (card.kind === "kanji") {
    const d = kanjiDetail(db, card.ref);
    if (!d) return null;
    return { ...base, kanji: { literal: d.literal, meanings: d.meanings, on: d.on, kun: d.kun, strokes: d.strokes,
      elements: d.elements, notes: d.notes, words: d.words.filter((w) => w.common).slice(0, 4),
      readings: d.readings.map((r) => ({ ...r, words: r.words.slice(0, 3) })), strokePaths: d.strokePaths,
      lookalikes: d.lookalikes.map((l) => ({ literal: l.literal, meanings: l.meanings.slice(0, 2) })), parts: partsOf(db, card.ref) } };
  }
  if (card.kind === "radical") {
    const radical = radicalCardContent(db, card.ref);
    return radical && { ...base, radical };
  }
  if (card.kind === "grammar") return { ...base, grammar: grammarCardContent(db, card.ref) };
  if (card.kind === "note") {
    const note = noteContent(db, card.ref);
    if (!note) return null;
    return { ...base, note: note.type === "basic" ? note : { ...note, parts: clozeParts(note.text, note.n) } };
  }
  if (card.kind === "kana") return base; // rendered client-side from shared/kana.ts
  if (card.kind === "convo") {
    // A question you deleted on another device leaves no card to show here.
    const convo = getConvo(db, card.ref);
    return convo && { ...base, convo };
  }
  // A word synced from another device can be missing from this device's dictionary (the phone
  // keeps a smaller one): such cards are skipped here and reviewed where the word exists.
  const w = getWord(db, Number(card.ref));
  if (!w) return null;
  return { ...base, word: wordDetail(db, Number(card.ref), w.word, w.common) };
}

