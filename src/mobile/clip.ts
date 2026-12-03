// Phone app: a native recording's bytes for speaking practice. The copy saved for offline study
// (src/mobile/audioStore.ts) when there is one, else fetched by the native layer (tatoeba.org
// sends no CORS headers, so the WebView can't fetch it itself).
import { CapacitorHttp } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { audioUrl } from "../../server/audio.ts";

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;

export async function nativeClip(audioId: number): Promise<ArrayBuffer> {
  const saved = await Filesystem.readFile({ directory: Directory.Data, path: `audio/${audioId}.mp3` }).catch(() => null);
  if (saved && typeof saved.data === "string") return bytes(saved.data);
  const r = await CapacitorHttp.get({ url: audioUrl(audioId), responseType: "arraybuffer" });
  if (r.status !== 200 || typeof r.data !== "string") throw new Error(`Tatoeba answered ${r.status} (offline?)`);
  return bytes(r.data);
}
