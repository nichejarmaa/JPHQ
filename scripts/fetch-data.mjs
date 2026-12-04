// Downloads the open dictionary datasets into data/raw and records where they came from.
// Usage: npm run fetch-data            (latest jmdict-simplified release)
//        npm run fetch-data -- 3.6.2+20261201004531   (pin a release tag)
import { mkdir, writeFile, readdir, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fetchTofuguAudio, fetchWordAudio } from "./fetch-word-audio.mjs";
import { fetchWiktionary } from "./fetch-wiktionary.mjs";

const RAW = join(import.meta.dirname, "..", "data", "raw");
const REPO = "scriptin/jmdict-simplified";
const WANTED = ["jmdict-examples-eng", "jmdict-eng", "kanjidic2-en", "kradfile", "radkfile"];

const tag = process.argv[2];
const releaseUrl = `https://api.github.com/repos/${REPO}/releases/${tag ? `tags/${encodeURIComponent(tag)}` : "latest"}`;
// In GitHub Actions the workflow token lifts the anonymous API rate limit (shared runners hit it).
const auth = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
const release = await (await fetch(releaseUrl, { headers: { "User-Agent": "japanese-hq-fetch", ...auth } })).json();
if (!release.assets) throw new Error(`Could not read release: ${JSON.stringify(release).slice(0, 200)}`);

await mkdir(RAW, { recursive: true });
for (const f of await readdir(RAW)) await rm(join(RAW, f), { recursive: true, force: true });

const files = [];
for (const name of WANTED) {
  // "jmdict-eng-3.6.2..." must not match "jmdict-eng-common-..."
  const asset = release.assets.find(
    (a) => a.name.endsWith(".json.tgz") && a.name.startsWith(`${name}-`) && /^\d/.test(a.name.slice(name.length + 1)),
  );
  if (!asset) throw new Error(`Release ${release.tag_name} has no ${name} asset`);
  process.stdout.write(`Downloading ${asset.name} (${(asset.size / 1e6).toFixed(1)} MB)... `);
  const buf = Buffer.from(await (await fetch(asset.browser_download_url)).arrayBuffer());
  const tgz = join(RAW, asset.name);
  await writeFile(tgz, buf);
  execFileSync("tar", ["-xzf", asset.name], { cwd: RAW });
  await rm(tgz);
  files.push({ dataset: name, asset: asset.name, url: asset.browser_download_url, bytes: asset.size });
  console.log("ok");
}

// Smaller datasets fetched as plain files.
const RAW_GH = "https://raw.githubusercontent.com";
const EXTRA = [
  ...["n5", "n4", "n3", "n2", "n1"].map((n) => ({
    dataset: "jlpt-waller", file: `jlpt-${n}.csv`, url: `${RAW_GH}/stephenmk/yomitan-jlpt-vocab/main/original_data/${n}.csv`,
  })),
  { dataset: "kanjium", file: "kanjium-accents.txt", url: `${RAW_GH}/mifunetoshiro/kanjium/master/data/source_files/raw/accents.txt` },
  { dataset: "kanjium", file: "kanjium-phonetics.txt", url: `${RAW_GH}/mifunetoshiro/kanjium/master/data/source_files/phonetics.txt` },
  { dataset: "kanjium", file: "kanjium-lookalikes.txt", url: `${RAW_GH}/mifunetoshiro/kanjium/master/data/source_files/lookalikes.txt` },
  // Tatoeba: which Japanese sentences have native recordings (+ speaker, licence), and all Japanese
  // sentence texts (so recorded sentences outside the JMdict-linked set can be shown).
  { dataset: "tatoeba-audio", file: "tatoeba-jpn-audio.tsv.bz2", url: "https://downloads.tatoeba.org/exports/per_language/jpn/jpn_sentences_with_audio.tsv.bz2" },
  { dataset: "tatoeba-audio", file: "tatoeba-jpn-sentences.tsv.bz2", url: "https://downloads.tatoeba.org/exports/per_language/jpn/jpn_sentences.tsv.bz2" },
  // English translations for those sentences: Japanese→English links + English sentence texts.
  { dataset: "tatoeba-audio", file: "tatoeba-jpn-eng-links.tsv.bz2", url: "https://downloads.tatoeba.org/exports/per_language/jpn/jpn-eng_links.tsv.bz2" },
  { dataset: "tatoeba-audio", file: "tatoeba-eng-sentences.tsv.bz2", url: "https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2" },
  { dataset: "kanjium", file: "kanjium-wikipedia-freq.txt", url: `${RAW_GH}/mifunetoshiro/kanjium/master/data/source_files/raw/wikipedia_freq.txt` },
];
for (const x of EXTRA) {
  process.stdout.write(`Downloading ${x.file}... `);
  const res = await fetch(x.url);
  if (!res.ok) throw new Error(`${x.url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(join(RAW, x.file), buf);
  files.push({ ...x, bytes: buf.length });
  console.log(`ok (${(buf.length / 1e6).toFixed(2)} MB)`);
}

// KanjiVG (stroke order) — single gzipped XML from the latest release.
const kvg = await (await fetch("https://api.github.com/repos/KanjiVG/kanjivg/releases/latest", { headers: { "User-Agent": "japanese-hq-fetch", ...auth } })).json();
const kvgAsset = kvg.assets?.find((a) => /^kanjivg-\d+\.xml\.gz$/.test(a.name));
if (kvgAsset) {
  process.stdout.write(`Downloading ${kvgAsset.name} (${(kvgAsset.size / 1e6).toFixed(1)} MB)... `);
  const buf = Buffer.from(await (await fetch(kvgAsset.browser_download_url)).arrayBuffer());
  await writeFile(join(RAW, "kanjivg.xml.gz"), buf);
  files.push({ dataset: "kanjivg", asset: kvgAsset.name, url: kvgAsset.browser_download_url, bytes: buf.length, release: kvg.tag_name });
  console.log("ok");
}

// Native recordings of single words on Wikimedia Commons: names, speakers and licences only.
// Optional: if Commons can't be reached, words keep the synthetic voice and the rest still imports.
try {
  files.push({ dataset: "commons-word-audio", ...(await fetchWordAudio(RAW)) });
} catch (e) {
  console.warn(`Word recordings (Commons) skipped: ${e.message}`);
}
try {
  files.push({ dataset: "tofugu-word-audio", ...(await fetchTofuguAudio(RAW)) });
} catch (e) {
  console.warn(`Word recordings (Tofugu / WaniKani) skipped: ${e.message}`);
}
// Japanese definitions: Japanese Wiktionary via kaikki.org. Optional too: without it words keep
// their English definitions (and any dictionaries the learner imports).
try {
  process.stdout.write("Downloading Japanese Wiktionary (kaikki.org)... ");
  files.push({ dataset: "wiktionary-ja", ...(await fetchWiktionary(RAW, (s) => console.log(`ok\n${s}`))) });
} catch (e) {
  console.log("");
  console.warn(`Japanese definitions (Wiktionary) skipped: ${e.message}`);
}

const manifest = {
  source: `https://github.com/${REPO}`,
  release: release.tag_name,
  published_at: release.published_at,
  fetched_at: new Date().toISOString(),
  files,
  licenses: {
    "JMdict / KANJIDIC2 / KRADFILE / RADKFILE":
      "EDRDG Licence, CC BY-SA 4.0 — https://www.edrdg.org/edrdg/licence.html",
    "Example sentences (jmdict-examples)": "Tatoeba project, CC BY 2.0 FR — https://tatoeba.org/en/terms_of_use",
    "JSON conversion": "jmdict-simplified, CC BY-SA 4.0",
    "JLPT lists": "Jonathan Waller (tanos.co.uk), CC BY; JMdict id mapping by stephenmk/yomitan-jlpt-vocab, CC BY-SA 4.0. Unofficial.",
    Kanjium: "mifunetoshiro/kanjium, CC BY-SA 4.0 (pitch accent upstream source not stated)",
    KanjiVG: "Ulrich Apel, CC BY-SA 3.0 — https://kanjivg.tagaini.net",
    "Tatoeba audio": "Licence chosen per recording (CC BY 4.0, CC BY-NC 4.0, or none = Tatoeba-only). Streamed from tatoeba.org for personal study; never redistributed.",
    "Word recordings (Tofugu / WaniKani)": "github.com/tofugu/japanese-vocabulary-pronunciation-audio, CC BY-SA 4.0, attribution Tofugu / WaniKani. Only the list is downloaded; the audio is streamed from raw.githubusercontent.com at a pinned commit.",
    "Word recordings (Wikimedia Commons)": "Per file: CC BY-SA 4.0, CC BY 4.0, CC0 or public domain (Lingua Libre and other Commons pronunciation files). Only the list is downloaded; the audio is streamed from upload.wikimedia.org.",
    "Japanese definitions (Wiktionary)": "日本語版ウィクショナリー (ja.wiktionary.org), CC BY-SA 4.0, Wiktionary contributors; extracted by kaikki.org with wiktextract. Each definition links to its Wiktionary page.",
  },
};
await writeFile(join(RAW, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`Done. Files in data/raw:\n${(await readdir(RAW)).join("\n")}`);
