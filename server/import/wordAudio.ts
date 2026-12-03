// Native recordings of single words, matched to JMdict entries. Inputs from
// scripts/fetch-word-audio.mjs (names, speakers and licences; no audio):
//  - data/raw/commons-word-audio.json: Wikimedia Commons (Lingua Libre and other pronunciation
//    files), streamed from upload.wikimedia.org
//  - data/raw/tofugu-word-audio.json: Tofugu / WaniKani recordings on GitHub, named
//    "<spelling>【<reading>】.mp3", streamed from raw.githubusercontent.com at a pinned commit
//
// A file is linked to an entry only when the word it says is clear:
//  - a kanji spelling must belong to exactly one (entry, reading) pair, or
//  - a kana title must be the reading of exactly one entry
//  - (a reading given with the spelling, as in "「学校」(がっこう, ...", narrows the pairs first)
// with one tie-break from JMdict itself: when exactly one candidate is marked common (a priority
// spelling and reading) and none of the others are, that one is taken (水 → みず, not the rare
// abbreviation すい "Wednesday"). Two or more common candidates (橋/箸/端 for はし, きょう/こんにち
// for 今日) are skipped: homophones differ in pitch, and a kanji word with two readings could be
// either. Romaji titles ("Ja-hana.ogg") are skipped for the same reason.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DB } from "../core/db.ts";
import type { JmdictWord } from "../../shared/model.ts";

export const RAW_FILE = "commons-word-audio.json";

export interface CommonsFile {
  pageid: number;
  title: string; // without "File:"
  source: "lingualibre" | "commons";
  license: string;
  speaker?: string | null;
  description?: string;
}

export interface ParsedFile { text: string; reading: string | null; speaker: string | null }

const KANA = /^[\p{Script=Hiragana}\p{Script=Katakana}ー・]+$/u;
const JAPANESE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ・]+$/u;
const LL_TITLE = /^LL-Q\d+ \(jpn\)-(.+)\.[a-z0-9]+$/i;
// "「学校」(がっこう, gakkō, ..." in a Commons description.
const DESC_WORD = /「([^」]+)」\s*[(（]\s*([\p{Script=Hiragana}\p{Script=Katakana}ー]+)\s*[,，、)）]/u;

export const isKana = (s: string) => KANA.test(s);

// Lingua Libre titles are "LL-Q5287 (jpn)-<speaker>-<word>.wav". Speaker names and words can both
// contain "-": then the speaker must be one already seen in an unambiguous title.
export function parseFile(f: CommonsFile, speakers: Set<string>): ParsedFile | null {
  if (f.source === "lingualibre") {
    const m = LL_TITLE.exec(f.title);
    if (!m) return null;
    const parts = m[1].split("-");
    let speaker: string, word: string;
    if (parts.length === 2) [speaker, word] = parts;
    else {
      const splits = parts.slice(1).map((_, i) => [parts.slice(0, i + 1).join("-"), parts.slice(i + 1).join("-")]).filter(([s]) => speakers.has(s));
      if (splits.length !== 1) return null;
      [speaker, word] = splits[0];
    }
    return word ? wordOf(word.trim(), speaker) : null;
  }
  // Other Commons files: only when the description spells the word out.
  const d = DESC_WORD.exec(f.description ?? "");
  if (!d) return null;
  const text = d[1].trim().normalize("NFKC");
  return JAPANESE.test(text) ? { text, reading: d[2], speaker: f.speaker ?? null } : null;
}

// "今日" or "今日 (きょう)": a reading in brackets after the word narrows the match.
function wordOf(raw: string, speaker: string): ParsedFile | null {
  const m = /^(.+?)\s*[(（]([^)）]+)[)）]$/.exec(raw);
  const text = (m ? m[1] : raw).normalize("NFKC");
  const reading = m && isKana(m[2]) ? m[2] : null;
  if (m && !reading) return null; // a qualifier we can't use ("(verb)", "(2)")
  return JAPANESE.test(text) ? { text, reading, speaker } : null;
}

// Readings nobody says today, and spellings that exist only for search.
const RARE_KANA = new Set(["ok", "rk", "sk", "ik"]);
const SEARCH_ONLY_KANJI = "sK";

interface Pair { entryId: number; reading: string; common: boolean }

export type Match = { entryId: number; reading: string } | { skip: "none" | "ambiguous" };

export function buildMatcher(words: JmdictWord[]) {
  const byKanji = new Map<string, Pair[]>();
  const byKana = new Map<string, Pair[]>();
  const add = (m: Map<string, Pair[]>, k: string, p: Pair) => (m.get(k) ?? m.set(k, []).get(k)!).push(p);
  for (const w of words) {
    const id = Number(w.id);
    const kana = w.kana.filter((k) => !k.tags.some((t) => RARE_KANA.has(t)));
    for (const k of kana) add(byKana, k.text, { entryId: id, reading: k.text, common: k.common });
    for (const s of w.kanji) {
      if (s.tags.includes(SEARCH_ONLY_KANJI)) continue;
      for (const k of kana) {
        if (k.appliesToKanji.includes("*") || k.appliesToKanji.includes(s.text)) {
          add(byKanji, s.text, { entryId: id, reading: k.text, common: s.common && k.common });
        }
      }
    }
  }
  return (text: string, reading: string | null): Match => {
    let pairs = (isKana(text) ? byKana.get(text) : byKanji.get(text)) ?? [];
    if (reading) pairs = pairs.filter((p) => p.reading === reading);
    if (!pairs.length) return { skip: "none" };
    const common = pairs.filter((p) => p.common);
    const pick = pairs.length === 1 ? pairs[0] : common.length === 1 ? common[0] : null;
    return pick ? { entryId: pick.entryId, reading: pick.reading } : { skip: "ambiguous" };
  };
}

// Direct address of a Commons file (no redirect through Special:FilePath).
export function commonsFileUrl(file: string) {
  const name = file.replace(/ /g, "_");
  const h = createHash("md5").update(name, "utf8").digest("hex");
  return `https://upload.wikimedia.org/wikipedia/commons/${h[0]}/${h.slice(0, 2)}/${encodeURIComponent(name)}`;
}
export const commonsPage = (file: string) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`;

// ---- Tofugu / WaniKani (GitHub, CC BY-SA 4.0): "<spelling>【<reading>】.mp3" ----

export const TOFUGU_RAW_FILE = "tofugu-word-audio.json";
export const TOFUGU_CREDIT = "Tofugu / WaniKani";
interface TofuguList { repo: string; commit: string; fetchedAt: string; files: { path: string; sha: string }[] }

// Spelling and reading from the file name; a leading 〜 (suffixes such as 〜人【にん】) is dropped.
export function parseTofuguPath(path: string): { text: string; reading: string } | null {
  const m = /([^/]+)【([^】]+)】\.mp3$/.exec(path);
  if (!m) return null;
  const text = m[1].replace(/^[〜~]/, "").normalize("NFKC");
  return JAPANESE.test(text) && isKana(m[2]) ? { text, reading: m[2] } : null;
}

const githubPath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

// One row per (word, recording). `audio_key` names the recording in the offline store:
// "w<Commons page id>" or "t<first 12 hex of the git blob id>".
export function importWordAudio(db: DB, raw: string, words: JmdictWord[], log: (s: string) => void) {
  db.exec(`DELETE FROM word_audio`);
  const match = buildMatcher(words);
  const ins = db.prepare(
    `INSERT OR IGNORE INTO word_audio (entry_id, reading, audio_key, file, url, page, speaker, license, source, text) VALUES (?,?,?,?,?,?,?,?,?,?)`,
  );
  const src = db.prepare(`INSERT OR REPLACE INTO sources (id, name, kind, version, url, license, imported_at) VALUES (?,?,?,?,?,?,?)`);
  const now = new Date().toISOString();
  const report = (name: string, s: { files: number; unparsed: number; none: number; ambiguous: number; linked: number }, entries: number) =>
    log(`Word recordings (${name}): ${s.linked} of ${s.files} files linked to ${entries} words (unreadable name ${s.unparsed}, no such word ${s.none}, ambiguous ${s.ambiguous})`);
  const words_ = (source: string) => (db.prepare(`SELECT count(DISTINCT entry_id) n FROM word_audio WHERE source IN (${source})`).get() as { n: number }).n;

  // Wikimedia Commons (Lingua Libre and other pronunciation files)
  if (existsSync(join(raw, RAW_FILE))) {
    const data = JSON.parse(readFileSync(join(raw, RAW_FILE), "utf8")) as { fetchedAt: string; files: CommonsFile[] };
    // Speakers from titles with no doubt about where the name ends.
    const speakers = new Set(data.files.flatMap((f) => {
      const m = f.source === "lingualibre" ? LL_TITLE.exec(f.title) : null;
      const parts = m?.[1].split("-");
      return parts?.length === 2 ? [parts[0]] : [];
    }));
    const stats = { files: data.files.length, unparsed: 0, none: 0, ambiguous: 0, linked: 0 };
    for (const f of data.files) {
      const p = parseFile(f, speakers);
      if (!p) { stats.unparsed++; continue; }
      const m = match(p.text, p.reading);
      if ("skip" in m) { stats[m.skip]++; continue; }
      ins.run(m.entryId, m.reading, `w${f.pageid}`, f.title, commonsFileUrl(f.title), commonsPage(f.title), p.speaker, f.license, f.source, p.text);
      stats.linked++;
    }
    src.run("commons-word-audio", "Native word recordings on Wikimedia Commons (Lingua Libre and other pronunciation files), streamed from upload.wikimedia.org",
      "dataset", data.fetchedAt.slice(0, 10), "https://commons.wikimedia.org/wiki/Category:Lingua_Libre_pronunciation-jpn",
      "Per recording, as on its Commons page: CC BY-SA 4.0, CC BY 4.0, CC0 or public domain (credited to each speaker). Streamed, never copied into the app's data.", now);
    report("Wikimedia Commons", stats, words_("'lingualibre','commons'"));
  } else log(`No ${RAW_FILE}: no Wikimedia Commons word recordings`);

  // Tofugu / WaniKani: spelling and reading are both in the name, so matches are exact.
  if (existsSync(join(raw, TOFUGU_RAW_FILE))) {
    const data = JSON.parse(readFileSync(join(raw, TOFUGU_RAW_FILE), "utf8")) as TofuguList;
    const stats = { files: data.files.length, unparsed: 0, none: 0, ambiguous: 0, linked: 0 };
    for (const f of data.files) {
      const p = parseTofuguPath(f.path);
      if (!p) { stats.unparsed++; continue; }
      const m = match(p.text, p.reading);
      if ("skip" in m) { stats[m.skip]++; continue; }
      const path = githubPath(f.path);
      ins.run(m.entryId, m.reading, `t${f.sha.slice(0, 12)}`, f.path.slice(f.path.lastIndexOf("/") + 1),
        `https://raw.githubusercontent.com/${data.repo}/${data.commit}/${path}`, `https://github.com/${data.repo}/blob/${data.commit}/${path}`,
        TOFUGU_CREDIT, "CC BY-SA 4.0", "tofugu", p.text);
      stats.linked++;
    }
    src.run("tofugu-word-audio", "Native word recordings by Tofugu / WaniKani (japanese-vocabulary-pronunciation-audio), streamed from raw.githubusercontent.com",
      "dataset", data.commit.slice(0, 12), `https://github.com/${data.repo}`,
      "CC BY-SA 4.0, attribution Tofugu / WaniKani (tofugu.com, wanikani.com). A mix of a professional Tokyo-accent male voice and an amateur Kansai-accent female voice. Streamed, never copied into the app's data.", now);
    report("Tofugu / WaniKani", stats, words_("'tofugu'"));
  } else log(`No ${TOFUGU_RAW_FILE}: no Tofugu / WaniKani word recordings`);

  log(`Words with a native recording: ${words_("'lingualibre','commons','tofugu'")}`);
}
