// Plain labels for JMdict tags and the word-page verb/adjective facts (src/lib/wordType.ts).
import { describe, it, expect } from "vitest";
import { tagLabel, wordType } from "../src/lib/wordType.ts";

describe("tag labels", () => {
  it("names verb groups from the conjugator", () => {
    expect(tagLabel("v1")).toBe("Ichidan verb (る-verb)");
    expect(tagLabel("v5r")).toBe("Godan verb (う-verb), ending る");
    expect(tagLabel("v5m")).toBe("Godan verb (う-verb), ending む");
    expect(tagLabel("vs")).toBe("する verb");
    expect(tagLabel("vk")).toBe("Irregular verb (来る)");
  });
  it("names other tags, falling back to JMdict's name", () => {
    expect(["vi", "vt", "adj-i", "adj-na", "n", "uk"].map(tagLabel)).toEqual(["intransitive", "transitive", "い-adjective", "な-adjective", "noun", "usually written in kana"]);
    expect(tagLabel("v2a-s")).toMatch(/Nidan/);
    expect(tagLabel("zzz")).toBe("zzz");
  });
});

describe("word type", () => {
  it("warns about godan verbs that look ichidan", () => {
    for (const [w, k, nai, te] of [["帰る", "かえる", "帰らない", "帰って"], ["入る", "はいる", "入らない", "入って"], ["知る", "しる", "知らない", "知って"], ["喋る", "しゃべる", "喋らない", "喋って"]]) {
      expect(wordType(w, k, ["v5r", "vi"])!.lookalike).toEqual({ nai, te });
    }
    expect(wordType("食べる", "たべる", ["v1", "vt"])!.lookalike).toBeNull();
    expect(wordType("作る", "つくる", ["v5r", "vt"])!.lookalike).toBeNull();
  });
  it("gives the main forms with readings", () => {
    const f = (t: ReturnType<typeof wordType>) => Object.fromEntries(t!.forms.map((x) => [x.form, [x.text, x.reading]]));
    expect(f(wordType("来る", "くる", ["vk", "vi"]))).toMatchObject({ nai: ["来ない", "こない"], potential: ["来られる", "こられる"] });
    expect(f(wordType("食べる", "たべる", ["v1"]))).toMatchObject({ te: ["食べて", "たべて"], volitional: ["食べよう", "たべよう"] });
    expect(f(wordType("高い", "たかい", ["adj-i"]))).toMatchObject({ nai: ["高くない", "たかくない"], nakatta: ["高くなかった", "たかくなかった"] });
    expect(wordType("静か", "しずか", ["adj-na"])!.forms.map((x) => x.text)).toContain("静かじゃない");
    expect(wordType("勉強", "べんきょう", ["n", "vs", "vt"])!.forms[0].text).toBe("勉強する");
    expect(wordType("山", "やま", ["n"])).toBeNull();
  });
});
