// Pitch accent as a high/low line over the morae of a kana reading. Pattern n = the mora after
// which pitch drops (0 = heiban: no drop, a following particle stays high). Data: Kanjium.
import { speak, useVoice } from "../lib/speech.ts";

const SMALL = new Set([..."ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ"]);

export function morae(kana: string): string[] {
  const out: string[] = [];
  for (const ch of kana) {
    if (SMALL.has(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

// High (true) / low (false) for each mora plus the following particle.
export function pitchLevels(count: number, pattern: number): boolean[] {
  const levels: boolean[] = [];
  for (let i = 0; i <= count; i++) {
    const mora = i + 1; // 1-based; index `count` is the particle
    if (pattern === 0) levels.push(mora !== 1);
    else if (pattern === 1) levels.push(mora === 1);
    else levels.push(mora !== 1 && mora <= pattern);
  }
  return levels;
}

// A kana reading with a known pattern in VOICEVOX's kana notation (katakana, ' after the mora the
// pitch falls from; for heiban, after the last mora), so VOICEVOX says exactly that pattern instead
// of guessing (alone, kana often gets the wrong one: みず as みˈず; and 山が comes out as さんが).
// particle: kana said after the word (が). null when the reading isn't plain kana or the pattern
// doesn't fit it.
const VOWEL: [string, string][] = [
  ["ア", "アカサタナハマヤラワガザダバパァャヮヵ"], ["イ", "イキシチニヒミリギジヂビピィ"], ["ウ", "ウクスツヌフムユルグズヅブプゥュヴ"],
  ["エ", "エケセテネヘメレゲゼデベペェヶ"], ["オ", "オコソトノホモヨロヲゴゾドボポォョ"],
];
const toKata = (s: string) => [...s].map((c) => { const cp = c.codePointAt(0)!; return cp >= 0x3041 && cp <= 0x3096 ? String.fromCodePoint(cp + 0x60) : c; }).join("");
export function accentKana(reading: string, pattern: number | undefined, particle = ""): string | null {
  const kata = toKata(reading + particle);
  if (pattern === undefined || !/^[ァ-ヶー]+$/.test(kata)) return null;
  const ms = morae(kata);
  for (let i = 0; i < ms.length; i++) {
    if (ms[i] !== "ー") continue; // VOICEVOX's kana has no ー: the vowel it lengthens instead
    const prev = ms[i - 1]?.at(-1);
    const v = prev && VOWEL.find(([, row]) => row.includes(prev))?.[0];
    if (!v) return null;
    ms[i] = v;
  }
  const n = ms.length - morae(particle).length;
  if (!Number.isInteger(pattern) || pattern < 0 || pattern > n || n < 1) return null;
  const at = pattern === 0 ? ms.length : pattern;
  return ms.slice(0, at).join("") + "'" + ms.slice(at).join("");
}

// Did VOICEVOX read the word as this reading? Its morae (katakana) against the reading's; it writes
// long vowels as the vowel (キョオ for きょう, センセエ for せんせい).
export function readsAs(reading: string, moras: string[]): boolean {
  const want = morae(toKata(reading));
  return want.length === moras.length && want.every((m, i) => m === moras[i] || ("ウイー".includes(m) && "アイウエオ".includes(moras[i])));
}

const CREDIT = "Pitch accent: Kanjium (CC BY-SA 4.0)";
const W = 18; // px per kana; a two-kana mora (きょ) gets two slots
const H = 10;

function One({ reading, pattern }: { reading: string; pattern: number }) {
  const m = morae(reading);
  const lv = pitchLevels(m.length, pattern);
  const widths = [...m.map((x) => W * [...x].length), W]; // last slot: the particle
  const starts = widths.map((_, i) => widths.slice(0, i).reduce((a, b) => a + b, 0));
  const width = widths.reduce((a, b) => a + b, 0);
  const y = (high: boolean) => (high ? 1.5 : H - 1.5);
  // One flat segment per mora; consecutive segments at different heights join with a slope.
  const d = lv.map((h, i) => `${i === 0 ? "M" : "L"}${starts[i] + 2},${y(h)} L${starts[i] + widths[i] - 2},${y(h)}`).join(" ");
  return (
    <span className="inline-flex flex-col items-start leading-none" aria-label={`${reading}, pitch pattern ${pattern}`}>
      <svg width={width} height={H} className="text-reading overflow-visible" aria-hidden>
        <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx={starts[m.length] + W / 2} cy={y(lv[m.length])} r={2} fill="currentColor" />
      </svg>
      <span className="jp flex text-[16px] text-reading mt-1">
        {m.map((x, i) => <span key={i} style={{ width: widths[i] }} className="text-center">{x}</span>)}
        <span style={{ width: W }} className="text-center text-ink-faint text-[10px] self-end">(が)</span>
      </span>
    </span>
  );
}

export function Pitch({ reading, patterns }: { reading: string; patterns: number[] }) {
  if (!patterns.length) return null;
  return (
    <span className="inline-flex flex-wrap items-end gap-3" title={CREDIT}>
      {patterns.map((p) => (
        <span key={p} className="inline-flex items-end gap-1">
          <One reading={reading} pattern={p} />
          <span className="text-[10px] text-ink-faint">[{p}]</span>
        </span>
      ))}
    </span>
  );
}

// KANJIDIC notation → display: on'yomi are katakana (カ → か, on), kun'yomi mark okurigana with "."
// (た.べる → た(べる), kun).
export function formatKanjiReading(r: string): { text: string; type: "on" | "kun" } {
  if (/[ァ-ヺ]/.test(r)) {
    return { text: [...r].map((c) => { const cp = c.codePointAt(0)!; return cp >= 0x30a1 && cp <= 0x30f6 ? String.fromCodePoint(cp - 0x60) : c; }).join(""), type: "on" };
  }
  const [stem, okurigana] = r.split(".");
  return { text: okurigana ? `${stem}(${okurigana})` : stem, type: "kun" };
}

const VOICE: Record<string, string> = {
  か: "が", き: "ぎ", く: "ぐ", け: "げ", こ: "ご", さ: "ざ", し: "じ", す: "ず", せ: "ぜ", そ: "ぞ", た: "だ", ち: "ぢ", つ: "づ",
  て: "で", と: "ど", は: "ば", ひ: "び", ふ: "ぶ", へ: "べ", ほ: "ぼ",
};
const SEMI: Record<string, string> = { は: "ぱ", ひ: "ぴ", ふ: "ぷ", へ: "ぺ", ほ: "ぽ" };

// How a kanji's dictionary reading actually sounds inside a word (rendaku さん→ざん, gemination
// がく→がっ), given the word's kana. Returns the base when it appears unchanged.
export function readingInWord(base: string, wordKana: string): { text: string; changed: boolean } {
  const kana = [...wordKana].map((c) => { const cp = c.codePointAt(0)!; return cp >= 0x30a1 && cp <= 0x30f6 ? String.fromCodePoint(cp - 0x60) : c; }).join("");
  if (kana.includes(base)) return { text: base, changed: false };
  const first = base[0], rest = base.slice(1);
  const cands = [VOICE[first], SEMI[first]].filter(Boolean).map((v) => v + rest);
  if (base.length > 1) cands.push(base.slice(0, -1) + "っ", ...cands.map((c) => c.slice(0, -1) + "っ"));
  const hit = cands.find((c) => kana.includes(c));
  return hit ? { text: hit, changed: true } : { text: base, changed: false };
}

// accent: the word's pitch pattern when known (text is then its kana reading), for VOICEVOX.
export function PlayButton({ text, accent, className = "", big = false }: { text: string; accent?: number; className?: string; big?: boolean }) {
  const { label } = useVoice();
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); speak(text, { kana: accentKana(text, accent) }); }}
      title={label}
      aria-label={`Play ${text} (synthetic voice)`}
      className={`inline-flex items-center gap-1 border border-line hover:bg-paper text-ink-soft ${big ? "h-20 w-20 justify-center text-3xl rounded-full" : "h-7 px-2 text-xs rounded-md"} ${className}`}
    >
      ▶{!big && <span className="text-[10px] text-ink-faint">synthetic</span>}
    </button>
  );
}
