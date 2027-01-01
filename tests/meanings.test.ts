// Typing the English on meaning cards: what counts as a listed meaning, and what the keys do.
import { describe, expect, it } from "vitest";
import { matchMeaning, oneEdit } from "../shared/meanings.ts";
import { cardKey, cardMeanings, keysAreText, suggested } from "../src/lib/cardKeys.ts";
import { getSettings, updateSettings } from "../server/settings.ts";
import type { ReviewCard } from "../src/lib/types.ts";
import { fixtureDb } from "./fixture.ts";

describe("typed meanings", () => {
  const year = ["year", "counter for years"];
  it("accepts any listed meaning, and says which", () => {
    expect(matchMeaning("year", year)).toBe("year");
    expect(matchMeaning("counter for years", year)).toBe("counter for years");
    expect(matchMeaning("month", year)).toBeNull();
    expect(matchMeaning("counter", year)).toBeNull();
  });
  it("ignores case, punctuation, accents, spaces and full-width letters", () => {
    for (const t of ["Year!", " YEAR ", "year.", "ｙｅａｒ"]) expect(matchMeaning(t, year), t).toBe("year");
    expect(matchMeaning("cafe", ["café"])).toBe("café");
    for (const t of ["ice cream", "icecream", "ice-cream"]) expect(matchMeaning(t, ["ice cream"]), t).toBe("ice cream");
  });
  it("ignores a leading to, a, an or the, on either side", () => {
    expect(matchMeaning("eat", ["to eat"])).toBe("to eat");
    expect(matchMeaning("to eat", ["eat"])).toBe("eat");
    expect(matchMeaning("apple", ["an apple"])).toBe("an apple");
    expect(matchMeaning("the apple", ["apple"])).toBe("apple");
    expect(matchMeaning("to", ["to"])).toBe("to"); // a meaning of its own
  });
  it("lets notes in brackets be typed or left out", () => {
    for (const t of ["brake", "brake of a car", "brake (of a car)"]) expect(matchMeaning(t, ["brake (of a car)"]), t).toBe("brake (of a car)");
    expect(matchMeaning("to put on", ["to put on (shoes (or socks))"])).not.toBeNull();
    expect(matchMeaning("of a car", ["brake (of a car)"])).toBeNull();
  });
  it("forgives one typo in a longer word", () => {
    for (const [t, m] of [["hosue", "house"], ["recieve", "to receive"], ["restarant", "restaurant"], ["nigth", "night"], ["take a photograhp", "to take a photograph"], ["icecrem", "ice cream"]])
      expect(matchMeaning(t, [m]), t).toBe(m);
    expect(matchMeaning("hsoeu", ["house"])).toBeNull();
  });
  it("never takes another real word for a typo", () => {
    for (const [t, m] of [["horse", "house"], ["mouse", "house"], ["light", "night"], ["right", "night"], ["angel", "angle"], ["quite", "quiet"], ["desert", "dessert"],
      ["advise", "advice"], ["unable", "able"], ["trail", "trial"], ["united", "untied"], ["make a photo", "to take a photo"]])
      expect(matchMeaning(t, [m]), `${t} for ${m}`).toBeNull();
  });
  it("forgives nothing in a short word", () => {
    for (const [t, m] of [["bear", "beer"], ["sea", "see"], ["yaer", "year"], ["plant", "plan"], ["go up", "to go on"]]) expect(matchMeaning(t, [m]), `${t} for ${m}`).toBeNull();
  });
  it("takes British and American spellings", () => {
    for (const [a, b] of [["colour", "color"], ["favourite", "favorite"], ["centre", "center"], ["grey", "gray"], ["realise", "to realize"], ["neighbourhood", "neighborhood"], ["travelling", "traveling"]]) {
      expect(matchMeaning(a, [b]), a).toBe(b);
      expect(matchMeaning(b, [a]), b).toBe(a);
    }
  });
  it("takes several meanings at once only if all are listed", () => {
    expect(matchMeaning("day, sun", ["day", "sun"])).toBe("day, sun");
    expect(matchMeaning("day, moon", ["day", "sun"])).toBeNull();
    expect(matchMeaning("thanks, but no", ["thanks, but no"])).toBe("thanks, but no");
  });
  it("matches nothing without an English answer", () => {
    for (const t of ["", " ", "?", "とし"]) expect(matchMeaning(t, year)).toBeNull();
    expect(matchMeaning("year", ["(kokuji)"])).toBeNull();
  });
  it("knows one edit", () => {
    for (const [a, b] of [["cat", "cart"], ["cart", "cat"], ["cat", "cut"], ["form", "from"], ["ab", "abc"]]) expect(oneEdit(a, b), `${a} ${b}`).toBe(true);
    for (const [a, b] of [["cat", "cat"], ["cat", "dog"], ["cat", "carts"], ["abcd", "badc"]]) expect(oneEdit(a, b), `${a} ${b}`).toBe(false);
  });
});

describe("keys on a meaning card", () => {
  const key = (k: string, typed: string, listed: string[] | null = null) => {
    const verdict = listed && matchMeaning(typed, listed) !== null;
    return cardKey(k, { revealed: !!listed, text: !listed && keysAreText({ meaning: true, value: typed }), meaning: true, verdict: typed.trim() ? verdict : null });
  };
  it("flips on Enter or Space while the box is empty", () => {
    for (const k of ["Enter", " "]) for (const empty of ["", " "]) expect(key(k, empty)).toBe("reveal");
  });
  it("flips on Enter but not Space once something is typed", () => {
    expect(key("Enter", "ice")).toBe("reveal");
    expect(key(" ", "ice")).toBeNull();
    expect(key("1", "")).toBeNull(); // digits are text until the answer shows
  });
  it("suggests Good after a match or an empty box", () => {
    for (const k of ["Enter", " "]) { expect(key(k, "year", ["year"])).toBe(3); expect(key(k, "", ["year"])).toBe(3); }
  });
  it("suggests nothing after an unlisted meaning, and waits for a grade", () => {
    for (const k of ["Enter", " "]) expect(key(k, "annual", ["year"])).toBeNull();
    for (const k of ["1", "2", "3", "4"]) expect(key(k, "annual", ["year"])).toBe(Number(k));
    expect(suggested({ meaning: true, verdict: false })).toBeNull();
  });
});

describe("keys on other cards are unchanged", () => {
  const reading = { meaning: false };
  it("keeps Space as text in a reading box, empty or not", () => {
    for (const value of ["", "toshi"]) {
      const text = keysAreText({ meaning: false, value });
      expect(cardKey(" ", { revealed: false, text, verdict: null, ...reading })).toBeNull();
      expect(cardKey("Enter", { revealed: false, text, verdict: null, ...reading })).toBe("reveal");
    }
  });
  it("gives Again after a wrong reading, Good otherwise", () => {
    for (const k of ["Enter", " "]) {
      expect(cardKey(k, { revealed: true, text: false, verdict: false, ...reading })).toBe(1);
      expect(cardKey(k, { revealed: true, text: false, verdict: true, ...reading })).toBe(3);
      expect(cardKey(k, { revealed: true, text: false, verdict: null, ...reading })).toBe(3);
    }
  });
  it("flips cards without a box on Space", () => {
    expect(keysAreText(null)).toBe(false);
    expect(cardKey(" ", { revealed: false, text: false, verdict: null, ...reading })).toBe("reveal");
    expect(cardKey("x", { revealed: false, text: false, verdict: null, ...reading })).toBeNull();
  });
});

describe("which cards have the box", () => {
  const kanji = { meanings: ["year", "counter for years"] } as ReviewCard["kanji"];
  const word = { word: { sense: [{ gloss: [{ text: "to eat" }] }, { gloss: [{ text: "to live on" }, { text: "to live off" }] }] } } as unknown as ReviewCard["word"];
  it("gives kanji and word meaning cards all their meanings, other cards none", () => {
    expect(cardMeanings({ dimension: "kanji_meaning", kanji })).toEqual(["year", "counter for years"]);
    expect(cardMeanings({ dimension: "vocab_meaning", word })).toEqual(["to eat", "to live on", "to live off"]);
    for (const dimension of ["kanji_onyomi", "kanji_writing", "vocab_reading", "vocab_recall", "vocab_listening", "vocab_context", "radical_meaning", "grammar_meaning"] as const)
      expect(cardMeanings({ dimension, kanji, word }), dimension).toBeNull();
  });
  it("is on by default and can be turned off", () => {
    const db = fixtureDb();
    expect(getSettings(db).typeMeanings).toBe(true);
    expect(updateSettings(db, { typeMeanings: false }).typeMeanings).toBe(false);
  });
});
