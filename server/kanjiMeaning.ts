// Meaning hints for kanji built from a sound part and a meaning part (形声 compounds): when
// Kanjium links a kanji to a phonetic component, its classical radical is, in the great majority
// of cases, the part that carries the meaning (清 = 氵 water + 青 sound セイ). Worked out here from
// data already imported (KANJIDIC2 classical radical, KRADFILE parts, Kanjium phonetics); shown as
// a hint, never as a rule.

// The 214 Kangxi radicals with their Unicode character names ("KANGXI RADICAL WATER" → water),
// generated from the Unicode Character Database (Kangxi Radicals block, U+2F00–U+2FD5).
const UNICODE_NAMES = "一one|丨line|丶dot|丿slash|乙second|亅hook|二two|亠lid|人man|儿legs|入enter|八eight|冂down box|冖cover|冫ice|几table|凵open box|刀knife|力power|勹wrap|匕spoon|匚right open box|匸hiding enclosure|十ten|卜divination|卩seal|厂cliff|厶private|又again|口mouth|囗enclosure|土earth|士scholar|夂go|夊go slowly|夕evening|大big|女woman|子child|宀roof|寸inch|小small|尢lame|尸corpse|屮sprout|山mountain|巛river|工work|己oneself|巾turban|干dry|幺short thread|广dotted cliff|廴long stride|廾two hands|弋shoot|弓bow|彐snout|彡bristle|彳step|心heart|戈halberd|戶door|手hand|支branch|攴rap|文script|斗dipper|斤axe|方square|无not|日sun|曰say|月moon|木tree|欠lack|止stop|歹death|殳weapon|毋do not|比compare|毛fur|氏clan|气steam|水water|火fire|爪claw|父father|爻double x|爿half tree trunk|片slice|牙fang|牛cow|犬dog|玄profound|玉jade|瓜melon|瓦tile|甘sweet|生life|用use|田field|疋bolt of cloth|疒sickness|癶dotted tent|白white|皮skin|皿dish|目eye|矛spear|矢arrow|石stone|示spirit|禸track|禾grain|穴cave|立stand|竹bamboo|米rice|糸silk|缶jar|网net|羊sheep|羽feather|老old|而and|耒plow|耳ear|聿brush|肉meat|臣minister|自self|至arrive|臼mortar|舌tongue|舛oppose|舟boat|艮stopping|色color|艸grass|虍tiger|虫insect|血blood|行walk enclosure|衣clothes|襾west|見see|角horn|言speech|谷valley|豆bean|豕pig|豸badger|貝shell|赤red|走run|足foot|身body|車cart|辛bitter|辰morning|辵walk|邑city|酉wine|釆distinguish|里village|金gold|長long|門gate|阜mound|隶slave|隹short tailed bird|雨rain|靑blue|非wrong|面face|革leather|韋tanned leather|韭leek|音sound|頁leaf|風wind|飛fly|食eat|首head|香fragrant|馬horse|骨bone|高tall|髟hair|鬥fight|鬯sacrificial wine|鬲cauldron|鬼ghost|魚fish|鳥bird|鹵salt|鹿deer|麥wheat|麻hemp|黃yellow|黍millet|黑black|黹embroidery|黽frog|鼎tripod|鼓drum|鼠rat|鼻nose|齊even|齒tooth|龍dragon|龜turtle|龠flute";
const NAMES = new Map(UNICODE_NAMES.split("|").map((x) => [[...x][0], x.slice([...x][0].length)]));

// Where the Unicode name describes the radical's shape rather than what it means as a meaning
// part, say what it means (standard radical meanings).
const MEANING: Record<string, string> = {
  肉: "body, flesh (written 月)", 頁: "head", 广: "building", 攴: "action, striking", 辵: "movement, roads",
  阜: "hills, terrain", 邑: "towns, places", 示: "gods, rites", 隹: "birds", 彳: "going, walking", 宀: "house, roof",
  疒: "illness", 冫: "ice, cold", 网: "net", 言: "speech, words", 貝: "money, value (cowrie shell)", 糸: "thread, textiles",
  金: "metal", 心: "heart, feelings", 手: "hand, actions", 人: "person", 水: "water, liquid", 艸: "plants",
};

// The forms a radical takes inside a kanji, as KRADFILE parts show them (氵 for 水, 亻 for 人...).
const FORMS: Record<string, string[]> = {
  水: ["⺡", "氵"], 人: ["⺅", "亻", "𠆢"], 手: ["⺘", "扌"], 艸: ["⺾", "艹"], 肉: ["月"], 辵: ["⻌", "辶"],
  心: ["⺖", "忄", "⺗"], 阜: ["⻖"], 玉: ["王"], 犬: ["⺨", "犭"], 刀: ["⺉", "刂"], 示: ["⺭", "礻"], 攴: ["攵"],
  火: ["灬"], 衣: ["⻂", "衤"], 邑: ["⻏"], 戶: ["戸"], 网: ["罒"], 靑: ["青"], 麥: ["麦"], 曰: ["日"], 老: ["⺹"],
  黑: ["黒"], 齒: ["歯"],
};

// Radicals that only sort kanji by shape (a stroke, a lid, a box): never offered as a meaning part.
// 曰 "say" looks like 日 inside kanji, and the kanji filed under it (書 最 替) aren't about saying.
const SHAPE_ONLY = new Set([..."一丨丶丿乙亅二亠儿入八冂冖几凵勹匕匚匸十卜卩厂厶又夂夊尢屮巛己干幺廴廾弋彐彡无爻爿曰"]);

// KRADFILE writes some parts as CJK radical-supplement characters; show the everyday character.
const DISPLAY: Record<string, string> = {
  "⺡": "氵", "⺅": "亻", "⺘": "扌", "⺾": "艹", "⻌": "辶", "⻖": "阝", "⻏": "阝", "⺉": "刂", "⺨": "犭", "⺭": "礻",
  "⻂": "衤", "⺖": "忄", "⺹": "耂",
};
export const displayPart = (part: string) => DISPLAY[part] ?? part;

export const radicalName = (radical: string) => MEANING[radical] ?? NAMES.get(radical) ?? null;

// The meaning part of a kanji: its classical radical as it appears among the kanji's parts, or
// null when the radical isn't one of the parts (then nothing is claimed).
export function meaningPart(radical: string | null, parts: string[], soundParts: string[]): string | null {
  if (!radical || SHAPE_ONLY.has(radical) || soundParts.includes(radical)) return null;
  return [radical, ...(FORMS[radical] ?? [])].find((f) => parts.includes(f) && !soundParts.includes(f)) ?? null;
}
