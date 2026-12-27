// Common words that are on no JLPT list (父, りんご, スーパー, 週末…): the published lists simply miss
// them. content/path/common-words.json places each on the word path with a level whose words are about
// as common, read one by one by hand. The level only says where the word comes on the path: dict_entries.jlpt
// stays NULL, so these are never called JLPT words and coverage, readiness and mock exams don't count them.
// A list by JMdict id in the app, not a column in the reference data: no new data to download, and to
// sync or an older version a card for one of them is a card for any dictionary word.
import words from "../content/path/common-words.json" with { type: "json" };

export interface CommonWord { id: number; word: string; reading: string; level: number; rank: number | null }
export const COMMON_WORDS = words as CommonWord[];
/** What to call them wherever a word's level is shown. */
export const ON_NO_LIST = "common, on no list";

const byId = new Map(COMMON_WORDS.map((w) => [w.id, w]));
export const commonWord = (id: number) => byId.get(id) ?? null;
/** Where a word comes on the path: its JLPT-list level, or the level a common unlisted word goes with. */
export const pathLevel = (id: number, jlpt: number | null) => jlpt ?? byId.get(id)?.level ?? null;

const ids = (test: (level: number) => boolean) => COMMON_WORDS.filter((w) => test(w.level)).map((w) => w.id).join(",") || "NULL";
const AT = new Map([1, 2, 3, 4, 5].map((l) => [l, ids((x) => x === l)]));
const FROM = new Map([1, 2, 3, 4, 5].map((l) => [l, ids((x) => x >= l)]));
/** SQL: dict_entries `e` is on the path at this level / at this level or an easier one. */
export const atLevel = (level: number, e = "e") => `(${e}.jlpt = ${Number(level)} OR (${e}.jlpt IS NULL AND ${e}.id IN (${AT.get(level)})))`;
export const fromLevel = (level: number, e = "e") => `(${e}.jlpt >= ${Number(level)} OR (${e}.jlpt IS NULL AND ${e}.id IN (${FROM.get(level)})))`;
/** SQL: that level as a value (NULL for words that aren't on the path), for sorting. */
export const levelSql = (e = "e") => `coalesce(${e}.jlpt, CASE ${[5, 4, 3, 2, 1].filter((l) => AT.get(l) !== "NULL").map((l) => `WHEN ${e}.id IN (${AT.get(l)}) THEN ${l}`).join(" ")} END)`;
