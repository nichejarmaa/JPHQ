// Lists native recordings of single Japanese words on Wikimedia Commons and in the Tofugu / WaniKani
// repository on GitHub (file names, speakers and licences only: no audio is downloaded). The
// importer (server/import/wordAudio.ts) matches them to JMdict entries; the app streams the files
// from upload.wikimedia.org or raw.githubusercontent.com when played.
//   node scripts/fetch-word-audio.mjs [output folder] [--skip-commons]
//   (default folder data/raw; fetch-data.mjs calls both parts)
//
// Sources:
//  - Lingua Libre (Category:Lingua Libre pronunciation-jpn): "LL-Q5287 (jpn)-<speaker>-<word>.wav".
//    Listed per licence with Commons search (incategory:A incategory:B), a few requests in all;
//    files without a recognised free licence category are left out.
//  - Other Commons pronunciation files ("Ja-<romaji>.ogg"): their description gives the word as
//    「<spelling>」(<reading>, ...) for some of them; the importer uses only those.
//
// Wikimedia allows 10 requests a minute to clients that don't identify themselves with a contact
// (https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits), so requests are spaced 6.5 s apart
// (~5 minutes in all). Set JHQ_WIKIMEDIA_CONTACT to an email address or URL of yours to be allowed
// more and go faster.
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const API = "https://commons.wikimedia.org/w/api.php";
const CONTACT = process.env.JHQ_WIKIMEDIA_CONTACT?.trim();
const UA = `JapaneseHQ-fetch-data/1.0${CONTACT ? ` (${CONTACT})` : ""} node-fetch`;
const SPACING_MS = CONTACT ? 400 : 6500;
export const FILE = "commons-word-audio.json";

const LL_CATEGORY = "Lingua Libre pronunciation-jpn";
// Commons licence category → short name shown in the app.
const LL_LICENSES = { "CC-BY-SA-4.0": "CC BY-SA 4.0", "CC-BY-4.0": "CC BY 4.0", "CC-Zero": "CC0" };
const COMMONS_CATEGORIES = ["Japanese pronunciation", "Japanese vocabulary pronunciation from WaniKani and Tofugu"];
// Free licences accepted for the other Commons files (extmetadata LicenseShortName). GFDL-only
// files are left out: GFDL asks for the full licence text to travel with the work.
const FREE = /^(CC0|Public domain|PD|CC BY(-SA)? \d(\.\d)?)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
let calls = 0;
async function query(params) {
  const url = new URL(API);
  for (const [k, v] of Object.entries({ action: "query", format: "json", formatversion: "2", maxlag: "5", ...params })) url.searchParams.set(k, v);
  for (let attempt = 0; ; attempt++) {
    await sleep(Math.max(0, last + SPACING_MS - Date.now()));
    last = Date.now();
    calls++;
    const res = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA } });
    const retry = Number(res.headers.get("retry-after")) || 10 * (attempt + 1);
    if (res.ok) {
      const j = await res.json();
      if (!j.error) return j;
      if (j.error.code !== "maxlag") throw new Error(`Commons API: ${j.error.code} ${j.error.info}`);
    } else if (res.status !== 429 && res.status < 500) {
      throw new Error(`Commons API: HTTP ${res.status}`);
    }
    if (attempt >= 6) throw new Error(`Commons API: still refused after ${attempt + 1} tries (HTTP ${res.status})`);
    await sleep(retry * 1000);
  }
}

const stripHtml = (s) => s.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

// Lingua Libre: one search per licence (each file carries exactly one licence category).
async function linguaLibre() {
  const out = new Map();
  for (const [cat, license] of Object.entries(LL_LICENSES)) {
    let offset = 0;
    for (;;) {
      const j = await query({
        list: "search", srnamespace: "6", srlimit: "500", srprop: "", srinfo: "totalhits", sroffset: String(offset),
        srsearch: `incategory:"${LL_CATEGORY}" incategory:"${cat}"`,
      });
      for (const r of j.query.search) if (!out.has(r.pageid)) out.set(r.pageid, { pageid: r.pageid, title: r.title.replace(/^File:/, ""), source: "lingualibre", license });
      if (!j.continue?.sroffset) break;
      offset = j.continue.sroffset;
    }
  }
  return [...out.values()];
}

// Other Commons files: description, author and licence of every file in the categories.
async function otherCommons() {
  const out = new Map();
  for (const cat of COMMONS_CATEGORIES) {
    let cont = {};
    for (;;) {
      const j = await query({
        generator: "categorymembers", gcmtitle: `Category:${cat}`, gcmtype: "file", gcmlimit: "50",
        prop: "imageinfo", iiprop: "extmetadata", iiextmetadatafilter: "LicenseShortName|Artist|ImageDescription", ...cont,
      });
      for (const p of j.query?.pages ?? []) {
        const m = p.imageinfo?.[0]?.extmetadata;
        if (!m || p.title.startsWith("File:LL-")) continue; // Lingua Libre files come from the list above
        const license = stripHtml(m.LicenseShortName?.value ?? "");
        if (!FREE.test(license)) continue;
        out.set(p.pageid, {
          pageid: p.pageid, title: p.title.replace(/^File:/, ""), source: "commons", license,
          speaker: stripHtml(m.Artist?.value ?? "") || null,
          description: stripHtml(m.ImageDescription?.value ?? ""),
        });
      }
      if (!j.continue) break;
      cont = j.continue;
    }
  }
  return [...out.values()];
}

export async function fetchWordAudio(dir, log = console.log) {
  const t0 = Date.now();
  const info = await query({ prop: "categoryinfo", titles: `Category:${LL_CATEGORY}` });
  const llTotal = info.query.pages[0]?.categoryinfo?.files ?? null;
  const ll = await linguaLibre();
  log(`Lingua Libre: ${ll.length} of ${llTotal} Japanese recordings have a recognised free licence`);
  const other = await otherCommons();
  log(`Other Commons pronunciation files with a free licence: ${other.length}`);
  const body = JSON.stringify({ fetchedAt: new Date().toISOString(), lingualibreCategoryFiles: llTotal, files: [...ll, ...other] });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, FILE), body);
  log(`${FILE}: ${(body.length / 1e6).toFixed(2)} MB, ${calls} requests in ${Math.round((Date.now() - t0) / 1000)} s`);
  return { file: FILE, url: "https://commons.wikimedia.org/wiki/Category:Lingua_Libre_pronunciation-jpn", bytes: body.length };
}

// ---- Tofugu / WaniKani (GitHub) ----
// github.com/tofugu/japanese-vocabulary-pronunciation-audio: ~6,300 words recorded for WaniKani,
// CC BY-SA 4.0, named "<spelling>【<reading>】.mp3". Pinned to one commit (the repository hasn't
// changed since 2019) so the stream addresses never move; one GitHub API request lists the files.
export const TOFUGU_FILE = "tofugu-word-audio.json";
export const TOFUGU_REPO = "tofugu/japanese-vocabulary-pronunciation-audio";
export const TOFUGU_COMMIT = "9725e0e7d628ab616e8b14e126d3daa33eba8d36";

export async function fetchTofuguAudio(dir, log = console.log) {
  const headers = { "User-Agent": "japanese-hq-fetch" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${TOFUGU_REPO}/git/trees/${TOFUGU_COMMIT}?recursive=1`, { headers });
  if (!res.ok) throw new Error(`GitHub API: HTTP ${res.status}`);
  const tree = await res.json();
  if (tree.truncated) throw new Error("GitHub returned a truncated file list");
  // Only the mp3 copies (the ogg folder holds the same words).
  const files = tree.tree
    .filter((t) => t.type === "blob" && t.path.startsWith("lib/mp3/") && t.path.endsWith(".mp3"))
    .map((t) => ({ path: t.path, sha: t.sha }));
  const body = JSON.stringify({ repo: TOFUGU_REPO, commit: TOFUGU_COMMIT, fetchedAt: new Date().toISOString(), files });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, TOFUGU_FILE), body);
  log(`Tofugu / WaniKani: ${files.length} word recordings listed (${TOFUGU_FILE})`);
  return { file: TOFUGU_FILE, url: `https://github.com/${TOFUGU_REPO}/tree/${TOFUGU_COMMIT}`, bytes: body.length };
}

if (import.meta.main) {
  const dir = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? join(import.meta.dirname, "..", "data", "raw");
  if (!process.argv.includes("--skip-commons")) await fetchWordAudio(dir);
  await fetchTofuguAudio(dir);
}
