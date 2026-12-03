// Builds the reference database (kanji, dictionary, sentences, grammar...) from data/raw.
// It is a separate file from the learner database, which an import never touches.
import { readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openReferenceDb, refPathFor, tx, DATA_DIR, DB_PATH, REFERENCE_SCHEMA_VERSION, type DB } from "../db.ts";
import type { JmdictWord } from "../../shared/model.ts";
import { componentDisplay, isKanji, radicalChar } from "./components.ts";
import { importExtra } from "./extra.ts";
import { importWordAudio } from "./wordAudio.ts";
import { importWiktionary } from "./wiktionary.ts";
import { buildTokenizer, importTokenized } from "./tokenized.ts";

const RAW = join(DATA_DIR, "raw");

function load<T>(prefix: string): T {
  const file = readdirSync(RAW).find((f) => f.startsWith(prefix) && f.endsWith(".json"));
  if (!file) throw new Error(`No ${prefix}*.json in ${RAW}. Run npm run fetch-data first.`);
  return JSON.parse(readFileSync(join(RAW, file), "utf8")) as T;
}

interface Manifest {
  release: string;
  source: string;
}
interface KanjidicChar {
  literal: string;
  radicals: { type: string; value: number }[];
  misc: { grade: number | null; strokeCounts: number[]; frequency: number | null; jlptLevel: number | null };
  readingMeaning: {
    groups: { readings: { type: string; value: string }[]; meanings: { lang: string; value: string }[] }[];
    nanori: string[];
  } | null;
}

export function importAll(db: DB) {
  const manifest = load<Manifest>("manifest");
  const now = new Date().toISOString();
  const t0 = Date.now();

  tx(db, () => {
    db.exec(`DELETE FROM kanji; DELETE FROM kanji_components; DELETE FROM dict_entries; DELETE FROM dict_forms;
             DELETE FROM dict_gloss_fts; DELETE FROM kanji_words;`);
    const src = db.prepare(
      `INSERT OR REPLACE INTO sources (id, name, kind, version, url, license, imported_at) VALUES (?,?,?,?,?,?,?)`,
    );
    const edrdg = "CC BY-SA 4.0 (EDRDG Licence) — https://www.edrdg.org/edrdg/licence.html";
    src.run("jmdict", "JMdict (English) via jmdict-simplified", "dataset", manifest.release, "https://www.edrdg.org/jmdict/j_jmdict.html", edrdg, now);
    src.run("kanjidic2", "KANJIDIC2 via jmdict-simplified", "dataset", manifest.release, "https://www.edrdg.org/wiki/index.php/KANJIDIC_Project", edrdg, now);
    src.run("kradfile", "KRADFILE via jmdict-simplified", "dataset", manifest.release, "https://www.edrdg.org/krad/kradinf.html", edrdg, now);
    src.run("tatoeba", "Tatoeba example sentences (linked from JMdict)", "dataset", manifest.release, "https://tatoeba.org", "CC BY 2.0 FR — https://tatoeba.org/en/terms_of_use", now);
    src.run("unicode", "Unicode Kangxi Radicals block (radical number → character)", "dataset", "Unicode", "https://www.unicode.org/charts/PDF/U2F00.pdf", "Unicode License v3", now);

    // ---- KANJIDIC2 ----
    const kd = load<{ characters: KanjidicChar[] }>("kanjidic2-en");
    const insKanji = db.prepare(
      `INSERT INTO kanji (literal, strokes, grade, freq, jlpt_old, radical, data) VALUES (?,?,?,?,?,?,?)`,
    );
    const insComp = db.prepare(`INSERT OR IGNORE INTO kanji_components (kanji, component, role, source) VALUES (?,?,?,?)`);
    for (const c of kd.characters) {
      const groups = c.readingMeaning?.groups ?? [];
      const readings = groups.flatMap((g) => g.readings);
      const data = {
        meanings: groups.flatMap((g) => g.meanings.filter((m) => m.lang === "en").map((m) => m.value)),
        on: readings.filter((r) => r.type === "ja_on").map((r) => r.value),
        kun: readings.filter((r) => r.type === "ja_kun").map((r) => r.value),
        nanori: c.readingMeaning?.nanori ?? [],
      };
      const radical = c.radicals.find((r) => r.type === "classical")?.value ?? null;
      insKanji.run(c.literal, c.misc.strokeCounts[0] ?? null, c.misc.grade, c.misc.frequency, c.misc.jlptLevel, radical, JSON.stringify(data));
      if (radical) insComp.run(c.literal, radicalChar(radical), "classical_radical", "unicode");
    }

    // ---- KRADFILE: visual elements ----
    const krad = load<{ kanji: Record<string, string[]> }>("kradfile");
    for (const [k, parts] of Object.entries(krad.kanji)) {
      for (const p of parts) if (componentDisplay(p) !== k) insComp.run(k, componentDisplay(p), "element", "kradfile");
    }

    // ---- JMdict (+ Tatoeba examples) ----
    const jm = load<{ words: JmdictWord[] }>("jmdict-examples-eng");
    const insEntry = db.prepare(`INSERT INTO dict_entries (id, common, data) VALUES (?,?,?)`);
    const insForm = db.prepare(`INSERT INTO dict_forms (entry_id, text, kind, common, position) VALUES (?,?,?,?,?)`);
    const insGloss = db.prepare(`INSERT INTO dict_gloss_fts (gloss, entry_id) VALUES (?,?)`);
    const insKW = db.prepare(`INSERT OR IGNORE INTO kanji_words (kanji, entry_id, common) VALUES (?,?,?)`);
    for (const w of jm.words) {
      const id = Number(w.id);
      const common = w.kanji.some((k) => k.common) || w.kana.some((k) => k.common) ? 1 : 0;
      insEntry.run(id, common, JSON.stringify(w));
      w.kanji.forEach((k, i) => insForm.run(id, k.text, "kanji", k.common ? 1 : 0, i));
      w.kana.forEach((k, i) => insForm.run(id, k.text, "kana", k.common ? 1 : 0, i));
      insGloss.run(w.sense.map((s) => s.gloss.map((g) => g.text).join("; ")).join(" | "), id);
      const chars = new Set(w.kanji.flatMap((k) => [...k.text].filter(isKanji)));
      for (const ch of chars) insKW.run(ch, id, common);
    }

    importExtra(db, RAW, jm.words, (s) => console.log(`  ${s}`));
    importWordAudio(db, RAW, jm.words, (s) => console.log(`  ${s}`));
    importWiktionary(db, RAW, jm.words, (s) => console.log(`  ${s}`));

    // ---- Derived counts used by the learning-priority score ----
    db.exec(`
      UPDATE kanji SET common_words = (SELECT count(*) FROM kanji_words kw WHERE kw.kanji = kanji.literal AND kw.common = 1);
      UPDATE kanji SET reuse = (SELECT count(*) FROM kanji_components kc
                                JOIN kanji k2 ON k2.literal = kc.kanji
                                WHERE kc.component = kanji.literal AND kc.role = 'element'
                                  AND (k2.freq IS NOT NULL OR k2.common_words > 0));
    `);
  });
  db.exec("ANALYZE");
  const count = (t: string) => (db.prepare(`SELECT count(*) n FROM ${t}`).get() as { n: number }).n;
  return {
    release: manifest.release,
    kanji: count("kanji"),
    components: count("kanji_components"),
    words: count("dict_entries"),
    kanjiWordLinks: count("kanji_words"),
    seconds: (Date.now() - t0) / 1000,
  };
}

// Builds a fresh reference database next to the learner database (or at --out <path>) and swaps
// it in. If the app has the old file open, the new one waits as reference.db.new and is picked up
// on the next start.
if (import.meta.main) {
  const outArg = process.argv.indexOf("--out");
  const target = outArg > 0 ? process.argv[outArg + 1] : refPathFor(DB_PATH);
  const building = `${target}.building`;
  rmSync(building, { force: true });
  const db = openReferenceDb(building);
  const summary = importAll(db);
  console.log(summary);
  // Needs the morphological analyser, which loads asynchronously, so it runs after the main import.
  const tokenizer = await buildTokenizer();
  tx(db, () => importTokenized(db, tokenizer, (s) => console.log(`  ${s}`)));
  const meta = db.prepare(`INSERT OR REPLACE INTO ref_meta (key, value) VALUES (?, ?)`);
  meta.run("schema_version", String(REFERENCE_SCHEMA_VERSION));
  meta.run("built_at", new Date().toISOString());
  meta.run("jmdict_release", summary.release);
  db.exec("ANALYZE; VACUUM;");
  db.close();
  try {
    rmSync(target, { force: true });
    renameSync(building, target);
    console.log(`Reference database written: ${target}`);
  } catch {
    rmSync(`${target}.new`, { force: true });
    renameSync(building, `${target}.new`);
    console.log(`Reference database is in use; the new one (${target}.new) is used from the next start.`);
  }
}
