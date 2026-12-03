// Meaning parts of sound + meaning kanji (清 = 氵 water + 青 sound).
import { describe, it, expect } from "vitest";
import { meaningPart, radicalName } from "../server/kanjiMeaning.ts";

describe("meaning part", () => {
  it("finds the radical in its written form among the parts", () => {
    expect(meaningPart("水", ["⺡", "青"], ["青"])).toBe("⺡");
    expect(meaningPart("人", ["⺅", "士"], ["士"])).toBe("⺅");
    expect(meaningPart("言", ["言", "吾"], ["吾"])).toBe("言");
    expect(meaningPart("肉", ["干", "月"], ["干"])).toBe("月");
  });
  it("claims nothing when unsure", () => {
    expect(meaningPart("亠", ["亠", "丁"], ["丁"])).toBeNull();   // shape-only radical
    expect(meaningPart("木", ["日", "生"], ["生"])).toBeNull();   // radical not among the parts
    expect(meaningPart("青", ["青", "争"], ["青"])).toBeNull();   // the radical is the sound part
    expect(meaningPart(null, ["⺡"], [])).toBeNull();
  });
  it("names radicals: a meaning where the Unicode name is only a shape, else the Unicode name", () => {
    expect(radicalName("頁")).toBe("head");
    expect(radicalName("木")).toBe("tree");
    expect(radicalName("𠆢")).toBeNull();
  });
});
