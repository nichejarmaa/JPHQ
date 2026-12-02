// Imports the second wave of datasets: JLPT word lists, word frequency, pitch accent, phonetic
// components, look-alikes, KanjiVG strokes, Tatoeba sentences, reading alignment and grammar.
// Each step is skipped (with a message) when its file is missing, so `npm run import` still works
// with only the core datasets.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import type { DB } from "../core/db.ts";
import type { JmdictWord, KanjiData } from "../../shared/model.ts";
import { align, candidateReadings } from "./align.ts";
import { isKanji } from "./components.ts";
// @ts-expect-error seek-bzip ships no types
import Bunzip from "seek-bzip";

const ROOT = join(import.meta.dirname, "..", "..");

export function importExtra(db: DB, raw: string, words: JmdictWord[], log: (s: string) => void) {
  const now = new Date().toISOString();
  const src = db.prepare(`INSERT OR REPLACE INTO sources (id, name, kind, version, url, license, imported_at) VALUES (?,?,?,?,?,?,?)`);
  const has = (f: string) => existsSync(join(raw, f));
  const text = (f: string) => readFileSync(join(raw, f), "utf8");

  db.exec(`DELETE FROM kanji_strokes; DELETE FROM kanji_lookalikes; DELETE FROM phonetic_components; DELETE FROM pitch;
           DELETE FROM sentences; DELETE FROM sentences_fts; DELETE FROM sentence_words; DELETE FROM sentence_audio; DELETE FROM grammar_examples;
           DELETE FROM grammar_points; DELETE FROM kanji_components WHERE role IN ('phonetic','lookalike');`);

  // ---- JLPT (Waller) ----
  const jlptFiles = [5, 4, 3, 2, 1].filter((n) => has(`jlpt-n${n}.csv`));
  if (jlptFiles.length) {
    const upd = db.prepare(`UPDATE dict_entries SET jlpt = ? WHERE id = ? AND (jlpt IS NULL OR jlpt < ?)`);
    let n = 0;
    for (const level of jlptFiles) {
      for (const line of text(`jlpt-n${level}.csv`).split(/\r?\n/).slice(1)) {
        const id = Number(line.split(",")[0]);
        if (id) { upd.run(level, id, level); n++; }
      }
    }
    src.run("jlpt-waller", "JLPT word lists by Jonathan Waller (unofficial), JMdict-mapped by stephenmk", "dataset", null,
      "https://github.com/stephenmk/yomitan-jlpt-vocab", "CC BY (Waller, tanos.co.uk); mapping CC BY-SA 4.0. No official JLPT lists exist since 2010.", now);
    log(`JLPT list entries: ${n}`);
  }

  // ---- Word frequency (Japanese Wikipedia via Kanjium) ----
  if (has("kanjium-wikipedia-freq.txt")) {
    const rank = new Map<string, number>();
    text("kanjium-wikipedia-freq.txt").split(/\r?\n/).filter((l) => l && !l.startsWith("#")).forEach((l, i) => {
      const w = l.split("\t")[0];
      if (!rank.has(w)) rank.set(w, i + 1);
    });
    const upd = db.prepare(`UPDATE dict_entries SET freq_rank = ? WHERE id = ?`);
    let n = 0;
    for (const w of words) {
      const forms = [...w.kanji.map((k) => k.text), ...w.kana.map((k) => k.text)];
      const best = Math.min(...forms.map((f) => rank.get(f) ?? Infinity));
      if (best !== Infinity) { upd.run(best, Number(w.id)); n++; }
    }
    src.run("kanjium-freq", "Japanese Wikipedia word frequency (Kanjium; from shang.kapsi.fi MeCab counts)", "dataset", null,
      "https://github.com/mifunetoshiro/kanjium", "CC BY-SA 4.0", now);
    log(`Words with a frequency rank: ${n}`);
  }

  // ---- Pitch accent (Kanjium) ----
  if (has("kanjium-accents.txt")) {
    const ins = db.prepare(`INSERT OR IGNORE INTO pitch (form, reading, patterns) VALUES (?,?,?)`);
    let n = 0;
    for (const line of text("kanjium-accents.txt").split(/\r?\n/)) {
      const [form, reading, patterns] = line.split("\t");
      if (form && reading && patterns) { ins.run(form.normalize("NFKC"), reading, patterns); n++; }
    }
    src.run("kanjium-pitch", "Pitch accent data (Kanjium accents.txt)", "dataset", null, "https://github.com/mifunetoshiro/kanjium",
      "CC BY-SA 4.0 (upstream source not stated by Kanjium)", now);
    log(`Pitch accent entries: ${n}`);
  }

  // ---- Look-alike kanji (Kanjium) ----
  if (has("kanjium-lookalikes.txt")) {
    const ins = db.prepare(`INSERT OR IGNORE INTO kanji_lookalikes (kanji, other) VALUES (?,?)`);
    for (const line of text("kanjium-lookalikes.txt").split(/\r?\n/)) {
      const [k, others] = line.split("\t");
      if (!k || !others) continue;
      for (const o of others.split(",")) if (o && o !== k) { ins.run(k, o); ins.run(o, k); }
    }
    src.run("kanjium-lookalikes", "Look-alike kanji (Kanjium)", "dataset", null, "https://github.com/mifunetoshiro/kanjium", "CC BY-SA 4.0", now);
  }

  // ---- KanjiVG strokes and element tree ----
  const kvgElements = new Map<string, Set<string>>();
  if (has("kanjivg.xml.gz")) {
    const xml = gunzipSync(readFileSync(join(raw, "kanjivg.xml.gz"))).toString("utf8");
    const ins = db.prepare(`INSERT OR REPLACE INTO kanji_strokes (literal, paths) VALUES (?,?)`);
    let n = 0;
    for (const m of xml.matchAll(/<kanji id="kvg:kanji_([0-9a-f]+)">([\s\S]*?)<\/kanji>/g)) {
      if (m[1].includes("-")) continue; // variant glyphs
      const literal = String.fromCodePoint(parseInt(m[1], 16));
      const paths = [...m[2].matchAll(/<path [^>]*\bd="([^"]+)"/g)].map((p) => p[1]);
      if (!paths.length) continue;
      ins.run(literal, JSON.stringify(paths));
      kvgElements.set(literal, new Set([...m[2].matchAll(/kvg:element="([^"]+)"/g)].map((e) => e[1]).filter((e) => e !== literal)));
      n++;
    }
    src.run("kanjivg", "KanjiVG stroke order", "dataset", null, "https://kanjivg.tagaini.net", "CC BY-SA 3.0 (© Ulrich Apel)", now);
    log(`KanjiVG stroke data: ${n} kanji`);
  }

  // ---- Phonetic components (Kanjium list + KanjiVG/KRADFILE structure + matching on'yomi) ----
  // A kanji is linked to phonetic P only when it contains P AND shares one of P's on'yomi, so the
  // claim shown is factual: "contains 青 and is read セイ, like 青".
  if (has("kanjium-phonetics.txt")) {
    src.run("kanjium-phonetics", "Phonetic components (Kanjium), linked when the kanji contains the component and shares its on'yomi", "dataset", null,
      "https://github.com/mifunetoshiro/kanjium", "CC BY-SA 4.0", now);
    const insP = db.prepare(`INSERT OR REPLACE INTO phonetic_components (component, readings, kind) VALUES (?,?,?)`);
    const phon = new Map<string, string[]>();
    for (const line of text("kanjium-phonetics.txt").split(/\r?\n/)) {
      const [c, readings, , kind] = line.split("\t");
      if (!c || !readings) continue;
      const rs = readings.split("、").map((r) => r.trim()).filter(Boolean);
      phon.set(c, rs);
      insP.run(c, JSON.stringify(rs), kind ?? null);
    }
    const krad = new Map<string, Set<string>>();
    for (const r of db.prepare(`SELECT kanji, component FROM kanji_components WHERE role = 'element'`).all() as { kanji: string; component: string }[]) {
      (krad.get(r.kanji) ?? krad.set(r.kanji, new Set()).get(r.kanji)!).add(r.component);
    }
    const insC = db.prepare(`INSERT OR IGNORE INTO kanji_components (kanji, component, role, source) VALUES (?,?, 'phonetic', 'kanjium-phonetics')`);
    let n = 0;
    for (const r of db.prepare(`SELECT literal, data FROM kanji WHERE freq IS NOT NULL OR common_words > 0`).all() as { literal: string; data: string }[]) {
      const on = (JSON.parse(r.data) as KanjiData).on;
      const parts = new Set([...(kvgElements.get(r.literal) ?? []), ...(krad.get(r.literal) ?? [])]);
      for (const p of parts) {
        const rs = phon.get(p);
        if (rs && rs.some((x) => on.includes(x))) { insC.run(r.literal, p); n++; }
      }
    }
    log(`Phonetic component links: ${n}`);
  }

  // ---- Tatoeba sentences and which words they illustrate ----
  const insS = db.prepare(`INSERT OR IGNORE INTO sentences (id, jp, en) VALUES (?,?,?)`);
  const insSW = db.prepare(`INSERT OR IGNORE INTO sentence_words (sentence_id, entry_id, form) VALUES (?,?,?)`);
  for (const w of words) {
    for (const s of w.sense) for (const ex of s.examples ?? []) {
      const id = Number(ex.source.value);
      const jp = ex.sentences.find((x) => x.lang === "jpn")?.text;
      if (!id || !jp) continue;
      insS.run(id, jp, ex.sentences.find((x) => x.lang === "eng")?.text ?? null);
      insSW.run(id, Number(w.id), ex.text);
    }
  }
  // ---- Native recordings (Tatoeba) ----
  if (has("tatoeba-jpn-audio.tsv.bz2")) {
    const unbz = (f: string) => (Bunzip.decode(readFileSync(join(raw, f))) as Buffer).toString("utf8");
    const audio = unbz("tatoeba-jpn-audio.tsv.bz2").split(/\r?\n/).filter(Boolean).map((l) => l.split("\t"));
    const wanted = new Set(audio.map((a) => Number(a[0])));
    // Recorded sentences that aren't linked from JMdict still go in (no English for those).
    if (has("tatoeba-jpn-sentences.tsv.bz2")) {
      for (const line of unbz("tatoeba-jpn-sentences.tsv.bz2").split(/\r?\n/)) {
        const [id, , text] = line.split("\t");
        if (text && wanted.has(Number(id))) insS.run(Number(id), text, null);
      }
    }
    const insA = db.prepare(`INSERT OR IGNORE INTO sentence_audio (sentence_id, audio_id, author, license, attribution_url) VALUES (?,?,?,?,?)`);
    let n = 0;
    for (const [sid, aid, user, license, url] of audio) {
      if (!db.prepare(`SELECT 1 FROM sentences WHERE id = ?`).get(Number(sid))) continue;
      insA.run(Number(sid), Number(aid), user || null, license || null, url || null);
      n++;
    }
    src.run("tatoeba-audio", "Tatoeba native recordings (streamed from tatoeba.org)", "dataset", null, "https://tatoeba.org/en/downloads",
      "Per recording: CC BY 4.0, CC BY-NC 4.0, or no licence (Tatoeba-only). Used for personal study, streamed, never redistributed.", now);
    log(`Native recordings: ${n}`);
    // English for recorded sentences that came without one (first linked translation).
    if (has("tatoeba-jpn-eng-links.tsv.bz2") && has("tatoeba-eng-sentences.tsv.bz2")) {
      const missing = new Set((db.prepare(`SELECT id FROM sentences WHERE en IS NULL`).all() as { id: number }[]).map((r) => r.id));
      const want = new Map<number, number>(); // eng id -> jpn id
      const covered = new Set<number>();
      for (const line of unbz("tatoeba-jpn-eng-links.tsv.bz2").split("\n")) {
        const [j, e] = line.split("\t").map(Number);
        if (missing.has(j) && !covered.has(j) && !want.has(e)) { want.set(e, j); covered.add(j); }
      }
      const setEn = db.prepare(`UPDATE sentences SET en = ? WHERE id = ? AND en IS NULL`);
      let filled = 0;
      for (const line of unbz("tatoeba-eng-sentences.tsv.bz2").split("\n")) {
        const tab = line.indexOf("\t");
        const j = want.get(Number(line.slice(0, tab)));
        if (j === undefined) continue;
        if (setEn.run(line.slice(line.indexOf("\t", tab + 1) + 1).trim(), j).changes) filled++;
      }
      log(`English added to recorded sentences: ${filled}`);
    }
  }
  db.exec(`INSERT INTO sentences_fts (rowid, jp) SELECT id, jp FROM sentences`);
  log(`Sentences: ${(db.prepare(`SELECT count(*) n FROM sentences`).get() as { n: number }).n}`);

  // ---- Reading alignment for each word's main spelling ----
  const readingsOf = new Map<string, ReturnType<typeof candidateReadings>>();
  for (const r of db.prepare(`SELECT literal, data FROM kanji`).all() as { literal: string; data: string }[]) {
    const d = JSON.parse(r.data) as KanjiData;
    readingsOf.set(r.literal, candidateReadings(d.on, d.kun));
  }
  const updKW = db.prepare(`UPDATE kanji_words SET reading = ? WHERE kanji = ? AND entry_id = ?`);
  let aligned = 0, tried = 0;
  for (const w of words) {
    const form = w.kanji[0];
    if (!form || ![...form.text].some(isKanji)) continue;
    const kana = w.kana.find((k) => k.appliesToKanji.includes("*") || k.appliesToKanji.includes(form.text)) ?? w.kana[0];
    if (!kana) continue;
    tried++;
    const parts = align(form.text.normalize("NFKC"), kana.text, (k) => readingsOf.get(k) ?? []);
    if (!parts) continue;
    aligned++;
    // Stored in KANJIDIC notation (カ, ひ, た.べる) so it groups under the readings shown on the kanji page.
    for (const p of parts) updKW.run(p.base, p.kanji, Number(w.id));
  }
  log(`Reading alignment: ${aligned}/${tried} words`);

  // ---- Grammar curriculum (content/grammar/*.json) + authentic examples via each point's regex ----
  const gdir = join(ROOT, "content", "grammar");
  if (existsSync(gdir)) {
    const insG = db.prepare(`INSERT OR REPLACE INTO grammar_points (id, level, data, source_kind, validation) VALUES (?,?,?,?,?)`);
    const insGE = db.prepare(`INSERT OR IGNORE INTO grammar_examples (grammar_id, sentence_id) VALUES (?,?)`);
    const all = db.prepare(`SELECT id, jp FROM sentences`).all() as { id: number; jp: string }[];
    let points = 0, examples = 0;
    for (const f of readdirSync(gdir).filter((f) => f.endsWith(".json"))) {
      const list = JSON.parse(readFileSync(join(gdir, f), "utf8")) as { id: string; level: number; match?: string | null; source_kind?: string; validation?: string }[];
      for (const [order, g] of list.entries()) {
        // order = position in the curriculum file, which is the intended teaching order.
        insG.run(g.id, g.level, JSON.stringify({ ...g, order }), g.source_kind ?? "ai", g.validation ?? "unreviewed");
        points++;
        if (!g.match) continue;
        let re: RegExp;
        try { re = new RegExp(g.match); } catch { log(`Bad grammar regex in ${g.id}`); continue; }
        // Shortest sentences first: easiest to read, at most 40 per point.
        const hits = all.filter((s) => re.test(s.jp)).sort((a, b) => a.jp.length - b.jp.length).slice(0, 40);
        for (const h of hits) { insGE.run(g.id, h.id); examples++; }
      }
    }
    src.run("grammar-drafts", "Grammar explanations drafted with AI (unreviewed); examples are real Tatoeba sentences", "ai", null, null,
      "Explanations: project content. Examples: Tatoeba CC BY 2.0 FR", now);
    log(`Grammar points: ${points}, linked example sentences: ${examples}`);
  }
}
