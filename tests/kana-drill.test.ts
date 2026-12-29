// Choosing what the kana speed drill asks (rows, single kana, look-alike sets), keeping it in the
// link, and dealing rounds that work with two kana as well as seventy.
import { describe, expect, it } from "vitest";
import {
  GROUPS, LOOKALIKES, ROWS, describePicked, drillDeck, drillPool, drillQuery, kanaOf, lookalikeSets, lookalikesOf, parseDrill, readPicked, scriptOf, togglePicked, type DrillSetup,
} from "../src/components/kana/logic.ts";
import { KANA, kanaInfo } from "../shared/kana.ts";
import { fixtureDb } from "./fixture.ts";
import { api } from "../server/api.ts";

const parse = (q: string) => parseDrill(new URLSearchParams(q));
const base: DrillSetup = { script: "hiragana", groups: ["basic"], picked: [], count: 20, ordered: false };
function seeded(seed: number) { let s = seed; return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31); }

describe("speed drill links", () => {
  it("open old saved drills and links on the same kana as before", () => {
    // What the drill did with rows= before single kana could be picked.
    const before = (script: "hiragana" | "katakana", groups: string[], rows: string[]) => KANA.filter((k) => k.script === script && groups.includes(k.group) && k.kana !== "ー" && rows.includes(k.row)).map((k) => k.kana);
    for (const [script, groups, rows] of [
      ["hiragana", ["basic"], ["k", "s", "n"]], ["hiragana", ["basic", "voiced"], ["a", "n'", "g"]], ["katakana", ["combo"], ["ky", "j"]],
      ["katakana", ["basic", "extended"], ["t"]], ["katakana", ["extended"], [kanaInfo("ティ")!.row]],
    ] as const) {
      const s = parse(`script=${script}&groups=${groups.join(",")}&rows=${encodeURIComponent(rows.join(","))}&n=50&go=1`);
      expect(drillPool(s), `${script} ${rows}`).toEqual(before(script, [...groups], [...rows]));
      expect(drillPool(parse(drillQuery(s))), `${script} ${rows} saved again`).toEqual(drillPool(s));
      expect(s.count).toBe(50);
    }
    expect(drillPool(parse("script=katakana&groups=voiced"))).toEqual(kanaOf("katakana", ["voiced"]).map((k) => k.kana));
    expect(parse("")).toEqual(base);
    expect(parse("groups=nonsense&n=7&rows=zz&kana=xyz漢")).toEqual(base);
  });

  it("keep any choice, and stay short", () => {
    const rng = seeded(3);
    for (const script of ["hiragana", "katakana"] as const) for (let i = 0; i < 60; i++) {
      const groups = GROUPS.filter((g) => (script === "katakana" || g !== "extended") && rng() < 0.6);
      if (!groups.length) continue;
      const some = rng(), picked = kanaOf(script, groups).map((k) => k.kana).filter(() => rng() < some);
      const s: DrillSetup = { script, groups, picked, count: 10, ordered: i % 2 === 0 };
      expect(parse(drillQuery(s))).toEqual(s);
      expect(`/kana/drill?${drillQuery(s)}`.length).toBeLessThan(2000);
    }
    const one = parse(`kana=${encodeURIComponent("ツシンソ")}&script=katakana`);
    expect(one.picked).toEqual(["シ", "ソ", "ツ", "ン"]); // chart order
    expect(drillPool(parse(drillQuery(one)))).toEqual(["シ", "ソ", "ツ", "ン"]);
    expect(new URLSearchParams(drillQuery({ ...base, picked: kanaOf("hiragana", ["basic"], ["k"]).map((k) => k.kana).concat("め") })).toString()).toContain(`rows=k&kana=${encodeURIComponent("め")}`);
    expect(parse(`kana=${encodeURIComponent("きゃき")}`)).toMatchObject({ groups: ["basic", "combo"], picked: ["き", "きゃ"] });
    expect(readPicked(new URLSearchParams({ kana: "シしー" }), "katakana")).toEqual(["シ"]); // other script and ー ignored
  });

  it("can be saved, however long", async () => {
    const picked = kanaOf("katakana", GROUPS).map((k) => k.kana).filter((_, i) => i % 2);
    const path = `/kana/drill?${drillQuery({ ...base, script: "katakana", groups: GROUPS, picked })}`;
    const app = api(fixtureDb());
    const r = await app.request("/drills", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Mine", path }) });
    expect(r.status).toBe(200);
    expect(((await r.json()) as { path: string }).path).toBe(path);
  });
});

describe("picking kana", () => {
  it("has look-alike sets for each script, made of real basic kana", () => {
    expect(lookalikeSets("katakana").length + lookalikeSets("hiragana").length).toBe(LOOKALIKES.length);
    expect(lookalikeSets("katakana")).toContainEqual(["シ", "ツ", "ソ", "ン"]);
    expect(lookalikeSets("hiragana")).toContainEqual(["ぬ", "め", "ね"]);
    for (const s of ["hiragana", "katakana"] as const) for (const k of lookalikeSets(s).flat()) expect(kanaInfo(k), k).toMatchObject({ script: s, group: "basic" });
    expect(lookalikesOf("ね").sort()).toEqual([..."ぬめねわれ"].sort());
    expect(lookalikesOf("ね")[0]).toBe("ね");
    expect(lookalikesOf("よ")).toEqual([]);
    expect([scriptOf("ヴ"), scriptOf("ん")]).toEqual(["katakana", "hiragana"]);
  });

  it("adds a row or set, takes it out again, and keeps what another set needs", () => {
    const sets = lookalikeSets("hiragana"), nu = [..."ぬめね"], wa = [..."われね"];
    let p = togglePicked([], nu, sets);
    p = togglePicked(p, wa, sets);
    expect([...p].sort()).toEqual([..."ぬめねわれ"].sort());
    expect(togglePicked(p, wa, sets).sort()).toEqual([...nu].sort());
    expect(togglePicked(p, ["ね"])).not.toContain("ね"); // a single tap always counts
    const ka = kanaOf("hiragana", ["basic"], ["k"]).map((k) => k.kana);
    expect(togglePicked(["か", "め"], ka)).toHaveLength(6); // partly picked: fills the row
    expect(togglePicked([...ka, "め"], ka)).toEqual(["め"]);
    // Every set can be taken out on its own when all of them are in.
    for (const s of ["hiragana", "katakana"] as const) {
      const all = [...new Set(lookalikeSets(s).flat())];
      for (const set of lookalikeSets(s).filter((x) => x.join("") !== "しつ")) expect(togglePicked(all, set, lookalikeSets(s)).length, set.join("")).toBeLessThan(all.length);
    }
  });

  it("is named by what was picked", () => {
    const row = (r: string) => kanaOf("hiragana", ["basic"], [r]).map((k) => k.kana);
    expect(describePicked("hiragana", [...row("k"), ...row("n'")])).toBe("rows k n");
    expect(describePicked("katakana", [..."ンシソツ"])).toBe("シソツン");
    expect(describePicked("hiragana", ROWS.basic.flatMap(row).slice(1))).toBe("45 kana");
  });
});

describe("a round", () => {
  const count = (d: string[]) => Object.values(d.reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {}));

  it("never repeats a kana straight away with three or more, and shares the turns out", () => {
    for (const pool of [[..."るろを"], [..."シツソン"], [..."ぬめねわれ"], kanaOf("hiragana", ["basic"]).map((k) => k.kana)]) for (let seed = 1; seed <= 40; seed++) for (const n of [10, 20, 50]) {
      const d = drillDeck(pool, n, false, seeded(seed));
      expect(d).toHaveLength(n);
      expect(d.some((k, i) => k === d[i - 1])).toBe(false);
      if (n >= pool.length * 2) { const c = count(d); expect(c).toHaveLength(pool.length); expect(Math.max(...c) - Math.min(...c)).toBeLessThanOrEqual(2); }
    }
  });

  it("shows a bigger choice once through before anything comes back", () => {
    const pool = kanaOf("katakana", ["basic"]).map((k) => k.kana);
    expect(new Set(drillDeck(pool, pool.length, false, seeded(9))).size).toBe(pool.length);
  });

  it("can't be answered without looking when there are only two or three", () => {
    let doubles = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const d = drillDeck([..."るろ"], 20, false, seeded(seed));
      doubles += d.filter((k, i) => k === d[i - 1]).length;
      expect(d.some((k, i) => k === d[i - 1] && k === d[i - 2])).toBe(false); // never three
      expect(Math.min(...count(d))).toBeGreaterThanOrEqual(6);
    }
    expect(doubles / 40).toBeGreaterThan(2);
    const thirds = Array.from({ length: 60 }, (_, s) => drillDeck([..."abc"], 3, false, seeded(s + 1)).join(""));
    expect(thirds.some((t) => t[2] === t[0]) && thirds.some((t) => t[2] !== t[0])).toBe(true);
  });

  it("follows the chart in order, and copes with one kana or none", () => {
    expect(drillDeck([..."かきく"], 5, true)).toEqual([..."かきくかき"]);
    expect(drillDeck(["し"], 3)).toEqual(["し", "し", "し"]);
    expect(drillDeck([], 10)).toEqual([]);
  });
});
