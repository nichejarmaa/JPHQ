// MCP tool and resource definitions, kept free of transport code so tests can call them directly.
// Read tools; write tools live in mcp-write.ts. Every tool reuses the domain modules; none accepts SQL.
import { z } from "zod";
import type { DB } from "./core/db.ts";
import { search, getWord, wordSummaries, headword } from "./dict.ts";
import { kanjiDetail, kanjiSummaries, graphFor, recommend } from "./kanji.ts";
import { queue, weakCards, mastery, itemCards } from "./srs.ts";
import { dashboard } from "./stats.ts";
import { getSettings } from "./settings.ts";
import { reviewHistory } from "./history.ts";
import { isKanji } from "./import/components.ts";
import { nextWords, coverage } from "./learn.ts";
import { listGrammar, grammarDetail } from "./grammar.ts";
import { lookupUserDicts } from "./routes/userdict.ts";
import { getPlan, listTemplates, studyStats, currentSession } from "./study.ts";
import { dayInput, resolveDay } from "./mcp-write.ts";
import { readiness, history as practiceHistory } from "./jlpt.ts";
import { DIMENSIONS, NON_COMPOSITIONAL_TAGS } from "../shared/model.ts";
import { recentAnswers, spokenAttempts } from "./convo.ts";
import { getNotepad } from "./notepad.ts";

export class ToolError extends Error {}

const kanjiLiteral = z.string().refine((s) => [...s].length === 1 && isKanji(s), "Must be a single kanji character, e.g. 火");
const kind = z.enum(["kanji", "vocab"]);

// Tool shape: a zod raw shape for input plus a handler returning plain JSON-able data.
export interface ToolDef<S extends z.ZodRawShape = z.ZodRawShape> {
  title: string;
  description: string;
  input: S;
  handler: (args: z.infer<z.ZodObject<S>>) => unknown;
}
function tool<S extends z.ZodRawShape>(def: ToolDef<S>): ToolDef<S> {
  return def;
}

export function tools(db: DB) {
  return {
    search_dictionary: tool({
      title: "Search dictionary",
      description: "Search JMdict by Japanese (kanji/kana), romaji (converted to kana) or English gloss. Common words rank first. Returns id, headword, reading, gloss and the learner's per-dimension mastery.",
      input: { query: z.string().min(1).max(100), limit: z.number().int().min(1).max(50).default(15) },
      handler: ({ query, limit }) => search(db, query, limit),
    }),

    get_kanji: tool({
      title: "Get kanji",
      description: "Full entry for one kanji: meanings, on/kun readings, strokes, school grade, newspaper frequency rank, pre-2010 JLPT level (not an N-level), elements, kanji sharing elements, common words, learner notes and per-dimension mastery (meaning, on'yomi, kun'yomi, writing tracked separately).",
      input: { literal: kanjiLiteral },
      handler: ({ literal }) => {
        const d = kanjiDetail(db, literal);
        if (!d) throw new ToolError(`No KANJIDIC2 entry for ${literal}`);
        return {
          ...d,
          elements: d.elements.map((e) => ("component" in e ? `${e.literal} (component)` : `${e.literal} ${e.meanings[0] ?? ""}`)),
          siblings: d.siblings.map((s) => `${s.literal} ${s.meanings[0] ?? ""}`),
          usedIn: d.usedIn.map((s) => `${s.literal} ${s.meanings[0] ?? ""}`),
          words: d.words.slice(0, 15),
          note: "jlptOld is KANJIDIC2's pre-2010 JLPT level (1-4); there are no official N-level kanji lists.",
        };
      },
    }),

    get_word: tool({
      title: "Get word",
      description: "Full JMdict entry for a word id (from search_dictionary): all forms, readings, senses with part of speech, Tatoeba example sentences (with sentence ids), kanji breakdown, composition warnings (ateji / jukujikun), and the learner's cards and notes.",
      input: { id: z.number().int().positive() },
      handler: ({ id }) => {
        const w = getWord(db, id);
        if (!w) throw new ToolError(`No JMdict entry ${id}. Use search_dictionary to find ids.`);
        const flags = new Set([...w.word.kanji.flatMap((k) => k.tags), ...w.word.kana.flatMap((k) => k.tags)]);
        const chars = [...new Set(w.word.kanji.flatMap((k) => [...k.text].filter(isKanji)))];
        return {
          id, headword: headword(w.word), common: w.common,
          forms: w.word.kanji.map((k) => k.text), readings: w.word.kana.map((k) => k.text),
          senses: w.word.sense.map((s) => ({
            pos: s.partOfSpeech, gloss: s.gloss.map((g) => g.text), misc: s.misc, info: s.info,
            examples: (s.examples ?? []).map((e) => ({
              ja: e.sentences.find((x) => x.lang === "jpn")?.text, en: e.sentences.find((x) => x.lang === "eng")?.text,
              source: `${e.source.type}:${e.source.value}`,
            })),
          })),
          kanji: kanjiSummaries(db, chars).map((k) => ({ literal: k.literal, meanings: k.meanings, mastery: k.mastery })),
          compositionNotes: Object.entries(NON_COMPOSITIONAL_TAGS).filter(([t]) => flags.has(t)).map(([, n]) => n),
          cards: itemCards(db, "vocab", String(id)).map((c) => ({ dimension: c.dimension, status: c.status, mastery: mastery(c), due: new Date(c.due_at).toISOString() })),
          source: "JMdict (EDRDG, CC BY-SA 4.0); examples from Tatoeba (CC BY 2.0 FR)",
        };
      },
    }),

    get_related_kanji: tool({
      title: "Get related kanji",
      description: "The kanji graph neighbourhood of one kanji: its KRADFILE elements, frequent kanji sharing each element, kanji that contain it, and kanji it forms common compound words with (with the word). Includes the learner's meaning and reading mastery for each.",
      input: { literal: kanjiLiteral },
      handler: ({ literal }) => {
        const g = graphFor(db, literal);
        if (!g.nodes.length) throw new ToolError(`No KANJIDIC2 entry for ${literal}`);
        const node = new Map(g.nodes.map((n) => [n.id, n]));
        const center = `k:${literal}`;
        const describe = (id: string) => {
          const n = node.get(id)!;
          return { char: n.label, kind: n.kind, meaning: n.meaning ?? null, freq: n.freq ?? null, meaningMastery: n.mastery ?? null, readingMastery: n.readingMastery ?? null };
        };
        // graphFor writes element edges as (kanji that contains) -> (element).
        const elements = g.edges.filter((e) => e.kind === "element" && e.source === center).map((e) => e.target);
        return {
          kanji: describe(center),
          elements: elements.map((id) => ({
            ...describe(id),
            sharedBy: g.edges.filter((e) => e.kind === "element" && e.target === id && e.source !== center).map((e) => node.get(e.source)!.label),
          })),
          usedIn: g.edges.filter((e) => e.kind === "element" && e.target === center).map((e) => describe(e.source)),
          compounds: g.edges.filter((e) => e.kind === "compound").map((e) => ({ with: describe(e.source === center ? e.target : e.source), word: e.label })),
          source: "KRADFILE elements, KANJIDIC2 frequency, JMdict common words",
        };
      },
    }),

    recommend_kanji: tool({
      title: "Recommend kanji",
      description: "Kanji not yet being studied, ranked by newspaper frequency, number of common words, reuse as a building block, and how many almost-readable common words they would complete. Each comes with plain-language reasons.",
      input: { limit: z.number().int().min(1).max(50).default(10) },
      handler: ({ limit }) => recommend(db, limit).map((k) => ({ literal: k.literal, meanings: k.meanings, on: k.on, kun: k.kun, freq: k.freq, score: k.score, reasons: k.reasons })),
    }),

    get_study_stats: tool({
      title: "Get study stats",
      description: "Learning progress per dimension (kanji meaning / on'yomi / kun'yomi / writing, vocab meaning / reading / recall) as counts of known, mature, young, learning and unseen cards; today's reviews and review time (ms), and drill answers and drill time beside them (drills, drillMs; reviews never include drills); true retention over 7 and 30 days; 14-day review forecast; study per day for 14 days (minutes = reviews, drillMinutes = drills; add them for total study time, but not the timed sessions of get_study_time, which cover the same minutes).",
      input: {},
      handler: () => dashboard(db),
    }),

    get_due_summary: tool({
      title: "Get due summary",
      description: "How much is waiting right now: due reviews, new cards still allowed today, whether the daily review limit is reached, and due counts per dimension.",
      input: {},
      handler: () => {
        const q = queue(db, { limit: 1 });
        const d = dashboard(db);
        return {
          dueNow: q.dueTotal, newAvailableToday: q.newAvailable, reviewLimitReached: q.reviewLimitReached,
          byDimension: Object.fromEntries(d.dimensions.map((x) => [x.dimension, { due: x.due, unseen: x.unseen }])),
          next7Days: d.forecast.slice(0, 7),
        };
      },
    }),

    get_weak_areas: tool({
      title: "Get weak areas",
      description: "Cards the learner fails most (highest share of 'Again' ratings), with the dimension that is weak. Practising these in the app uses practice mode, which never changes their FSRS schedule.",
      input: { limit: z.number().int().min(1).max(100).default(20) },
      handler: ({ limit }) => weakCards(db, limit).map((c) => ({
        kind: c.kind, ref: c.ref, dimension: c.dimension, dimensionLabel: DIMENSIONS[c.dimension]?.label,
        agains: c.agains, reviews: c.reviews, mastery: mastery(c), label: c.kind === "vocab" ? wordSummaries(db, [Number(c.ref)])[0]?.text : c.ref,
      })),
    }),

    get_review_history: tool({
      title: "Get review history",
      description: "Individual reviews, newest first: item, dimension, rating (1 Again, 2 Hard, 3 Good, 4 Easy), mode (scheduled or practice), duration and FSRS stability before/after. For vocab, ref is the JMdict id.",
      input: {
        kind: kind.optional(), ref: z.string().min(1).max(32).optional(),
        days: z.number().int().min(1).max(3650).default(30), limit: z.number().int().min(1).max(500).default(100),
      },
      handler: (a) => reviewHistory(db, a),
    }),

    list_studied_items: tool({
      title: "List studied items",
      description: "Kanji or words the learner has added to study, newest first, with per-dimension mastery.",
      input: { kind, limit: z.number().int().min(1).max(500).default(100) },
      handler: ({ kind: k, limit }) => {
        const refs = (db.prepare(`SELECT ref FROM items WHERE kind = ? ORDER BY created_at DESC, id DESC LIMIT ?`).all(k, limit) as { ref: string }[]).map((r) => r.ref);
        return k === "kanji"
          ? kanjiSummaries(db, refs).map((s) => ({ literal: s.literal, meanings: s.meanings, mastery: s.mastery }))
          : wordSummaries(db, refs.map(Number));
      },
    }),

    get_learning_path: tool({
      title: "Get learning path",
      description: "The next words on the learner's word-first path, not yet studied: JLPT-listed words (Waller lists, unofficial; N5 first), most frequent first, with common words the lists miss mixed in. Those have onNoList: true and jlpt: null: call them 'common, on no list', never JLPT words; `level` only says which level's words they come with. Includes the kanji each word would newly introduce.",
      input: { limit: z.number().int().min(1).max(100).default(20), level: z.number().int().min(1).max(5).optional() },
      handler: ({ limit, level }) => nextWords(db, { limit, level }),
    }),

    get_jlpt_coverage: tool({
      title: "Get JLPT word coverage",
      description: "Per JLPT level (Waller lists, unofficial): words listed, being studied, and learned (meaning card graduated or marked known). Coverage of a list, not an exam score.",
      input: {},
      handler: () => coverage(db),
    }),

    list_grammar: tool({
      title: "List grammar points",
      description: "Grammar points at a commonly listed JLPT level, with the learner's mastery. Explanations are AI-drafted and unreviewed unless validation says otherwise; examples are real Tatoeba sentences.",
      input: { level: z.number().int().min(1).max(5) },
      handler: ({ level }) => listGrammar(db, level),
    }),

    get_grammar: tool({
      title: "Get grammar point",
      description: "One grammar point: pattern, meaning, formation, explanation (check sourceKind/validation — 'ai'/'unreviewed' means AI-drafted), contrasts with similar patterns, and real example sentences from Tatoeba.",
      input: { id: z.string().min(1).max(80) },
      handler: ({ id }) => grammarDetail(db, id) ?? (() => { throw new ToolError(`No grammar point ${id}. Use list_grammar.`); })(),
    }),

    lookup_user_dictionaries: tool({
      title: "Look up in the learner's dictionaries",
      description: "Definitions for a term from dictionaries the learner imported (e.g. a Japanese–Japanese dictionary), if any.",
      input: { term: z.string().min(1).max(40), reading: z.string().max(40).optional() },
      handler: ({ term, reading }) => lookupUserDicts(db, term, reading),
    }),

    get_mined_sentences: tool({
      title: "Get saved sentences",
      description: "Sentences the learner saved while reading or from Yomitan, newest first, with source and linked word ids. origin 'mcp-ai' marks AI-written sentences.",
      input: { limit: z.number().int().min(1).max(500).default(50) },
      handler: ({ limit }) => db.prepare(`SELECT * FROM mined_sentences ORDER BY id DESC LIMIT ?`).all(limit),
    }),

    get_reading_history: tool({
      title: "Get reading history",
      description: "Texts in the learner's reader library with progress and when they were last read.",
      input: { limit: z.number().int().min(1).max(200).default(30) },
      handler: ({ limit }) => db.prepare(
        `SELECT id, title, source, source_url, created_at, last_read_at, position, finished_at, length(body) chars FROM texts ORDER BY coalesce(last_read_at, created_at) DESC LIMIT ?`,
      ).all(limit),
    }),

    get_jlpt_readiness: tool({
      title: "Get JLPT readiness",
      description: "Readiness for one JLPT level from several separate signals (word-list coverage, reading retention, kanji meaning coverage, practice accuracy by section, timed vs untimed, grammar studied), each with its evidence, and a qualitative band. Includes reading and listening practice (original items and official workbook tests) and the latest full-test estimate. Not an official scaled score.",
      input: { level: z.number().int().min(1).max(5) },
      handler: ({ level }) => readiness(db, level),
    }),

    get_practice_history: tool({
      title: "Get practice test history",
      description: "Past JLPT-style practice tests (Japanese HQ originals) with raw percentage scores per section.",
      input: { limit: z.number().int().min(1).max(200).default(20) },
      handler: ({ limit }) => practiceHistory(db, limit),
    }),

    get_study_schedule: tool({
      title: "Get study schedule",
      description: "A day's planned study blocks (subject + minutes), whether they come from the day's own plan or its weekday template, plus the templates and any session running now.",
      input: { day: dayInput.default("today") },
      handler: ({ day }) => ({ plan: getPlan(db, resolveDay(db, day)), templates: listTemplates(db), currentSession: currentSession(db) }),
    }),

    get_study_time: tool({
      title: "Get study time",
      description: "Planned vs actual study minutes per subject per day over recent days (from timed sessions). Time is not effectiveness: pair with get_study_stats.",
      input: { days: z.number().int().min(1).max(90).default(14) },
      handler: ({ days }) => studyStats(db, days),
    }),

    get_conversation_answers: tool({
      title: "Get the learner's conversation answers",
      description: "The learner's own answers to conversation questions (Conversation page: everyday questions answered about themselves, then reviewed as cards), most recently answered or practised first, with what speech recognition heard when they said it aloud recently, and any earlier check. Use for requests like \"check my last few answers\"; then save each check with check_conversation_answer so it shows in the app.",
      input: { limit: z.number().int().min(1).max(50).default(10), uncheckedOnly: z.boolean().default(false) },
      handler: ({ limit, uncheckedOnly }) => ({
        answers: recentAnswers(db, { limit, uncheckedOnly }),
        note: "Answers are the learner's own Japanese and unchecked unless 'check' says otherwise. 'heard' is a speech recogniser's guess (Whisper on the PC, Android's recogniser on the phone): it may pick different kanji with the same reading; judge mistakes in what was said by reading, not kanji.",
      }),
    }),

    get_spoken_attempts: tool({
      title: "Get recent spoken attempts",
      description: "What speech recognition heard when the learner spoke into the app (conversation answers: key convo:<ref>; Speaking practice sentences: key sentence:<Tatoeba id>), against the text they meant, newest first. understood = the readings match at least 80%.",
      input: { limit: z.number().int().min(1).max(100).default(20) },
      handler: ({ limit }) => spokenAttempts(db, { limit }).map((a) => ({ ...a, at: new Date(a.at).toISOString() })),
    }),

    get_notepad: tool({
      title: "Read the learner's notepad",
      description: "The learner's notepad: one free-text note they keep open in the app on the PC and phone (synced), for words they heard, questions for later, things to look up or ask about. Read it when they mention their notes or notepad (\"what's in my notepad\", \"go through my notes\").",
      input: {},
      handler: () => {
        const n = getNotepad(db);
        return { text: n.text, updatedAt: n.at ? new Date(n.at).toISOString() : null };
      },
    }),

    get_audit_log: tool({
      title: "Get audit log",
      description: "Recent changes made by external tools (MCP write tools, Yomitan via AnkiConnect), newest first.",
      input: { limit: z.number().int().min(1).max(500).default(50) },
      handler: ({ limit }) => (db.prepare(`SELECT * FROM audit_log ORDER BY id DESC LIMIT ?`).all(limit) as { at: number; payload: string }[])
        .map((r) => ({ ...r, at: new Date(r.at).toISOString(), payload: JSON.parse(r.payload) })),
    }),
  };
}

export function resources(db: DB) {
  return {
    dashboard: { uri: "jhq://dashboard", title: "Dashboard", description: "Study stats per dimension, retention, forecast and today's activity.", read: () => dashboard(db) },
    settings: { uri: "jhq://settings", title: "Settings", description: "Daily limits, day rollover, word-first options, dictionary profile, furigana.", read: () => getSettings(db) },
    schedule: { uri: "jhq://study-schedule", title: "Study schedule", description: "Today's plan, templates and any running session.", read: () => ({ plan: getPlan(db, resolveDay(db, "today")), templates: listTemplates(db), currentSession: currentSession(db) }) },
    path: { uri: "jhq://path", title: "Learning path", description: "Next words on the word-first path and JLPT list coverage.", read: () => ({ next: nextWords(db, { limit: 30 }), coverage: coverage(db) }) },
    sources: {
      uri: "jhq://sources", title: "Sources and licences",
      description: "Provenance of all reference data: dataset, version, URL and licence.",
      read: () => db.prepare(`SELECT * FROM sources ORDER BY id`).all(),
    },
  };
}
