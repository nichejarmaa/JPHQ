// A lone kana reaches every synthetic voice as katakana, so は and へ aren't read as the particles
// "wa" and "e"; words, sentences and the particles themselves are left as they are.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KANA } from "../shared/kana.ts";
import { clipName } from "../server/voicevox.ts";

type Speech = typeof import("../src/lib/speech.ts");
let said: string[], clips: string[];
beforeEach(() => {
  vi.resetModules();
  said = []; clips = [];
  vi.stubGlobal("speechSynthesis", { getVoices: () => [{ name: "Haruka", lang: "ja-JP" }], cancel() {}, speak: (u: { text: string }) => { said.push(u.text); } });
  vi.stubGlobal("SpeechSynthesisUtterance", class { text: string; constructor(text: string) { this.text = text; } });
  vi.stubGlobal("Audio", class { constructor(url: string) { clips.push(new URL(url, "http://x").searchParams.get("text")!); } play() { return Promise.resolve(); } pause() {} });
  vi.stubGlobal("fetch", async (url: string) => { const t = new URL(url, "http://x").searchParams.get("text"); if (t) clips.push(t); return new Response("{}"); });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const load = async (): Promise<Speech> => import("../src/lib/speech.ts");

describe("a lone kana", () => {
  it("is sent as katakana, every one of them; nothing longer is touched", async () => {
    const { spokenText } = await load();
    expect(["は", "へ", "を", "きゃ", " は "].map(spokenText)).toEqual(["ハ", "ヘ", "ヲ", "キャ", "ハ"]);
    for (const k of KANA) expect(spokenText(k.kana)).not.toMatch(/[ぁ-ゖ]/);
    for (const t of ["はは", "へや", "これは", "わたしは がくせいです。", "は？", "やゆ", "", "ー", "歯"]) expect(spokenText(t)).toBe(t);
  });

  it("whichever voice speaks", async () => {
    const s = await load();
    s.setVoicePrefs({ source: "system" });
    s.speak("は"); s.speak("わたしは");
    expect(said).toEqual(["ハ", "わたしは"]);
    s.setVoicePrefs({ source: "voicevox", speaker: 11, speakerName: "x" });
    clips = [];
    s.speak("へ"); s.speak("こうえんへ"); await s.voicevoxClipBytes("は");
    expect(clips).toEqual(["ヘ", "こうえんへ", "ハ"]);
    vi.stubEnv("VITE_TARGET", "mobile");
    const phone: string[] = [];
    s.setNativeSpeech({ hasJapaneseVoice: () => true, ready: async () => true, speak: (t) => { phone.push(t); } });
    s.speak("は"); s.speak("はい");
    expect(phone).toEqual(["ハ", "はい"]);
  });

  it("gets a clip of its own, not the wrong one saved before", () => {
    expect(clipName("ハ", 11, "1.00")).not.toBe(clipName("は", 11, "1.00"));
  });

  it("is still wa and e when it is the particle's own entry", async () => {
    const { saidAs, spokenText } = await load();
    expect([saidAs("は", ["prt"]), saidAs("へ", ["prt"]), saidAs("は", ["n"]), saidAs("が", ["prt"]), saidAs("は")]).toEqual(["わ", "え", "は", "が", "は"]);
    expect([spokenText(saidAs("は", ["prt"])), spokenText(saidAs("は", ["n"]))]).toEqual(["ワ", "ハ"]);
  });
});
