// The microphone choice (src/lib/mic.ts) with stand-in devices: the chosen mic is opened by id,
// found again by name when its id changes, and the default is used when it's gone.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { listMics, micChoice, openMic, releaseMic, setMicChoice, setRecogniserStop, silentMessage } from "../src/lib/mic.ts";

type Dev = { kind: string; deviceId: string; label: string };
let devices: Dev[];
let asked: (string | null)[];

function track(label: string) { return { label, stop() {} }; }
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  devices = [
    { kind: "audioinput", deviceId: "default", label: "Default - Headset (Controller)" },
    { kind: "audioinput", deviceId: "communications", label: "Communications - Headset (Controller)" },
    { kind: "audioinput", deviceId: "pad", label: "Headset (Controller)" },
    { kind: "audioinput", deviceId: "hx", label: "Microphone (HyperX)" },
    { kind: "audiooutput", deviceId: "spk", label: "Speakers" },
  ];
  asked = [];
  vi.stubGlobal("navigator", {
    mediaDevices: {
      enumerateDevices: async () => devices,
      getUserMedia: async (c: { audio: { deviceId?: { exact: string } } }) => {
        const id = c.audio.deviceId?.exact ?? null;
        asked.push(id);
        const d = id ? devices.find((x) => x.deviceId === id) : devices.find((x) => x.deviceId === "pad");
        if (!d) throw Object.assign(new Error("gone"), { name: "OverconstrainedError" });
        return { active: true, getAudioTracks: () => [track(d.label)], getTracks: () => [track(d.label)] };
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("microphone choice", () => {
  it("lists real microphones and what the default is", async () => {
    const r = await listMics(false);
    expect(r.mics.map((m) => m.label)).toEqual(["Headset (Controller)", "Microphone (HyperX)"]);
    expect(r.defaultLabel).toBe("Headset (Controller)");
    expect(r.hidden).toBe(false);
  });

  it("opens the default with no choice, and the chosen one by id", async () => {
    expect((await openMic()).label).toBe("Headset (Controller)");
    setMicChoice({ deviceId: "hx", label: "Microphone (HyperX)" });
    expect((await openMic()).label).toBe("Microphone (HyperX)");
    expect(asked).toEqual([null, "hx"]);
  });

  it("finds the chosen mic by name when its id changed, and falls back when it's gone", async () => {
    setMicChoice({ deviceId: "hx", label: "Microphone (HyperX)" });
    devices[3] = { ...devices[3], deviceId: "hx2" };
    expect((await openMic()).label).toBe("Microphone (HyperX)");
    expect(micChoice()).toEqual({ deviceId: "hx2", label: "Microphone (HyperX)" });
    devices.splice(3, 1);
    expect((await openMic()).label).toBe("Headset (Controller)");
  });

  it("names the mic when nothing was heard", () => {
    expect(silentMessage("Headset (Controller)")).toContain("“Headset (Controller)”");
  });

  it("takes turns with the phone's recogniser", async () => {
    const stopped: string[] = [];
    setRecogniserStop(() => stopped.push("recogniser"));
    const a = await openMic(() => stopped.push("recording a"));
    await openMic(() => stopped.push("recording b"));
    expect(stopped).toEqual(["recogniser", "recogniser"]);
    (a.stream as { active: boolean }).active = false; // a already finished
    releaseMic();
    expect(stopped).toEqual(["recogniser", "recogniser", "recording b"]);
    releaseMic();
    expect(stopped.length).toBe(3);
    setRecogniserStop(() => {});
  });
});
