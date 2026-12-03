// Downloads Japanese Wiktionary (日本語版ウィクショナリー, CC BY-SA 4.0, Wiktionary contributors) as
// extracted by kaikki.org with wiktextract: one gzipped JSON line per word and part of speech, for
// every language Japanese Wiktionary describes (~63 MB). The importer (server/import/wiktionary.ts)
// keeps the Japanese words and matches them to JMdict entries for Japanese definitions.
//   node scripts/fetch-wiktionary.mjs [output folder]   (default data/raw; fetch-data.mjs calls it)
// Not the English Wiktionary extract (kaikki.org/dictionary/...): that one glosses in English.
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const KAIKKI = "https://kaikki.org/jawiktionary";
export const FILE = "jawiktionary.jsonl.gz";
export const META_FILE = "jawiktionary.json";

export async function fetchWiktionary(dir, log = console.log) {
  const headers = { "User-Agent": "japanese-hq-fetch" };
  // The page names the Wiktionary dump the extract was made from: "... from the jawiktionary dump dated 2026-11-01".
  const page = await fetch(`${KAIKKI}/rawdata.html`, { headers }).then((r) => (r.ok ? r.text() : "")).catch(() => "");
  const dumpDate = /dump\s+dated\s+(\d{4}-\d{2}-\d{2})/.exec(page.replace(/<[^>]*>/g, " ").replace(/\s+/g, " "))?.[1] ?? null;
  const url = `${KAIKKI}/raw-wiktextract-data.jsonl.gz`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) throw new Error(`${url}: not a gzip file`);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, FILE), buf);
  const lastModified = res.headers.get("last-modified");
  const meta = { url, page: `${KAIKKI}/rawdata.html`, dumpDate, lastModified, fetchedAt: new Date().toISOString(), bytes: buf.length };
  await writeFile(join(dir, META_FILE), JSON.stringify(meta, null, 2));
  log(`Japanese Wiktionary (kaikki.org): ${(buf.length / 1e6).toFixed(1)} MB, dump ${dumpDate ?? `of unknown date (file ${lastModified})`}`);
  return { file: FILE, url, bytes: buf.length, dumpDate };
}

if (import.meta.main) await fetchWiktionary(process.argv[2] ?? join(import.meta.dirname, "..", "data", "raw"));
