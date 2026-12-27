// Conjugation drill: words come from the learner's own list first, then the N5/N4 path; the class
// comes from JMdict's part-of-speech tags and every answer from the rules in conjugate.ts.
import { toHiragana } from "wanakana";
import { json, type DB } from "../core/db.ts";
import { HttpError } from "../srs.ts";
import { headword } from "../dict.ts";
import { kataToHira } from "../reader.ts";
import type { JmdictWord } from "../../shared/model.ts";
import { classOf, conjugate, explain, formLabel, formsFor, groupOf, GROUP_LABEL, type ConjClass, type Form, type Group } from "./conjugate.ts";
import { logPractice, rng, shuffle } from "./log.ts";
import { fromLevel } from "../pathWords.ts";

export interface ConjWord {
  id: number; text: string; reading: string; gloss: string; cls: ConjClass; group: Group;
  spellings: string[]; readings: string[]; // every written form and kana reading to conjugate for accepted answers
}

const HIDDEN = new Set(["rK", "sK", "iK", "oK", "ik", "ok", "sk", "rk"]);

export function toConjWord(id: number, w: JmdictWord): ConjWord | null {
  const cls = classOf(w.sense[0]?.partOfSpeech ?? []);
  if (!cls) return null;
  const readings = w.kana.filter((k) => !k.tags.some((t) => HIDDEN.has(t))).map((k) => k.text);
  const spellings = w.kanji.filter((k) => !k.tags.some((t) => HIDDEN.has(t))).map((k) => k.text);
  if (!readings.length) return null;
  const text = headword(w);
  // The kana reading must conjugate with the rules (e.g. a v5k word must end in く).
  try { conjugate(readings[0], cls, "polite"); } catch { return null; }
  return {
    id, text, reading: readings[0], cls, group: groupOf(cls), spellings, readings,
    gloss: w.sense.slice(0, 2).map((s) => s.gloss.slice(0, 3).map((g) => g.text).join(", ")).join("; "),
  };
}

const norm = (s: string) => kataToHira(toHiragana(s.normalize("NFKC").replace(/[\s　。．.]/g, ""), { passRomaji: false }));

// Every accepted answer: the conjugated readings plus each written form that conjugates cleanly.
export function acceptedAnswers(w: ConjWord, form: Form): { main: string; mainReading: string; all: string[] } {
  const all: string[] = [];
  const add = (t: string) => { try { all.push(...conjugate(t, w.cls, form)); } catch { /* spelling doesn't fit the rule (e.g. no okurigana) */ } };
  w.readings.forEach(add);
  w.spellings.forEach(add);
  const mainReading = conjugate(w.reading, w.cls, form)[0];
  let main = mainReading;
  try { main = conjugate(w.text, w.cls, form)[0]; } catch { /* headword without kana ending: show the reading */ }
  return { main, mainReading, all: [...new Set(all.map(norm))] };
}

export function checkAnswer(w: ConjWord, form: Form, answer: string) {
  return acceptedAnswers(w, form).all.includes(norm(answer));
}

const display = (w: ConjWord) => (w.cls === "vs" ? { text: w.text + "する", reading: w.reading + "する" } : { text: w.text, reading: w.reading });

function loadWords(db: DB, sql: string, ...args: (string | number)[]) {
  return (db.prepare(sql).all(...args) as { id: number; data: string }[]).flatMap((r) => {
    const w = toConjWord(r.id, json<JmdictWord>(r.data));
    return w ? [w] : [];
  });
}
const pathCache = new WeakMap<DB, ConjWord[]>();
function pathWords(db: DB) {
  let p = pathCache.get(db);
  if (!p) pathCache.set(db, (p = loadWords(db, `SELECT e.id, e.data FROM dict_entries e WHERE ${fromLevel(4)}`)));
  return p;
}
function studiedWords(db: DB) {
  return loadWords(db, `SELECT e.id, e.data FROM items i JOIN dict_entries e ON e.id = CAST(i.ref AS INTEGER) WHERE i.kind = 'vocab'`);
}
export function conjWord(db: DB, id: number) {
  const r = db.prepare(`SELECT id, data FROM dict_entries WHERE id = ?`).get(id) as { id: number; data: string } | undefined;
  return r ? toConjWord(r.id, json<JmdictWord>(r.data)) : null;
}

export interface ConjQuestionOpts { seed?: number; mode?: "type" | "listen"; forms?: Form[]; groups?: Group[]; wordId?: number }

export function conjugationQuestion(db: DB, o: ConjQuestionOpts = {}) {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rand = rng(seed);
  const mode = o.mode ?? "type";
  const wanted = (o.forms?.length ? o.forms : null);
  const usable = (w: ConjWord) => (!o.groups?.length || o.groups.includes(w.group)) &&
    formsFor(w.cls).some((f) => (mode === "listen" || f !== "dict") && (!wanted || wanted.includes(f)));
  let word: ConjWord | null = null;
  if (o.wordId) {
    word = conjWord(db, o.wordId);
    if (!word) throw new HttpError(404, "Not a verb or adjective this drill can conjugate");
  } else {
    const studied = studiedWords(db).filter(usable);
    const path = pathWords(db).filter(usable);
    const pool = studied.length && (rand() < 0.7 || !path.length) ? studied : path;
    if (!pool.length) throw new HttpError(404, "No words match these filters");
    // Pick a word class first so the many する-nouns don't crowd out verbs and adjectives.
    const groups = [...new Set(pool.map((w) => w.group))];
    const g = groups[Math.floor(rand() * groups.length)];
    const inGroup = pool.filter((w) => w.group === g);
    word = inGroup[Math.floor(rand() * inGroup.length)];
  }
  const forms = formsFor(word.cls).filter((f) => (mode === "listen" || f !== "dict") && (!wanted || wanted.includes(f)));
  if (!forms.length) throw new HttpError(400, "None of the chosen forms apply to this word");
  const form = forms[Math.floor(rand() * forms.length)];
  const base = {
    seed, mode, wordId: word.id, word: { ...display(word), gloss: word.gloss }, form, label: formLabel(form, word.group),
  };
  if (mode === "type") return base;
  // Listening: the reading is spoken; the choices never include another form that sounds the same
  // (ichidan potential = passive: 食べられる).
  const spoken = conjugate(word.reading, word.cls, form)[0];
  const others = shuffle(formsFor(word.cls).filter((f) => f !== form && !conjugate(word!.reading, word!.cls, f).includes(spoken)), rand).slice(0, 3);
  return {
    ...base, speak: spoken,
    choices: shuffle([form, ...others], rand).map((f) => ({ form: f, ...formLabel(f, word!.group) })),
  };
}

export function answerConjugation(db: DB, a: { wordId: number; form: Form; mode: "type" | "listen"; answer: string; ms?: number }) {
  const w = conjWord(db, a.wordId);
  if (!w) throw new HttpError(404, "Unknown word");
  if (!formsFor(w.cls).includes(a.form)) throw new HttpError(400, "Form does not apply to this word");
  const acc = acceptedAnswers(w, a.form);
  let correct: boolean;
  let key: string;
  if (a.mode === "listen") {
    // Correct when the chosen form sounds like what was played.
    const chosen = a.answer as Form;
    if (!formsFor(w.cls).includes(chosen)) throw new HttpError(400, "Unknown form");
    correct = chosen === a.form || conjugate(w.reading, w.cls, chosen).includes(acc.mainReading);
    key = `listen:${a.form}`;
  } else {
    correct = acc.all.includes(norm(a.answer));
    key = `${a.form}:${w.group}`;
  }
  logPractice(db, { drill: "conjugation", key, correct, answer: a.answer.slice(0, 200), expected: acc.mainReading, ms: a.ms });
  let explanation: string;
  try { explanation = explain(w.text, w.cls, a.form); } catch { explanation = explain(w.reading, w.cls, a.form); }
  return {
    correct, expected: acc.main, expectedReading: acc.mainReading,
    accepted: [...new Set([...conjugate(w.reading, w.cls, a.form), ...(() => { try { return conjugate(w.text, w.cls, a.form); } catch { return []; } })()])],
    explanation, group: w.group, groupLabel: GROUP_LABEL[w.group], label: formLabel(a.form, w.group),
  };
}
