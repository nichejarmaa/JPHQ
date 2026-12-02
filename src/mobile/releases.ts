// Phone app only: what the GitHub releases of the public repo offer (app updates and reference data)
// and how to fetch them. Release asset downloads have no CORS headers, so in the Android app they
// go through Capacitor's native HTTP; a desktop browser (development) uses fetch.
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { FileTransfer } from "@capacitor/file-transfer";
import { REFERENCE_SCHEMA_VERSION } from "../../server/core/db.ts";

export const REPO = "nichejarmaa/JPHQ";
export const native = Capacitor.isNativePlatform();

interface Asset { name: string; size: number; browser_download_url: string }
interface Release { tag_name: string; draft: boolean; prerelease: boolean; assets: Asset[] }

// Development override: a folder URL holding reference.json and reference-mobile.db.gz, set at
// build time (VITE_REFERENCE_BASE) or in the browser (localStorage "jhq.referenceBase").
function devReferenceBase(): string | null {
  let stored: string | null = null;
  try { stored = localStorage.getItem("jhq.referenceBase"); } catch { /* storage blocked */ }
  const base = stored || (import.meta.env.VITE_REFERENCE_BASE as string | undefined) || null;
  return base ? new URL(base.endsWith("/") ? base : `${base}/`, location.href).href : null;
}

async function getJson<T>(url: string, o: { github?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = o.github ? { accept: "application/vnd.github+json" } : {};
  if (native && !url.startsWith(location.origin)) {
    const r = await CapacitorHttp.get({ url, headers, responseType: "json" });
    if (r.status >= 400) throw new Error(`${url} answered ${r.status}`);
    return (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as T;
  }
  const r = await fetch(url, { headers, cache: "no-store" });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.json() as Promise<T>;
}

let releasesCache: { at: number; list: Release[] } | null = null;
async function releases(): Promise<Release[]> {
  if (releasesCache && Date.now() - releasesCache.at < 5 * 60_000) return releasesCache.list;
  const list = (await getJson<Release[]>(`https://api.github.com/repos/${REPO}/releases?per_page=15`, { github: true }))
    .filter((r) => !r.draft && !r.prerelease);
  releasesCache = { at: Date.now(), list };
  return list;
}

// ---------- Reference data ----------

export interface ReferenceOffer { builtAt: string; size: number; gzSize: number; url: string }

interface ReferenceJson {
  schemaVersion: number;
  builtAt: string;
  mobile: { file: string; size: number; gzSize: number; sha256: string };
}

// The newest published reference data this app version can use (same schema), or null.
export async function latestReference(): Promise<ReferenceOffer | null> {
  const base = devReferenceBase();
  if (base) {
    const j = await getJson<ReferenceJson>(new URL("reference.json", base).href);
    return j.schemaVersion === REFERENCE_SCHEMA_VERSION
      ? { builtAt: j.builtAt, size: j.mobile.size, gzSize: j.mobile.gzSize, url: new URL(j.mobile.file, base).href } : null;
  }
  for (const r of await releases()) {
    const json = r.assets.find((a) => a.name === "reference.json");
    if (!json) continue;
    const j = await getJson<ReferenceJson>(json.browser_download_url);
    const gz = r.assets.find((a) => a.name === j.mobile?.file);
    if (gz && j.schemaVersion === REFERENCE_SCHEMA_VERSION) {
      return { builtAt: j.builtAt, size: j.mobile.size, gzSize: j.mobile.gzSize, url: gz.browser_download_url };
    }
  }
  return null;
}

// ---------- App updates ----------

// Same rule as android/app/build.gradle: versionCode = major*10000 + minor*100 + patch.
export const versionCode = (v: string) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0;
};

export interface AppOffer { version: string; code: number; url: string; size: number; file: string }

export async function latestApp(): Promise<AppOffer | null> {
  for (const r of await releases()) {
    const apk = r.assets.find((a) => /^JPHQ-\d+\.\d+\.\d+\.apk$/.test(a.name));
    if (!apk) continue;
    const version = apk.name.slice(5, -4);
    return { version, code: versionCode(version), url: apk.browser_download_url, size: apk.size, file: apk.name };
  }
  return null;
}

// ---------- Downloads ----------

export type Progress = (done: number, total: number) => void;

// Downloads to the app's cache folder natively (no CORS, nothing large crosses the JS bridge) and
// returns the file's path; in a browser, returns the response body directly.
export async function downloadNative(url: string, name: string, total: number, onProgress: Progress): Promise<string> {
  const { uri } = await Filesystem.getUri({ directory: Directory.Cache, path: name });
  await Filesystem.deleteFile({ directory: Directory.Cache, path: name }).catch(() => {});
  const sub = await FileTransfer.addListener("progress", (p) => onProgress(p.bytes, p.lengthComputable ? p.contentLength : total));
  try {
    const r = await FileTransfer.downloadFile({ url, path: uri, progress: true });
    return r.path ?? uri;
  } finally {
    await sub.remove();
  }
}

export async function removeCached(name: string) {
  await Filesystem.deleteFile({ directory: Directory.Cache, path: name }).catch(() => {});
}

// A byte stream of url, with download progress. Native: downloaded to a file first, then read back
// through the WebView's local file URL.
export async function openStream(url: string, total: number, onProgress: Progress, cacheName: string): Promise<ReadableStream<Uint8Array>> {
  if (native && !url.startsWith(location.origin)) {
    const path = await downloadNative(url, cacheName, total, onProgress);
    const r = await fetch(Capacitor.convertFileSrc(path));
    if (!r.ok || !r.body) throw new Error("Could not read the downloaded file.");
    return r.body;
  }
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status}).`);
  let done = 0;
  return r.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, c) { done += chunk.byteLength; onProgress(done, total); c.enqueue(chunk); },
  }));
}
