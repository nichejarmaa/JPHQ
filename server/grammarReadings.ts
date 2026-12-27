// How the Japanese in the N5 grammar text is read, checked by hand: a tokenizer gets too much of it
// wrong (何時 as いつ, 行った as おこなった, 開いて as ひらいて, 一日中 as ちゅう). Shown as furigana.
//
// word → reading. Words are matched longest first and never inside a longer run of kanji
// (shared/furigana.ts), so a verb is listed by its stem (飲 → の covers 飲む, 飲みます, 飲んで) and a
// compound needs an entry of its own. [reading, dictionary form, its reading] names the word a stem
// belongs to, so furigana can be hidden once you know it. tests/grammar-readings.test.ts fails when
// N5 text has a kanji this list doesn't cover. Other levels have no checked list yet: no furigana.
import { json, type DB } from "./core/db.ts";
import { masteryMap } from "./srs.ts";
import { furigana, KANJI, type Readings } from "../shared/furigana.ts";
import type { GrammarData } from "./grammar.ts";

type Entry = string | [string, string, string?];
export const N5_READINGS: Record<string, Entry> = {
  // Verbs, by stem
  飲: ["の", "飲む"], 読: ["よ", "読む"], 書: ["か", "書く"], 買: ["か", "買う"], 話: ["はな", "話す"], 待: ["ま", "待つ"], 泳: ["およ", "泳ぐ"], 遊: ["あそ", "遊ぶ"],
  帰: ["かえ", "帰る"], 作: ["つく", "作る"], 起: ["お", "起きる"], 寝: ["ね", "寝る"], 見: ["み", "見る"], 死: ["し", "死ぬ"], 貸: ["か", "貸す"], 急: ["いそ", "急ぐ"],
  聞: ["き", "聞く"], 知: ["し", "知る"], 切: ["き", "切る"], 走: ["はし", "走る"], 要: ["い", "要る"], 入: ["はい", "入る"], 分: ["わ", "分かる"], 乗: ["の", "乗る"],
  渡: ["わた", "渡る"], 歩: ["ある", "歩く"], 通: ["とお", "通る"], 言: ["い", "言う"], 思: ["おも", "思う"], 飛: ["と", "飛ぶ"], 泣: ["な", "泣く"], 習: ["なら", "習う"],
  行: ["い", "行く"], 休: ["やす", "休む"], 座: ["すわ", "座る"], 遅: ["おく", "遅れる"], 構: ["かま", "構う"], 向: ["む", "向かう"], 食べ: ["たべ", "食べる"],
  開い: ["あい", "開く", "あく"], 開け: ["あけ", "開ける"], 出る: "でる", 出かけ: ["でかけ", "出かける"], 出し: ["だし", "出す", "だす"], 見せ: ["みせ", "見せる"],
  降っ: ["ふっ", "降る", "ふる"], 降り: ["おり", "降りる"], 着く: "つく", 着る: "きる", 上がっ: ["あがっ", "上がる", "あがる"], 下がっ: ["さがっ", "下がる", "さがる"],
  来る: "くる", 来な: ["こな", "来る", "くる"], 来ま: ["きま", "来る", "くる"], 来て: ["きて", "来る", "くる"], 来た: ["きた", "来る", "くる"],
  // Adjectives, by stem
  高: ["たか", "高い"], 寒: ["さむ", "寒い"], 暑: ["あつ", "暑い"], 安: ["やす", "安い"], 早: ["はや", "早い"], 楽し: ["たのし", "楽しい"], 新し: ["あたらし", "新しい"],
  大き: ["おおき", "大きい"], 小さ: ["ちいさ", "小さい"], 甘: ["あま", "甘い"], 短: ["みじか", "短い"], 赤: "あか", 面白: ["おもしろ", "面白い"], 静か: "しずか", 欲し: ["ほし", "欲しい"],
  好き: "すき", 嫌い: "きらい", 上手: "じょうず", 下手: "へた", 有名: "ゆうめい", 便利: "べんり", 元気: "げんき", 大丈夫: "だいじょうぶ",
  // People
  私: "わたし", 彼: "かれ", 彼ら: "かれら", 誰: "だれ", 人: "ひと", 母: "はは", 兄: "あに", 兄弟: "きょうだい", 両親: "りょうしん", 家族: "かぞく", 子供: "こども", 友達: "ともだち",
  学生: "がくせい", 先生: "せんせい", 先生方: "せんせいがた", "〜方": "〜がた", 歌手: "かしゅ", 田中: "たなか",
  // 何 is なに on its own and before を, が, も, か; なん before です, でも and counters
  何: "なに", 何です: "なんです", 何でも: "なんでも", "何 + counter": "なん + counter", "何 + the counter": "なん + the counter",
  何人: "なんにん", 何枚: "なんまい", 何本: "なんぼん", 何回: "なんかい", 何時: "なんじ",
  // Numbers and counters
  一人: "ひとり", 二人: "ふたり", 三人: "さんにん", 百人: "ひゃくにん", 一つ: "ひとつ", 二つ: "ふたつ", 三つ: "みっつ",
  三枚: "さんまい", 一本: "いっぽん", 三本: "さんぼん", 五本: "ごほん", 二冊: "にさつ", 百円: "ひゃくえん", 千円: "せんえん",
  "人 for people": "にん for people", "枚 for": "まい for", "本 for": "ほん for", "冊 for": "さつ for", "匹 for": "ひき for", "台 for": "だい for", 回: "かい", 度: "ど",
  三時: "さんじ", 七時: "しちじ", 一時間: "いちじかん", 三時間: "さんじかん", 時: "じ", 時間: "じかん", 五月: "ごがつ", 一九九〇年: "せんきゅうひゃくきゅうじゅうねん",
  一日: "いちにち", 一日中: "いちにちじゅう", 一晩中: "ひとばんじゅう", 世界中: "せかいじゅう", 二回: "にかい", 三回: "さんかい", 一度: "いちど", 一週間: "いっしゅうかん", 三年: "さんねん", 三年前: "さんねんまえ",
  週: "しゅう", 年: "ねん", 一番: "いちばん", もう一度: "もういちど", もう少し: "もうすこし",
  // Time
  今日: "きょう", 明日: "あした", 昨日: "きのう", 毎日: "まいにち", 今週中: "こんしゅうちゅう", 来週: "らいしゅう", 午前中: "ごぜんちゅう", 月曜日: "げつようび", 火曜日: "かようび", 金曜日: "きんようび",
  前: "まえ", 後: "あと", "(頃)": "(ごろ)", 会議中: "かいぎちゅう", 勉強中: "べんきょうちゅう", 電話中: "でんわちゅう", 最中: "さいちゅう", 中: "なか", "〜中": "〜中", ", 中 has": ", 中 has", // the suffix has two readings, both given beside it
  "中, read じゅう": "じゅう, read じゅう", "中, read ちゅう": "ちゅう, read ちゅう",
  // Places
  学校: "がっこう", 図書館: "としょかん", 会社: "かいしゃ", 公園: "こうえん", 部屋: "へや", 家: "いえ", 店: "みせ", 駅: "えき", 町: "まち", 国: "くに", 道: "みち", 窓: "まど",
  日本: "にほん", 東京: "とうきょう", 大阪: "おおさか", 京都: "きょうと",
  // Things
  本: "ほん", 車: "くるま", 犬: "いぬ", 猫: "ねこ", 花: "はな", 水: "みず", 傘: "かさ", 箸: "はし", 肉: "にく", 魚: "さかな", 薬: "くすり", 雨: "あめ", お金: "おかね", お茶: "おちゃ", ご茶: "ごちゃ", 紅茶: "こうちゃ",
  ご飯: "ごはん", 昼ご飯: "ひるごはん", お弁当: "おべんとう", お腹: "おなか", 食べ物: "たべもの", 食事: "しょくじ", 料理: "りょうり", 眼鏡: "めがね", 鉛筆: "えんぴつ", 手紙: "てがみ", 道具: "どうぐ", 電車: "でんしゃ",
  電話: "でんわ", 映画: "えいが", 旅行: "りょこう", 名前: "なまえ", 仕事: "しごと", 宿題: "しゅくだい", 会議: "かいぎ", 勉強: "べんきょう", 結婚: "けっこん", 散歩: "さんぽ", 買い物: "かいもの", 病気: "びょうき", 生活: "せいかつ",
  日本語: "にほんご", 休み: "やすみ", 案内: "あんない", お手洗い: "おてあらい", お願い: "おねがい", どちら様: "どちらさま", 全部: "ぜんぶ", 全然: "ぜんぜん", 一緒: "いっしょ",
  // Grammar terms
  辞書形: "じしょけい", 動詞: "どうし", 種類: "しゅるい", 五段: "ごだん", 一段: "いちだん", 不規則: "ふきそく", 形容詞: "けいようし",
};
/** Words another word can follow directly: 昨日買った, 本を二冊買った, 三回薬を飲む. */
const FREE = ["昨日", "全然", "二冊", "三回", "一度", "三人"];

const readingOf = (e: Entry) => (typeof e === "string" ? e : e[0]);
export const N5_ALL: Readings = Object.fromEntries(Object.entries(N5_READINGS).map(([w, e]) => [w, { r: readingOf(e), ...(FREE.includes(w) ? { free: true } : {}) }]));

/** Every text of a grammar point that is shown with furigana. */
export const grammarTexts = (g: Pick<GrammarData, "pattern" | "meaning" | "formation" | "explanation"> & Partial<GrammarData>) =>
  [g.pattern, ...(g.variants ?? []), g.meaning, ...g.formation, g.explanation, g.register ?? "", ...(g.mistakes ?? []), ...(g.contrasts ?? []).map((c) => c.difference)];

/** The checked readings the texts need, with the words you already know how to read marked. */
export function readingsIn(db: DB, level: number, texts: string[]): Readings {
  if (level !== 5) return {};
  const used = new Set(texts.filter((t) => KANJI.test(t)).flatMap((t) => furigana(t, N5_ALL).flatMap((p) => p.word ?? [])));
  if (!used.size) return {};
  const q = db.prepare(`SELECT f.entry_id id, json_extract(e.data, '$.kana') kana FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
    WHERE f.text = ? AND EXISTS (SELECT 1 FROM items i WHERE i.kind = 'vocab' AND i.ref = CAST(f.entry_id AS TEXT))`);
  const ids = new Map<string, string[]>();
  for (const w of used) {
    const e = N5_READINGS[w], base = typeof e === "string" ? w : e[1];
    const kana = typeof e === "string" ? e : e[2] ?? e[0] + base.slice(w.length);
    ids.set(w, (q.all(base) as { id: number; kana: string }[]).filter((r) => json<{ text: string }[]>(r.kana).some((k) => k.text === kana)).map((r) => String(r.id)));
  }
  const m = masteryMap(db, "vocab", [...new Set([...ids.values()].flat())]);
  const known = (id: string) => ["young", "mature", "known"].includes(m.get(id)?.vocab_reading ?? m.get(id)?.vocab_meaning ?? "none");
  return Object.fromEntries([...used].map((w) => [w, { ...N5_ALL[w], ...(ids.get(w)!.some(known) ? { known: true } : {}) }]));
}

/** For a grammar page: the point's own text (N5) and the N5 points it links to. */
export const detailReadings = (db: DB, g: GrammarData & { related: { id: string; pattern: string; meaning: string }[] }) =>
  readingsIn(db, 5, [...(g.level === 5 ? grammarTexts(g) : []), ...g.related.filter((r) => r.id.startsWith("n5-")).flatMap((r) => [r.pattern, r.meaning])]);
