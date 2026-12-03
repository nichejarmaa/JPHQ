// The bytes of a native recording, so speaking practice can analyse its pitch in the page.
// Desktop/browser: through the server (/api/audio/clip, server/audioClip.ts). Phone app: read from
// the device or fetched natively (src/mobile/clip.ts). A phone build in a plain browser has none.
let source: ((audioId: number) => Promise<ArrayBuffer>) | null = import.meta.env.VITE_TARGET === "mobile" ? null : async (id) => {
  const r = await fetch(`/api/audio/clip/${id}`);
  if (!r.ok) throw new Error(r.status === 502 ? "Tatoeba didn't send the recording (offline?)" : `${r.status} ${r.statusText}`);
  return r.arrayBuffer();
};
export function setClipSource(s: typeof source) { source = s; }
export const clipAvailable = () => source !== null;
export function clipBytes(audioId: number): Promise<ArrayBuffer> {
  if (!source) return Promise.reject(new Error("Not available here"));
  return source(audioId);
}
