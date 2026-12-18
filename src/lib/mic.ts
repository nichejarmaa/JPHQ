// Which microphone to record from (Settings → Speech input), on this device only (localStorage).
// Every recording goes through openMic(): Whisper hearing, the speaking drills, conversation cards.
// Device ids can change (a USB mic in another port, a browser reset), so the label is kept too and
// matched when the id isn't found. With no choice, or the chosen mic gone, the system default is used.
const KEY = "jhq.mic";
const BASE = { echoCancellation: true, noiseSuppression: true } as const;

export interface MicChoice { deviceId: string; label: string }
export interface Mic { deviceId: string; label: string }

export function micChoice(): MicChoice | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null") as MicChoice | null; } catch { return null; }
}
export function setMicChoice(c: MicChoice | null) {
  if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY);
}

// The system's pseudo-devices ("default", "communications") aren't real microphones; before the
// microphone is allowed, browsers list them with no id and no name.
const real = (d: MediaDeviceInfo) => d.kind === "audioinput" && !!d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications";

// The microphones, with names. Names are only given once the app may use the microphone, so if
// they're blank and ask is set, this asks for it (opens the default mic for a moment).
// defaultLabel: what the system default is now, when the system says; hidden: there are
// microphones the system won't name or tell apart yet.
export async function listMics(ask = true): Promise<{ mics: Mic[]; defaultLabel: string | null; hidden: boolean }> {
  let all = await navigator.mediaDevices.enumerateDevices();
  if (ask && all.some((d) => d.kind === "audioinput" && !d.label)) {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    all = await navigator.mediaDevices.enumerateDevices();
  }
  const def = all.find((d) => d.kind === "audioinput" && d.deviceId === "default");
  return {
    mics: all.filter(real).map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` })),
    defaultLabel: def?.label.replace(/^Default - /, "") || null,
    hidden: all.some((d) => d.kind === "audioinput" && !d.label),
  };
}

// The chosen mic as it's known now: by id, else by name (and the new id is remembered).
async function resolveChoice(): Promise<string | null> {
  const c = micChoice();
  if (!c) return null;
  const mics = (await navigator.mediaDevices.enumerateDevices()).filter(real);
  if (mics.some((d) => d.deviceId === c.deviceId)) return c.deviceId;
  const byName = mics.find((d) => d.label && d.label === c.label);
  if (byName) { setMicChoice({ deviceId: byName.deviceId, label: c.label }); return byName.deviceId; }
  return null;
}

// On the phone, Android's speech recogniser and a recording can't share the microphone, so
// whichever starts stops the other: openMic() stops the recogniser (hook set by
// src/mobile/native.ts), and the recogniser calls releaseMic() to end open recordings.
let stopRecogniser: (() => void) | null = null;
export function setRecogniserStop(f: () => void) { stopRecogniser = f; }
const holders: { stream: MediaStream; release: () => void }[] = [];
export function releaseMic() {
  for (const h of holders.splice(0)) if (h.stream.active) h.release();
}

// What stops recording on this PC or browser, in words, or null when nothing obvious does.
export async function micProblem(): Promise<string | null> {
  const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  if (!md?.getUserMedia) {
    return typeof isSecureContext !== "undefined" && !isSecureContext
      ? "Microphones only work on this computer's own address (localhost) or over https, and this page is neither."
      : "This browser gives pages no microphone access.";
  }
  if (typeof MediaRecorder === "undefined") return "This browser can't record audio.";
  const perm = await navigator.permissions?.query({ name: "microphone" as PermissionName }).then((p) => p.state, () => null);
  if (perm === "denied") return "Microphone access is blocked for Japanese HQ. Allow it in Windows Settings → Privacy & security → Microphone (in a browser, also in the site's settings).";
  const devices = await md.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
  if (!devices.some((d) => d.kind === "audioinput")) return "No microphone found. Plug one in, or check Windows Settings → System → Sound → Input.";
  return null;
}

export const MIC_REFUSED = "Microphone access was refused. Allow it for Japanese HQ (system or app settings) and try again.";

// Opens the chosen microphone (or the default). label: the mic actually used, for messages.
// release: stops this recording, should the phone's recogniser need the microphone.
// Throws an Error whose message can be shown as it is.
export async function openMic(release?: () => void): Promise<{ stream: MediaStream; label: string }> {
  stopRecogniser?.();
  let stream: MediaStream;
  try {
    const id = await resolveChoice();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { ...BASE, deviceId: { exact: id } } : BASE });
    } catch (e) {
      if ((e as Error).name !== "OverconstrainedError" && (e as Error).name !== "NotFoundError") throw e;
      stream = await navigator.mediaDevices.getUserMedia({ audio: BASE }); // the chosen one went away
    }
  } catch (e) {
    throw new Error((e as Error).name === "NotAllowedError" ? MIC_REFUSED : `No microphone: ${(e as Error).message}`);
  }
  if (release) holders.push({ stream, release });
  return { stream, label: stream.getAudioTracks()[0]?.label || "the default microphone" };
}

// The message for a recording with no voice in it, naming the mic it came from (on the PC, where
// there can be several; the phone app has one and no picker).
export const silentMessage = (label: string) => import.meta.env.VITE_TARGET === "mobile"
  ? "Didn't hear anything. Speak a little louder, closer to the phone."
  : `Didn't hear anything from “${label}”. If that's the wrong microphone, pick yours in Settings → Speech input; otherwise speak a little louder.`;

// Loudness of a stream, 0–1, about 10 times a second, for a level meter. Returns a stop function.
export function watchLevel(stream: MediaStream, on: (level: number) => void): () => void {
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    // RMS on a log scale: quiet room ≈ 0, normal speech near the mic ≈ 0.6–0.9.
    const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-9);
    on(Math.max(0, Math.min(1, (db + 60) / 50)));
  }, 100);
  return () => { clearInterval(timer); void ctx.close(); };
}
