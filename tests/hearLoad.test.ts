// When the PC's speech module can't load (after an update removed its old file), speech input says
// so, and tries again next time instead of staying "unavailable" until the app restarts.
import { describe, it, expect, vi } from "vitest";

let fail = true;
vi.mock("../src/lib/whisper.ts", () => {
  if (fail) throw new Error("Failed to fetch dynamically imported module: /assets/whisper-old.js");
  return { whisperHearer: () => ({ name: "Whisper" }) };
});

describe("loading speech input", () => {
  it("keeps the reason, and retries", async () => {
    const { getHearer, hearerLoadError } = await import("../src/lib/hear.ts");
    expect(await getHearer()).toBeNull();
    expect(hearerLoadError()).toBeTruthy(); // vitest wraps the module error in its own message
    fail = false;
    vi.resetModules(); // the module mock factory runs again on the next import
    expect(await getHearer()).toMatchObject({ name: "Whisper" });
  });
});
