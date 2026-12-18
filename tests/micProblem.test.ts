// Why speech input can't record, in words (src/lib/mic.ts micProblem), with stand-in browsers.
import { describe, it, expect, afterEach, vi } from "vitest";
import { micProblem } from "../src/lib/mic.ts";

function browser(o: { media?: boolean; perm?: string; inputs?: number }) {
  vi.stubGlobal("MediaRecorder", class {});
  vi.stubGlobal("navigator", {
    mediaDevices: o.media === false ? undefined : {
      getUserMedia: async () => ({}),
      enumerateDevices: async () => Array.from({ length: o.inputs ?? 1 }, (_, i) => ({ kind: "audioinput", deviceId: `m${i}`, label: "" })),
    },
    permissions: { query: async () => ({ state: o.perm ?? "prompt" }) },
  });
}
afterEach(() => vi.unstubAllGlobals());

describe("micProblem", () => {
  it("is null when a microphone can be used", async () => {
    browser({});
    expect(await micProblem()).toBeNull();
  });
  it("names each reason", async () => {
    browser({ media: false });
    expect(await micProblem()).toMatch(/no microphone access|localhost/);
    browser({ perm: "denied" });
    expect(await micProblem()).toMatch(/blocked/);
    browser({ inputs: 0 });
    expect(await micProblem()).toMatch(/No microphone found/);
  });
});
