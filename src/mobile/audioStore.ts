// Phone app: native recordings saved for offline use, in the app's private storage: Tatoeba
// sentence recordings as audio/<audio id>.mp3, word recordings as audio/<key>.<wav|oga|mp3|...>
// (key "w<Commons page id>", or "t<git blob id prefix>" for Tofugu / WaniKani). Downloads go through the native layer: tatoeba.org sends no CORS
// headers, so the WebView couldn't fetch the files itself.
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { FileTransfer } from "@capacitor/file-transfer";
import type { AudioKey, AudioStore } from "../lib/offlineAudio.ts";
import { audioUrl, WORD_KEY, wordAudioHostOk } from "../../server/audio.ts";

const DIR = "audio";
const FILE = /^(\d+)\.mp3$/;
const WORD_FILE = /^([wt][0-9a-f]+)\.([a-z0-9]+)$/;
const extOf = (url: string) => /\.([a-z0-9]+)$/i.exec(new URL(url).pathname)?.[1].toLowerCase() ?? "bin";

export async function nativeAudioStore(): Promise<AudioStore> {
  await Filesystem.mkdir({ directory: Directory.Data, path: DIR, recursive: true }).catch(() => {}); // exists already
  const base = (await Filesystem.getUri({ directory: Directory.Data, path: DIR })).uri;
  // Word recordings keep the original file type, so their file names are remembered from list/save.
  const wordFiles = new Map<string, string>();
  const fileOf = (key: AudioKey) => (typeof key === "number" ? `${key}.mp3` : wordFiles.get(key) ?? `${key}.bin`);
  return {
    async list() {
      const { files } = await Filesystem.readdir({ directory: Directory.Data, path: DIR }).catch(() => ({ files: [] as { name: string; size: number }[] }));
      const ids: AudioKey[] = [];
      let bytes = 0;
      for (const f of files) {
        const m = FILE.exec(f.name);
        const w = WORD_FILE.exec(f.name);
        if (m) ids.push(Number(m[1]));
        else if (w && WORD_KEY.test(w[1])) { ids.push(w[1]); wordFiles.set(w[1], f.name); }
        else continue;
        bytes += f.size ?? 0;
      }
      return { ids, bytes };
    },
    async save(key, url) {
      const word = typeof key === "string";
      if (word && !(WORD_KEY.test(key) && wordAudioHostOk(url))) throw new Error("Not a word recording");
      const name = word ? `${key}.${extOf(url)}` : `${key}.mp3`;
      const part = `${DIR}/${key}.part`;
      const partUri = (await Filesystem.getUri({ directory: Directory.Data, path: part })).uri;
      await FileTransfer.downloadFile({ url: word ? url : audioUrl(key), path: partUri });
      const info = await Filesystem.stat({ directory: Directory.Data, path: part });
      if (!info.size) throw new Error("Empty download");
      await Filesystem.rename({ directory: Directory.Data, from: part, to: `${DIR}/${name}` });
      if (word) wordFiles.set(key, name);
      return info.size;
    },
    src: (key) => Capacitor.convertFileSrc(`${base}/${fileOf(key)}`),
    async clear() {
      await Filesystem.rmdir({ directory: Directory.Data, path: DIR, recursive: true }).catch(() => {});
      await Filesystem.mkdir({ directory: Directory.Data, path: DIR, recursive: true }).catch(() => {});
      wordFiles.clear();
    },
  };
}
