// Furigana for example sentences (Tatoeba): the tokenizer's reading, corrected by the checked N5
// list (server/grammarReadings.ts), and left out where a word really can be read two ways and the
// words around it don't settle it. No reading is better than a wrong one. Automatic, so not checked
// sentence by sentence; tests/example-furigana.test.ts holds the cases that used to go wrong.
import type { DB } from "./core/db.ts";
import { KNOWN, tokenize, type Token } from "./reader.ts";
import { N5_ALL } from "./grammarReadings.ts";
import { align, furigana, KANJI, type Readings } from "../shared/furigana.ts";

export interface RubyPiece { text: string; rt?: string; known?: boolean }

// From the N5 list, the whole words that mean the same thing in any sentence (日本 にほん, 一人 ひとり,
// 七時 しちじ). Its verb stems and context entries were checked for the lessons only.
const LISTED: Readings = Object.fromEntries(Object.entries(N5_ALL).filter(([w]) =>
  /^[ご昼お]?[㐀-鿿]{2,}$|^食べ物$|^買い物$|^お手洗い$|^昼ご飯$|^何でも$/.test(w) && w !== "一日"));
LISTED["雪道"] = { r: "ゆきみち" };

// Two everyday readings with different meanings: left bare.
const AMBIGUOUS = new Set(["何時", "一日", "辛い", "止める", "空く", "空ける", "被る", "市場", "一時", "生", "金", "角", "表", "十分", "米", "種", "主", "面", "分", "大分", "生物", "寒気", "仮名", "色紙", "一行", "人事",
  "二十歳", "堪える", "汚す", "避ける", "後", "描く", "抱く", "埋める", "潜る", "摘む", "塗れる", "弾む", "臭い", "逃れる", "他人事", "身体", "一寸", "一昨日", "明後日"]);
// After a number in digits, the counters that never change their sound.
const STEADY: Record<string, string> = { 回: "かい", 歳: "さい", 才: "さい", 年: "ねん", 時: "じ", 時間: "じかん", 円: "えん", 枚: "まい", 台: "だい", 度: "ど", 番: "ばん", 冊: "さつ", 月: "がつ", 週間: "しゅうかん", 年間: "ねんかん", 番目: "ばんめ", 度目: "どめ", 回目: "かいめ" };
const NUMERAL = /^[一二三四五六七八九十百千万億〇数]+$/, DIGIT = /[0-9０-９]/;

/** The reading to show for one token, or null to leave it bare. `at` is where it starts in the text. */
function decide(t: Token, i: number, tokens: Token[], at: number, text: string): string | null {
  const before = text.slice(0, at), after = text.slice(at + t.surface.length);
  const prev = tokens[i - 1], next = tokens[i + 1];
  if (!t.reading) return null;
  // Numbers in kanji and their counters change sound (三百, 六本, 八分): only listed ones are shown.
  if (NUMERAL.test(t.surface) && ((next && KANJI.test(next.surface[0])) || (prev && NUMERAL.test(prev.surface)))) return null;
  if (prev && NUMERAL.test(prev.surface) && KANJI.test(t.surface[0])) return null;
  if (DIGIT.test(before.at(-1) ?? "")) {
    if (t.surface === "人") return /(^|[^0-9０-９])[12１２]$/.test(before) ? null : "にん";
    return STEADY[t.surface] ?? null;
  }
  if (prev?.surface === "何" && t.pos === "名詞" && KANJI.test(t.surface[0])) return null; // 何杯, 何分
  if (t.surface === "何") {
    if (next?.pos === "動詞") return "なに";
    if (/^(です|でし|だ|の|という|て)/.test(after)) return "なん";
    return /^(を|が|も|か|に|より|から)/.test(after) ? "なに" : null;
  }
  // 行って is いって or, with an object, おこなって. 開いた is あいた or ひらいた.
  if (/^行っ$/.test(t.surface)) {
    if (/を$/.test(before)) return "おこなっ";
    if (/(に|へ|まで|と|で|て)$/.test(before) || !before.includes("を")) return /^た[㐀-鿿]/.test(after) && !/(に|へ|まで)$/.test(before) ? null : "いっ";
    return null;
  }
  if (t.base === "開く") return /が$/.test(before) && !/^(か|き|く|こ)/.test(t.surface.slice(1)) ? align("開い", "あい") && t.surface === "開い" ? "あい" : null : /を$/.test(before) ? "ひら" + t.surface.slice(1) : null;
  if (t.surface === "方") {
    if (/(この|その|あの|どの)$/.test(before)) return null;
    if (/^が/.test(after) && /(た|い|の|る)$/.test(before)) return "ほう";
    return t.reading === "かた" && prev?.pos === "動詞" ? "かた" : null;
  }
  // The tokenizer reads both as われる: コップを割る わる, 服が破れる やぶれる.
  if (t.base === "割る") return "わ" + t.surface.slice(1);
  if (t.base === "破れる") return "やぶ" + t.surface.slice(1);
  if (t.surface === "中") return /(の|^|[、。「])$/.test(before) ? "なか" : null;
  if (t.surface === "間") return /(の|る|た|い)$/.test(before) ? "あいだ" : null;
  if (t.surface.startsWith("入") && t.base === "入る" && /気に$/.test(before)) return "い" + t.surface.slice(1);
  if (t.surface === "通り" && /[㐀-鿿]$/.test(before)) return null;
  if (t.surface === "日本") return "にほん";
  // One-kanji words the tokenizer reads as if they were the end of a compound.
  if (t.surface === "日" && !KANJI.test(before.at(-1) ?? "")) return "ひ";
  const time = /[日中晩朝夜頃]$/.test(before), alone = !prev || prev.pos !== "名詞" || time;
  if (time && t.surface.length === 1) return N5_ALL[t.surface]?.r ?? null; // 一日中雨, 今日車で
  if (t.surface === "家" && t.reading === "か" && alone) return "いえ";
  if (t.surface === "車" && t.reading === "しゃ" && alone) return "くるま";
  if (t.surface === "今" && !KANJI.test(after[0] ?? "")) return "いま";
  if (t.surface === "他" && /^[にのはがもをで]/.test(after)) return "ほか";
  if (t.surface === "畑" && KANJI.test(before.at(-1) ?? "")) return "ばたけ";
  if (t.surface === "大" && next && KANJI.test(next.surface[0])) return null; // 大雨 おおあめ, 大都市 だいとし
  if (t.surface === "後" && (/^で/.test(after) || /(た|の)$/.test(before))) return "あと";
  if (AMBIGUOUS.has(t.base) || AMBIGUOUS.has(t.surface)) return null;
  return t.reading;
}

export async function exampleFurigana(db: DB, text: string): Promise<RubyPiece[]> {
  // Listed words first, but not where a digit runs into them (3時間前).
  const fixed: { start: number; end: number; pieces: RubyPiece[] }[] = [];
  let at = 0;
  for (const p of furigana(text, LISTED)) {
    const last = fixed.at(-1);
    if (p.word) {
      if (last && last.end === at && last.pieces.map((x) => x.text).join("") !== p.word && p.word.startsWith(last.pieces.map((x) => x.text).join("") + p.text)) { last.pieces.push({ text: p.text, rt: p.rt }); last.end += p.text.length; }
      // 何時 is なんじ or いつ: only where the next word settles it.
      else if (p.word === "何時" && !/^(です|でし|だ|に|ごろ|頃|から|まで|？|\?|。|$)/.test(text.slice(at + 2))) { /* bare */ }
      else if (!DIGIT.test(text[at - 1] ?? "")) fixed.push({ start: at, end: at + p.text.length, pieces: [{ text: p.text, rt: p.rt }] });
    }
    at += p.text.length;
  }
  const out: RubyPiece[] = [];
  const push = (p: RubyPiece) => { const l = out.at(-1); if (l && !l.rt && !p.rt) l.text += p.text; else out.push({ ...p }); };
  for (const s of await tokenize(db, text)) {
    let pos = s.start;
    for (const [i, t] of s.tokens.entries()) {
      const start = pos, end = (pos += t.surface.length);
      const f = fixed.find((x) => x.start < end && x.end > start);
      if (f) {
        // The listed word may cover several tokens: written once, then the rest of a longer token.
        if (start <= f.start) { if (start < f.start) push({ text: text.slice(start, f.start) }); f.pieces.forEach(push); }
        if (end > f.end) push({ text: text.slice(f.end, end) });
        continue;
      }
      const rt = KANJI.test(t.surface) ? decide(t, i, s.tokens, start, text) : null;
      const pieces = rt ? align(t.surface, rt) : null;
      if (!pieces) { push({ text: t.surface }); continue; }
      const known = KNOWN.includes(t.readingMastery);
      for (const p of pieces) push(p.rt ? { text: p.text, rt: p.rt, ...(known ? { known } : {}) } : { text: p.text });
    }
    if (s.breaks) push({ text: "\n".repeat(s.breaks) });
  }
  return out;
}
