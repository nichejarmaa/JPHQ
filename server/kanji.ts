// Kanji details, the relationship graph and "what to learn next".
import { json, type DB } from "./core/db.ts";
import { masteryMap, itemCards, mastery } from "./srs.ts";
import { wordSummaries } from "./dict.ts";
import { isKanji } from "./import/components.ts";
import { displayPart, meaningPart, radicalName } from "./kanjiMeaning.ts";
import { levelSql } from "./pathWords.ts";
import type {
  Dimension, Graph, GraphEdge, GraphNode, KanjiData, KanjiSummary, Mastery,
} from "../shared/model.ts";

interface KanjiRow {
  literal: string; strokes: number | null; grade: number | null; freq: number | null; jlpt_old: number | null;
  radical: number | null; common_words: number; reuse: number; data: string;
}

function toSummary(r: KanjiRow, m: Partial<Record<Dimension, Mastery>> = {}): KanjiSummary {
  const d = json<KanjiData>(r.data);
  return {
    literal: r.literal, meanings: d.meanings, on: d.on, kun: d.kun, strokes: r.strokes, grade: r.grade,
    freq: r.freq, jlptOld: r.jlpt_old, mastery: m,
  };
}

function rows(db: DB, literals: string[]): KanjiRow[] {
  if (!literals.length) return [];
  return db.prepare(`SELECT * FROM kanji WHERE literal IN (${literals.map(() => "?").join(",")})`)
    .all(...literals) as unknown as KanjiRow[];
}

export function kanjiSummaries(db: DB, literals: string[]): KanjiSummary[] {
  const m = masteryMap(db, "kanji", literals);
  const byLit = new Map(rows(db, literals).map((r) => [r.literal, r]));
  return literals.flatMap((l) => (byLit.has(l) ? [toSummary(byLit.get(l)!, m.get(l))] : []));
}

export type KanjiListFilter = "frequent" | "studying" | "grade" | "jlpt_old" | "all";

export function listKanji(db: DB, o: { filter?: KanjiListFilter; value?: number; q?: string; limit?: number; offset?: number }) {
  const limit = Math.min(o.limit ?? 120, 500);
  const offset = o.offset ?? 0;
  let sql = `SELECT * FROM kanji`;
  const p: (string | number)[] = [];
  if (o.q) {
    const chars = [...o.q].filter(isKanji);
    if (chars.length) { sql += ` WHERE literal IN (${chars.map(() => "?").join(",")})`; p.push(...chars); }
    else { sql += ` WHERE data LIKE ?`; p.push(`%"${o.q.replace(/[%_"]/g, "")}%`); }
    sql += ` ORDER BY freq IS NULL, freq, common_words DESC`;
  } else if (o.filter === "studying") {
    sql += ` WHERE literal IN (SELECT ref FROM items WHERE kind = 'kanji') ORDER BY freq IS NULL, freq`;
  } else if (o.filter === "grade" && o.value) {
    sql += ` WHERE grade = ? ORDER BY freq IS NULL, freq`; p.push(o.value);
  } else if (o.filter === "jlpt_old" && o.value) {
    sql += ` WHERE jlpt_old = ? ORDER BY freq IS NULL, freq`; p.push(o.value);
  } else if (o.filter === "all") {
    sql += ` ORDER BY freq IS NULL, freq, common_words DESC`;
  } else {
    sql += ` WHERE freq IS NOT NULL ORDER BY freq`;
  }
  const total = (db.prepare(`SELECT count(*) n FROM (${sql})`).get(...p) as { n: number }).n;
  const page = db.prepare(`${sql} LIMIT ? OFFSET ?`).all(...p, limit, offset) as unknown as KanjiRow[];
  const m = masteryMap(db, "kanji", page.map((r) => r.literal));
  return { total, items: page.map((r) => toSummary(r, m.get(r.literal))) };
}

export function kanjiDetail(db: DB, literal: string) {
  const r = rows(db, [literal])[0];
  if (!r) return null;
  const comps = db.prepare(`SELECT component, role, source FROM kanji_components WHERE kanji = ?`).all(literal) as
    { component: string; role: string; source: string }[];
  const elements = comps.filter((c) => c.role === "element").map((c) => c.component);
  const radical = comps.find((c) => c.role === "classical_radical")?.component ?? null;

  // Kanji built from the same elements, most frequent first.
  const siblings = elements.length
    ? db.prepare(
        `SELECT kc.kanji, count(*) shared FROM kanji_components kc JOIN kanji k ON k.literal = kc.kanji
         WHERE kc.role = 'element' AND kc.component IN (${elements.map(() => "?").join(",")}) AND kc.kanji != ?
           AND (k.freq IS NOT NULL OR k.common_words > 0)
         GROUP BY kc.kanji ORDER BY shared DESC, k.freq IS NULL, k.freq LIMIT 24`,
      ).all(...elements, literal) as { kanji: string; shared: number }[]
    : [];
  // Kanji that use this one as a building block.
  const usedIn = db.prepare(
    `SELECT kc.kanji FROM kanji_components kc JOIN kanji k ON k.literal = kc.kanji
     WHERE kc.component = ? AND kc.role = 'element' AND kc.kanji != ? AND (k.freq IS NOT NULL OR k.common_words > 0)
     ORDER BY k.freq IS NULL, k.freq LIMIT 24`,
  ).all(literal, literal) as { kanji: string }[];

  const wordIds = (db.prepare(
    `SELECT kw.entry_id FROM kanji_words kw JOIN dict_entries e ON e.id = kw.entry_id
     WHERE kw.kanji = ? AND instr(json_extract(e.data, '$.kanji[0].text'), ?) > 0 AND json_extract(e.data, '$.sense[0].misc') NOT LIKE '%"uk"%'
     ORDER BY kw.common DESC, ${levelSql()} DESC NULLS LAST, e.freq_rank IS NULL, e.freq_rank, length(json_extract(e.data, '$.kanji[0].text')) LIMIT 40`,
  ).all(literal, literal) as { entry_id: number }[]).map((w) => w.entry_id);

  const cards = itemCards(db, "kanji", literal).map((c) => ({
    id: c.id, dimension: c.dimension, status: c.status, mastery: mastery(c), dueAt: c.due_at,
  }));

  return {
    ...toSummary(r, Object.fromEntries(cards.map((c) => [c.dimension, c.mastery]))),
    nanori: json<KanjiData>(r.data).nanori,
    radical,
    elements: kanjiOrComponent(db, elements),
    siblings: kanjiSummaries(db, siblings.map((s) => s.kanji)),
    usedIn: kanjiSummaries(db, usedIn.map((s) => s.kanji)),
    words: wordSummaries(db, wordIds),
    commonWords: r.common_words,
    reuse: r.reuse,
    cards,
    notes: (db.prepare(`SELECT notes FROM items WHERE kind = 'kanji' AND ref = ?`).get(literal) as { notes: string } | undefined)?.notes ?? "",
    readings: readingsInWords(db, literal),
    strokePaths: json<string[] | null>((db.prepare(`SELECT paths FROM kanji_strokes WHERE literal = ?`).get(literal) as { paths: string } | undefined)?.paths),
    lookalikes: kanjiSummaries(db, (db.prepare(`SELECT other FROM kanji_lookalikes WHERE kanji = ?`).all(literal) as { other: string }[]).map((r) => r.other)),
    soundHints: soundHints(db, literal),
    meaningHint: meaningHint(db, literal, radical, elements),
    sources: ["kanjidic2", "kradfile", "jmdict", "kanjivg", "kanjium-lookalikes", "kanjium-phonetics"],
  };
}

// Each KANJIDIC reading with the common words that use it (from the reading alignment done at
// import). Words whose reading couldn't be split per kanji are listed as "special" (jukujikun,
// irregular readings) — never assigned to a reading by guesswork.
export function readingsInWords(db: DB, literal: string) {
  const d = json<KanjiData>((db.prepare(`SELECT data FROM kanji WHERE literal = ?`).get(literal) as { data: string }).data);
  const rows = db.prepare(
    `SELECT kw.reading, kw.entry_id FROM kanji_words kw JOIN dict_entries e ON e.id = kw.entry_id
     WHERE kw.kanji = ? AND kw.common = 1 AND instr(json_extract(e.data, '$.kanji[0].text'), ?) > 0 AND json_extract(e.data, '$.sense[0].misc') NOT LIKE '%"uk"%'
     ORDER BY ${levelSql()} DESC NULLS LAST, e.freq_rank IS NULL, e.freq_rank, length(json_extract(e.data, '$.kanji[0].text'))`,
  ).all(literal, literal) as { reading: string | null; entry_id: number }[];
  const byReading = new Map<string, number[]>();
  for (const r of rows) {
    const key = r.reading ?? "";
    const list = byReading.get(key) ?? byReading.set(key, []).get(key)!;
    if (list.length < 8) list.push(r.entry_id);
  }
  const count = (key: string) => rows.filter((r) => (r.reading ?? "") === key).length;
  const entry = (reading: string, type: "on" | "kun" | "special") => ({
    reading, type, wordCount: count(reading), words: wordSummaries(db, byReading.get(reading) ?? []),
  });
  // Readings that appear in no common word (rare, archaic) are still listed, just with no words.
  // KANJIDIC can list a reading with and without its affix dash (あお, あお-): one group each.
  const uniq = (rs: string[]) => [...new Set(rs.map((r) => r.replace(/-/g, "")))];
  return [
    ...uniq(d.on).map((r) => entry(r, "on")),
    ...uniq(d.kun).map((r) => entry(r, "kun")),
    ...(byReading.has("") ? [entry("", "special")] : []),
  ];
}

// "Contains 青 and is read セイ, like 晴 清 精": phonetic components shared with other kanji.
function soundHints(db: DB, literal: string) {
  const comps = db.prepare(
    `SELECT kc.component, p.readings FROM kanji_components kc JOIN phonetic_components p ON p.component = kc.component
     WHERE kc.kanji = ? AND kc.role = 'phonetic'`,
  ).all(literal) as { component: string; readings: string }[];
  return comps.map((c) => {
    const family = (db.prepare(
      `SELECT kc.kanji FROM kanji_components kc JOIN kanji k ON k.literal = kc.kanji
       WHERE kc.component = ? AND kc.role = 'phonetic' AND kc.kanji != ? ORDER BY k.freq IS NULL, k.freq LIMIT 12`,
    ).all(c.component, literal) as { kanji: string }[]).map((r) => r.kanji);
    return { component: c.component, readings: json<string[]>(c.readings), family: kanjiSummaries(db, family) };
  });
}

// "氵 (water) carries the meaning, 青 the sound": for kanji Kanjium links to a sound part, the
// classical radical is the meaning part (server/kanjiMeaning.ts), with other such kanji sharing it.
function meaningHint(db: DB, literal: string, radical: string | null, parts: string[]) {
  const sound = (db.prepare(`SELECT component FROM kanji_components WHERE kanji = ? AND role = 'phonetic'`).all(literal) as { component: string }[]).map((r) => r.component);
  if (!sound.length || !radical) return null;
  const raw = meaningPart(radical, parts, sound);
  const part = raw && displayPart(raw);
  const name = radicalName(radical);
  if (!part || !name) return null;
  const family = (db.prepare(
    `SELECT r.kanji FROM kanji_components r JOIN kanji k ON k.literal = r.kanji
     WHERE r.role = 'classical_radical' AND r.component = ? AND r.kanji != ? AND (k.freq IS NOT NULL OR k.common_words > 0)
       AND EXISTS (SELECT 1 FROM kanji_components p WHERE p.kanji = r.kanji AND p.role = 'phonetic')
     ORDER BY k.freq IS NULL, k.freq LIMIT 10`,
  ).all(radical, literal) as { kanji: string }[]).map((r) => r.kanji);
  return { part, radical, name, sound, family: kanjiSummaries(db, family) };
}

function kanjiOrComponent(db: DB, chars: string[]) {
  const known = new Map(kanjiSummaries(db, chars).map((k) => [k.literal, k]));
  return chars.map((c) => known.get(c) ?? { literal: c, component: true as const });
}

// ---------- Graph ----------

const GRAPH_LIMITS = { siblingsPerElement: 8, usedIn: 10, compounds: 14 };

// The neighbourhood of one kanji: its elements, kanji sharing those elements, kanji that use it as
// an element, and kanji it forms common words with (edge labelled by the word).
export function graphFor(db: DB, literal: string, o: { words?: boolean } = {}): Graph {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const kanjiIds = new Set<string>();
  const addKanji = (k: string) => { kanjiIds.add(k); nodes.set(`k:${k}`, { id: `k:${k}`, kind: "kanji", label: k }); };
  const edge = (source: string, target: string, kind: GraphEdge["kind"], label?: string) => {
    const id = `${kind}:${[source, target].sort().join("|")}`;
    if (!edges.has(id)) edges.set(id, { id, source, target, kind, label });
  };
  if (!rows(db, [literal])[0]) return { nodes: [], edges: [] };
  addKanji(literal);
  const isKanjiRow = db.prepare(`SELECT 1 FROM kanji WHERE literal = ?`);

  const elements = (db.prepare(`SELECT component FROM kanji_components WHERE kanji = ? AND role = 'element'`)
    .all(literal) as { component: string }[]).map((r) => r.component);
  for (const el of elements) {
    const id = isKanjiRow.get(el) ? (addKanji(el), `k:${el}`) : `c:${el}`;
    if (id.startsWith("c:")) nodes.set(id, { id, kind: "component", label: el });
    edge(`k:${literal}`, id, "element");
    const sibs = db.prepare(
      `SELECT kc.kanji FROM kanji_components kc JOIN kanji k ON k.literal = kc.kanji
       WHERE kc.component = ? AND kc.role = 'element' AND kc.kanji NOT IN (?, ?) AND k.freq IS NOT NULL
       ORDER BY k.freq LIMIT ?`,
    ).all(el, literal, el, GRAPH_LIMITS.siblingsPerElement) as { kanji: string }[];
    for (const s of sibs) { addKanji(s.kanji); edge(`k:${s.kanji}`, id, "element"); }
  }
  const usedIn = db.prepare(
    `SELECT kc.kanji FROM kanji_components kc JOIN kanji k ON k.literal = kc.kanji
     WHERE kc.component = ? AND kc.role = 'element' AND kc.kanji != ? AND k.freq IS NOT NULL ORDER BY k.freq LIMIT ?`,
  ).all(literal, literal, GRAPH_LIMITS.usedIn) as { kanji: string }[];
  for (const u of usedIn) { addKanji(u.kanji); edge(`k:${u.kanji}`, `k:${literal}`, "element"); }

  // Compounds: common two-kanji-or-more words containing this kanji, shortest first.
  const words = db.prepare(
    `SELECT e.id, json_extract(e.data, '$.kanji[0].text') text, json_extract(e.data, '$.sense[0].gloss[0].text') gloss
     FROM kanji_words kw JOIN dict_entries e ON e.id = kw.entry_id
     WHERE kw.kanji = ? AND kw.common = 1 AND json_extract(e.data, '$.sense[0].misc') NOT LIKE '%"uk"%' ORDER BY length(text), e.id LIMIT 60`,
  ).all(literal) as { id: number; text: string; gloss: string }[];
  let compounds = 0;
  for (const w of words) {
    const others = [...new Set([...(w.text ?? "")].filter((c) => isKanji(c) && c !== literal))];
    if (!others.length) continue;
    if (compounds >= GRAPH_LIMITS.compounds) break;
    compounds++;
    if (o.words) {
      const wid = `w:${w.id}`;
      nodes.set(wid, { id: wid, kind: "word", label: w.text, meaning: w.gloss });
      edge(`k:${literal}`, wid, "in_word");
      for (const c of others) if (isKanjiRow.get(c)) { addKanji(c); edge(`k:${c}`, wid, "in_word"); }
    } else {
      for (const c of others) if (isKanjiRow.get(c)) { addKanji(c); edge(`k:${literal}`, `k:${c}`, "compound", `${w.text} ${w.gloss}`); }
    }
  }

  // Decorate kanji nodes with meaning, frequency and mastery.
  for (const s of kanjiSummaries(db, [...kanjiIds])) {
    const n = nodes.get(`k:${s.literal}`)!;
    n.meaning = s.meanings[0];
    n.freq = s.freq;
    n.mastery = s.mastery.kanji_meaning ?? "none";
    n.readingMastery = bestOf(s.mastery.kanji_onyomi, s.mastery.kanji_kunyomi);
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

const RANK: Mastery[] = ["none", "suspended", "new", "learning", "young", "mature", "known"];
function bestOf(...ms: (Mastery | undefined)[]): Mastery {
  return ms.reduce<Mastery>((best, m) => (m && RANK.indexOf(m) > RANK.indexOf(best) ? m : best), "none");
}

// ---------- Recommendations ----------

// Ranks kanji not yet being studied. Every input is sourced (KANJIDIC2 frequency, JMdict common
// words, KRADFILE elements) or comes from the learner's own cards; the breakdown is returned so the
// UI can say why a kanji is suggested.
export function recommend(db: DB, limit = 12) {
  const studied = new Set((db.prepare(`SELECT ref FROM items WHERE kind = 'kanji'`).all() as { ref: string }[]).map((r) => r.ref));
  const knownMeaning = new Set((db.prepare(
    `SELECT i.ref FROM cards c JOIN items i ON i.id = c.item_id
     WHERE i.kind = 'kanji' AND c.dimension = 'kanji_meaning' AND (c.state = 2 OR c.status = 'known')`,
  ).all() as { ref: string }[]).map((r) => r.ref));

  const cands = db.prepare(
    `SELECT literal, freq, common_words, reuse, data FROM kanji WHERE freq IS NOT NULL OR common_words >= 3`,
  ).all() as unknown as KanjiRow[];
  const maxWords = Math.max(...cands.map((c) => c.common_words));
  const maxReuse = Math.max(...cands.map((c) => c.reuse));

  // Common words where this kanji is the only one not yet known: learning it unlocks them.
  const unlock = new Map<string, number>();
  if (knownMeaning.size) {
    const wordKanji = db.prepare(`SELECT entry_id, group_concat(kanji, '') ks FROM kanji_words WHERE common = 1 GROUP BY entry_id`).all() as
      { entry_id: number; ks: string }[];
    for (const w of wordKanji) {
      const missing = [...w.ks].filter((k) => !knownMeaning.has(k));
      if (missing.length === 1) unlock.set(missing[0], (unlock.get(missing[0]) ?? 0) + 1);
    }
  }
  const elementsOf = db.prepare(`SELECT component FROM kanji_components WHERE kanji = ? AND role = 'element'`);

  const scored = cands
    .filter((c) => !studied.has(c.literal))
    .map((c) => {
      const freq = c.freq ? (2501 - c.freq) / 2500 : 0;
      const words = Math.log1p(c.common_words) / Math.log1p(maxWords);
      const reuse = Math.log1p(c.reuse) / Math.log1p(maxReuse);
      const unlocks = unlock.get(c.literal) ?? 0;
      const score = 0.4 * freq + 0.25 * words + 0.15 * reuse + 0.2 * Math.min(unlocks / 5, 1);
      return { c, score, parts: { freq, words, reuse, unlocks } };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map(({ c, score, parts }) => {
    const els = (elementsOf.all(c.literal) as { component: string }[]).map((e) => e.component).filter((e) => e !== c.literal);
    const knownEls = els.filter((e) => knownMeaning.has(e));
    const reasons: string[] = [];
    if (c.freq) reasons.push(`#${c.freq} in newspaper frequency`);
    if (c.common_words) reasons.push(`in ${c.common_words} common words`);
    if (parts.unlocks) reasons.push(`completes ${parts.unlocks} common word${parts.unlocks > 1 ? "s" : ""} you can almost read`);
    if (c.reuse >= 20) reasons.push(`a building block of ${c.reuse} kanji`);
    if (knownEls.length) reasons.push(`you know its part${knownEls.length > 1 ? "s" : ""} ${knownEls.join(" ")}`);
    return { ...toSummary(c as KanjiRow), score: Math.round(score * 100) / 100, reasons };
  });
}
