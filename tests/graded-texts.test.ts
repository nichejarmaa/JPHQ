// The built-in graded texts (content/reading, server/graded.ts): complete, with a reading for every
// kanji; the written readings are what the Reader shows; and only "read" is stored and synced.
// Word levels need the dictionary, so scripts/check-reading-texts.ts measures those.
import { describe, it, expect } from "vitest";
import { GRADED, GRADED_LEVELS, gradedText, listGraded, setRead } from "../server/graded.ts";
import { addText, listTexts, tokenize } from "../server/reader.ts";
import { parseMarked } from "../shared/markedText.ts";
import { api } from "../server/api.ts";
import { fixtureDb } from "./fixture.ts";

const LENGTH: Record<number, [number, number]> = { 5: [70, 260], 4: [180, 470], 3: [380, 730], 2: [570, 1050] };
const size = (marked: string) => [...parseMarked(marked).text.replace(/\s/g, "")].length;

describe("texts with readings written in", () => {
  it("splits them into plain text and readings", () => {
    expect(parseMarked("昨日[きのう]買[か]った食[た]べ物[もの]。")).toEqual({
      text: "昨日買った食べ物。", missing: [],
      runs: [{ start: 0, end: 2, rt: "きのう" }, { start: 2, end: 3, rt: "か" }, { start: 5, end: 6, rt: "た" }, { start: 7, end: 8, rt: "もの" }],
    });
    expect(parseMarked("水と火[ひ]").missing).toEqual([{ at: 0, kanji: "水" }]);
  });

  it("shows them instead of the tokenizer's guess, and keeps a word whole", async () => {
    const m = parseMarked("二人[ふたり]で市場[いちば]へ行[い]った。\n何時[なんじ]に開[あ]いた？ 食[た]べ物[もの]");
    const s = await tokenize(fixtureDb(), m.text, m.runs);
    const all = s.flatMap((x) => x.tokens);
    expect(s.map((x) => x.tokens.map((t) => t.surface).join("")).join("")).toBe(m.text.replace("\n", ""));
    expect(all.find((t) => t.surface === "二人")).toMatchObject({ reading: "ふたり", ruby: [["二人", "ふたり"]] });
    expect(all.find((t) => t.surface === "市場")).toMatchObject({ reading: "いちば" });
    expect(all.find((t) => t.surface === "何時")).toMatchObject({ reading: "なんじ" });
    expect(all.find((t) => t.surface.startsWith("開"))!.reading).toMatch(/^あい/);
    expect(all.find((t) => t.surface === "食べ物")!.ruby).toEqual([["食", "た"], ["べ", null], ["物", "もの"]]);
  });
});

describe("the library", () => {
  it("has English for every paragraph of the N5 and N4 texts, matching the paragraphs on screen", async () => {
    const db = fixtureDb();
    for (const l of [5, 4]) for (const t of GRADED[l]) {
      const shown = await gradedText(db, t.id);
      expect(t.tr, t.id).toHaveLength(t.body.split("\n").length);
      for (const e of t.tr!) { expect(e.trim(), t.id).toBeTruthy(); expect(e, t.id).not.toMatch(/[\u3041-\u30f6\u4e00-\u9fff]/); }
      expect(shown.tr, t.id).toEqual(t.tr);
      // LookupText starts a new paragraph after each sentence that has line breaks behind it.
      expect(shown.sentences.filter((s, i, all) => s.breaks || i === all.length - 1).length, t.id).toBe(t.tr!.length);
    }
    for (const l of [3, 2]) for (const t of GRADED[l]) expect((await gradedText(db, t.id)).tr, t.id).toBeNull();
  });

  it("has the planned number of complete texts per level, each kanji with a reading", () => {
    expect(GRADED_LEVELS.map((l) => GRADED[l].length)).toEqual([30, 30, 20, 15]);
    const all = GRADED_LEVELS.flatMap((l) => GRADED[l].map((t) => ({ l, t })));
    expect(new Set(all.map(({ t }) => t.id)).size).toBe(all.length);
    expect(new Set(all.map(({ t }) => t.title)).size).toBe(all.length);
    for (const { l, t } of all) {
      expect(t.id).toMatch(new RegExp(`^n${l}-[a-z0-9-]+$`));
      for (const k of ["title", "en", "about", "kind", "topic", "body"] as const) expect(t[k].trim(), `${t.id} ${k}`).toBeTruthy();
      for (const m of [parseMarked(t.title), parseMarked(t.body)]) {
        expect(m.missing, t.id).toEqual([]);
        expect(m.text, t.id).not.toMatch(/[[\]]/);
        for (const r of m.runs) expect(r.rt, `${t.id}: ${m.text.slice(r.start, r.end)}`).toMatch(/^[ぁ-ゖー]+$/);
      }
      expect(size(t.body), t.id).toBeGreaterThanOrEqual(LENGTH[l][0]);
      expect(size(t.body), t.id).toBeLessThanOrEqual(LENGTH[l][1]);
    }
  });

  it("gets longer by level, and shows every written reading in the Reader", async () => {
    const mean = GRADED_LEVELS.map((l) => GRADED[l].reduce((n, t) => n + size(t.body), 0) / GRADED[l].length);
    expect([...mean].sort((a, b) => a - b)).toEqual(mean);
    const db = fixtureDb();
    for (const l of GRADED_LEVELS) for (const t of GRADED[l]) {
      const g = await gradedText(db, t.id);
      const shown = g.sentences.flatMap((s) => s.tokens.flatMap((k) => (k.ruby ?? []).filter(([, rt]) => rt)));
      expect(shown, t.id).toEqual(parseMarked(t.body).runs.map((r) => [g.body.slice(r.start, r.end), r.rt]));
    }
  }, 30_000);

  it("stores only that a text was read, apart from your own texts", async () => {
    const db = fixtureDb();
    addText(db, { title: "mine", body: "水" });
    const [first, second] = GRADED[5];
    db.prepare(`UPDATE sync_control SET enabled = 1`).run();
    setRead(db, first.id, true, 1000);
    expect(listGraded(db, 5)).toMatchObject({ level: 5, levels: [{ level: 5, total: 30, read: 1 }, { read: 0 }, { read: 0 }, { read: 0 }] });
    expect((await gradedText(db, first.id)).readAt).toBe(1000);
    expect((await gradedText(db, first.id)).next?.id).toBe(second.id);
    // One settings row, sent with an operation type every version already knows.
    expect((db.prepare(`SELECT type, data FROM sync_outbox`).all() as { type: string; data: string }[]).map((r) => [r.type, r.data.length < 200])).toEqual([["setting", true]]);
    expect(listTexts(db).map((t) => t.title)).toEqual(["mine"]);
    setRead(db, first.id, false);
    expect(listGraded(db, 5).levels[0].read).toBe(0);
  });

  it("is served under the Reader, and refuses what isn't there", async () => {
    const app = api(fixtureDb());
    expect((await app.request("/reader/graded?level=2")).status).toBe(200);
    expect((await app.request("/reader/graded?level=1")).status).toBe(404);
    expect((await app.request("/reader/graded/nope")).status).toBe(404);
    const r = await app.request(`/reader/graded/${GRADED[4][0].id}/read`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ read: true }) });
    expect((await r.json() as { readAt: number }).readAt).toBeGreaterThan(0);
  });
});
