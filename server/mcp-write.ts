// MCP write tools (Phase 7). Rules: every input is validated with zod; nothing accepts SQL; every
// change is recorded in audit_log (actor 'mcp') inside the same transaction as the change; anything
// that deletes learning data requires confirm: true. AI-written content is stored labelled as such.
import { z } from "zod";
import { tx, type DB } from "./core/db.ts";
import { addItem, itemCards, removeItem, setCardStatus } from "./srs.ts";
import { studyKanji, studyWord, addNextWords } from "./learn.ts";
import { resolveEntry } from "./routes/ankiconnect.ts";
import { updateSettings, DEFAULT_SETTINGS, type Settings } from "./settings.ts";
import { isKanji } from "./import/components.ts";
import { DIMENSIONS, type Dimension } from "../shared/model.ts";
import { SUBJECTS, setPlan, scalePlan, clearPlan, today } from "./study.ts";
import { SECTIONS, DISCLAIMER, createTest } from "./jlpt.ts";
import { ToolError, type ToolDef } from "./mcp-tools.ts";
import { saveCheck } from "./convo.ts";
import { HttpError } from "./srs.ts";

const dimension = z.enum(Object.keys(DIMENSIONS) as [Dimension, ...Dimension[]]);
const kind = z.enum(["kanji", "vocab", "grammar"]);
const kanjiLiteral = z.string().refine((s) => [...s].length === 1 && isKanji(s), "Must be a single kanji character");

export interface WriteToolDef<S extends z.ZodRawShape = z.ZodRawShape> extends ToolDef<S> {
  destructive?: boolean;
}
function tool<S extends z.ZodRawShape>(def: WriteToolDef<S>): WriteToolDef<S> {
  return def;
}

export function audit(db: DB, action: string, payload: unknown, actor = "mcp") {
  db.prepare(`INSERT INTO audit_log (at, actor, action, payload) VALUES (?,?,?,?)`).run(Date.now(), actor, action, JSON.stringify(payload));
}

// Runs a change and its audit row atomically.
export function audited<T>(db: DB, action: string, payload: unknown, fn: () => T): T {
  return tx(db, () => {
    const out = fn();
    audit(db, action, { input: payload, result: out });
    return out;
  });
}

function itemId(db: DB, k: string, ref: string) {
  const r = db.prepare(`SELECT id FROM items WHERE kind = ? AND ref = ?`).get(k, ref) as { id: number } | undefined;
  if (!r) throw new ToolError(`Not studying ${k} ${ref}. Add it first.`);
  return r.id;
}

// "today", "tomorrow", "yesterday" or YYYY-MM-DD, in the learner's study-day terms (rollover hour).
export const dayInput = z.string().regex(/^(today|tomorrow|yesterday|\d{4}-\d{2}-\d{2})$/, "Use today, tomorrow, yesterday or YYYY-MM-DD");
export function resolveDay(db: DB, day: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const base = today(db);
  const d = new Date(`${base}T12:00:00`);
  d.setDate(d.getDate() + (day === "tomorrow" ? 1 : day === "yesterday" ? -1 : 0));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const block = z.object({
  subject: z.enum(SUBJECTS), minutes: z.number().int().min(1).max(600), label: z.string().max(60).optional(), note: z.string().max(300).optional(),
});

export function writeTools(db: DB) {
  return {
    check_conversation_answer: tool({
      title: "Save a check of a conversation answer",
      description: "Record your check of one of the learner's conversation answers (from get_conversation_answers). verdict 'natural' = correct and natural as written; 'fix' = give the corrected answer, keeping their meaning and level (change as little as needed). notes: short English explanation of what was wrong or why it's fine; mention anything they said aloud that went wrong. Shown in the app labelled as checked by Claude (AI); the learner decides whether to use the correction. Pass the answer exactly as you read it: if it changed since, the check is refused.",
      input: {
        ref: z.string().min(1).max(80), answer: z.string().min(1).max(500),
        verdict: z.enum(["natural", "fix"]), corrected: z.string().max(500).optional(), notes: z.string().min(1).max(1000),
      },
      handler: (a) => audited(db, "check_conversation_answer", a, () => {
        try { return saveCheck(db, a.ref, a); } catch (e) { if (e instanceof HttpError) throw new ToolError(e.message); throw e; }
      }),
    }),

    create_practice_quiz: tool({
      title: "Create a JLPT-style practice quiz",
      description: `Create a practice test the learner takes in the app (Practice page). Sections: ${SECTIONS.join(", ")} (grammar is experimental). Questions are generated from JMdict/Tatoeba and weighted toward the learner's weak words. ${DISCLAIMER}`,
      input: {
        level: z.number().int().min(1).max(5), sections: z.array(z.enum(SECTIONS)).min(1).default([...SECTIONS]),
        count: z.number().int().min(1).max(100).default(20), timeLimitMinutes: z.number().int().min(1).max(180).optional(),
      },
      handler: ({ level, sections, count, timeLimitMinutes }) => audited(db, "create_practice_quiz", { level, sections, count, timeLimitMinutes }, () => {
        const t = createTest(db, { level, sections, count, timeLimit: timeLimitMinutes ? timeLimitMinutes * 60 : null, origin: "mcp" }) as { id: number; questions?: unknown[] };
        return { testId: t.id, questions: t.questions?.length, open: `/practice/test/${t.id}`, note: DISCLAIMER };
      }),
    }),

    set_study_plan: tool({
      title: "Set a day's study plan",
      description: `Replace one day's study blocks (time-based, no penalties). Subjects: ${SUBJECTS.join(", ")}. The day's template is left unchanged; use reset_study_plan to go back to it.`,
      input: { day: dayInput, blocks: z.array(block).max(30) },
      handler: ({ day, blocks }) => audited(db, "set_study_plan", { day, blocks }, () => setPlan(db, resolveDay(db, day), blocks, "mcp")),
    }),

    scale_study_plan: tool({
      title: "Fit a day's plan to a time budget",
      description: "Resize a day's plan to a total number of minutes. Prioritised subjects are kept whole (or get the extra time when growing); the others are trimmed proportionally. E.g. 'reduce tomorrow to 90 minutes, prioritise vocabulary, kanji and listening'.",
      input: { day: dayInput, totalMinutes: z.number().int().min(5).max(1440), prioritize: z.array(z.enum(SUBJECTS)).max(9).default([]) },
      handler: ({ day, totalMinutes, prioritize }) =>
        audited(db, "scale_study_plan", { day, totalMinutes, prioritize }, () => scalePlan(db, resolveDay(db, day), totalMinutes, prioritize, "mcp")),
    }),

    reset_study_plan: tool({
      title: "Reset a day to its template",
      description: "Drop a day's custom plan so it follows its weekday template again. Session history is not affected.",
      input: { day: dayInput },
      handler: ({ day }) => audited(db, "reset_study_plan", { day }, () => clearPlan(db, resolveDay(db, day))),
    }),

    add_words: tool({
      title: "Add words to study",
      description: "Start studying words. Give JMdict ids (from search_dictionary) and/or {expression, reading} pairs, which are matched exactly against JMdict (unmatched ones are reported, never invented). Each word gets meaning + reading cards (unless `dimensions` is given) and, by the learner's setting, a meaning card for each new kanji in it.",
      input: {
        ids: z.array(z.number().int().positive()).max(100).optional(),
        words: z.array(z.object({ expression: z.string().min(1).max(40), reading: z.string().max(40).optional() })).max(100).optional(),
        dimensions: z.array(dimension).optional(),
      },
      handler: ({ ids = [], words = [], dimensions }) => audited(db, "add_words", { ids, words, dimensions }, () => {
        const unmatched: string[] = [];
        const all = [...ids];
        for (const w of words) {
          const id = resolveEntry(db, w.expression, w.reading ?? "");
          if (id) all.push(id); else unmatched.push(w.reading ? `${w.expression}【${w.reading}】` : w.expression);
        }
        const added: { id: number; kanji: string[] }[] = [];
        for (const id of [...new Set(all)]) {
          if (!db.prepare(`SELECT 1 FROM dict_entries WHERE id = ?`).get(id)) { unmatched.push(String(id)); continue; }
          added.push({ id, kanji: studyWord(db, id, { origin: "mcp", dimensions }).addedKanji });
        }
        return { added, unmatched };
      }),
    }),

    add_next_path_words: tool({
      title: "Add next words from the path",
      description: "Add the next N words of the learner's path (JLPT-listed words, N5 first, by frequency; Waller lists, unofficial). Optionally restrict to one JLPT level.",
      input: { count: z.number().int().min(1).max(50), level: z.number().int().min(1).max(5).optional() },
      handler: ({ count, level }) => audited(db, "add_next_path_words", { count, level }, () => addNextWords(db, count, { level, origin: "mcp" })),
    }),

    add_kanji: tool({
      title: "Add kanji to study",
      description: "Start studying kanji. By default only the meaning card is created (readings are learned through words); pass dimensions to also drill on'yomi/kun'yomi/writing.",
      input: { literals: z.array(kanjiLiteral).min(1).max(100), dimensions: z.array(dimension).optional() },
      handler: ({ literals, dimensions }) => audited(db, "add_kanji", { literals, dimensions }, () => {
        for (const l of literals) studyKanji(db, l, { origin: "mcp", dimensions });
        return { added: literals };
      }),
    }),

    track_dimension: tool({
      title: "Track another skill",
      description: "Add one more learning dimension (e.g. kanji_onyomi, vocab_listening, vocab_cloze) to an item already being studied. Existing cards are untouched.",
      input: { kind, ref: z.string().min(1).max(32), dimension },
      handler: ({ kind: k, ref, dimension: d }) => audited(db, "track_dimension", { kind: k, ref, dimension: d }, () => {
        if (DIMENSIONS[d].kind !== k) throw new ToolError(`${d} is not a ${k} dimension`);
        itemId(db, k, ref);
        addItem(db, k, ref, { dimensions: [d], origin: "mcp" });
        return { ok: true };
      }),
    }),

    set_card_status: tool({
      title: "Mark known / suspend / resume",
      description: "Set one skill's card to active, suspended or known ('known' = the learner already knows it; it leaves the review queue without faking FSRS history).",
      input: { kind, ref: z.string().min(1).max(32), dimension, status: z.enum(["active", "suspended", "known"]) },
      handler: ({ kind: k, ref, dimension: d, status }) => audited(db, "set_card_status", { kind: k, ref, dimension: d, status }, () => {
        const card = itemCards(db, k, ref).find((c) => c.dimension === d);
        if (!card) throw new ToolError(`No ${d} card for ${k} ${ref}`);
        setCardStatus(db, card.id, status);
        return { cardId: card.id, status };
      }),
    }),

    update_notes: tool({
      title: "Update learning notes",
      description: "Replace or append to the learner's notes on a studied kanji, word or grammar point. Mark aiGenerated: true when the text was written by an AI so the app labels it.",
      input: {
        kind, ref: z.string().min(1).max(32), notes: z.string().min(1).max(10000),
        mode: z.enum(["append", "replace"]).default("append"), aiGenerated: z.boolean().default(false),
      },
      handler: ({ kind: k, ref, notes, mode, aiGenerated }) => audited(db, "update_notes", { kind: k, ref, mode, aiGenerated, length: notes.length }, () => {
        const id = itemId(db, k, ref);
        const text = aiGenerated ? `[AI-generated — verify] ${notes}` : notes;
        if (mode === "replace") db.prepare(`UPDATE items SET notes = ? WHERE id = ?`).run(text, id);
        else db.prepare(`UPDATE items SET notes = CASE WHEN notes = '' THEN ? ELSE notes || char(10) || ? END WHERE id = ?`).run(text, text, id);
        return { ok: true };
      }),
    }),

    save_sentence: tool({
      title: "Save a sentence",
      description: "Save a sentence the learner met (with source and context) to their mined sentences, optionally linked to JMdict word ids. Set aiGenerated: true for any sentence an AI wrote; it is then labelled and never presented as an authentic example.",
      input: {
        text: z.string().min(1).max(1000), translation: z.string().max(2000).optional(), source: z.string().max(300).optional(),
        sourceUrl: z.string().url().max(1000).optional(), context: z.string().max(2000).optional(),
        entryIds: z.array(z.number().int().positive()).max(20).default([]), aiGenerated: z.boolean().default(false),
      },
      handler: (a) => audited(db, "save_sentence", a, () => {
        const dup = db.prepare(`SELECT id FROM mined_sentences WHERE text = ?`).get(a.text) as { id: number } | undefined;
        if (dup) return { id: dup.id, duplicate: true };
        const r = db.prepare(
          `INSERT INTO mined_sentences (text, translation, source, source_url, context, entry_ids, origin, created_at) VALUES (?,?,?,?,?,?,?,?)`,
        ).run(a.text, a.translation ?? null, a.source ?? null, a.sourceUrl ?? null,
          JSON.stringify({ note: a.context ?? null, aiGenerated: a.aiGenerated }), JSON.stringify(a.entryIds), a.aiGenerated ? "mcp-ai" : "mcp", Date.now());
        return { id: Number(r.lastInsertRowid), duplicate: false };
      }),
    }),

    remove_item: tool({
      title: "Stop studying an item",
      description: "DESTRUCTIVE: removes a kanji/word/grammar item with all its cards and review history. Requires confirm: true. Prefer set_card_status 'suspended' to pause instead.",
      destructive: true,
      input: { kind, ref: z.string().min(1).max(32), confirm: z.literal(true) },
      handler: ({ kind: k, ref }) => audited(db, "remove_item", { kind: k, ref }, () => {
        const id = itemId(db, k, ref);
        const reviews = (db.prepare(`SELECT count(*) n FROM review_logs r JOIN cards c ON c.id = r.card_id WHERE c.item_id = ?`).get(id) as { n: number }).n;
        removeItem(db, k, ref);
        return { removed: `${k} ${ref}`, reviewsDeleted: reviews };
      }),
    }),

    update_settings: tool({
      title: "Update study settings",
      description: `Change study settings. Keys: ${Object.keys(DEFAULT_SETTINGS).join(", ")}.`,
      input: {
        newPerDay: z.number().int().min(0).max(500).optional(), maxReviewsPerDay: z.number().int().min(0).max(5000).optional(),
        rolloverHour: z.number().int().min(0).max(23).optional(), kanjiReadingCards: z.boolean().optional(), autoAddKanji: z.boolean().optional(), newInOrder: z.boolean().optional(),
        dictionaryProfile: z.enum(["assisted", "monolingual", "immersion"]).optional(), furigana: z.enum(["always", "unknown", "never"]).optional(), typeMeanings: z.boolean().optional(),
      },
      handler: (patch) => audited(db, "update_settings", patch, () => {
        const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<Settings>;
        if (!Object.keys(clean).length) throw new ToolError("Nothing to change");
        return updateSettings(db, clean);
      }),
    }),

  };
}

