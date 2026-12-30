// Every place in the app the search box can jump to, with the words people might type for it.
// Matching is plain and predictable: the start of a label or keyword beats a match inside one.

import { EXAM_SECTIONS } from "./examSections.ts";

export interface PageEntry { to: string; label: string; where: string; keywords: string[] }

export const PAGES: PageEntry[] = [
  { to: "/", label: "Today", where: "Home", keywords: ["home", "dashboard", "today", "今日"] },
  { to: "/review", label: "Review", where: "Study", keywords: ["review", "cards", "flashcards", "srs", "due", "復習"] },
  { to: "/dictionary", label: "Words", where: "Learn", keywords: ["words", "vocabulary", "vocab", "dictionary", "path", "単語"] },
  { to: "/kanji", label: "Kanji", where: "Learn", keywords: ["kanji", "characters", "漢字"] },
  { to: "/cards", label: "Cards", where: "Learn", keywords: ["cards", "browse", "browser", "my cards", "own cards", "custom", "cloze", "anki", "suspend", "bury", "forget", "new card"] },
  { to: "/radicals", label: "Radicals", where: "Learn", keywords: ["radicals", "parts", "components", "meaning part", "bushu", "部首"] },
  { to: "/grammar", label: "Grammar", where: "Learn", keywords: ["grammar", "patterns", "文法"] },
  { to: "/kana", label: "Kana", where: "Learn", keywords: ["kana", "hiragana", "katakana", "chart", "仮名", "ひらがな", "カタカナ"] },
  { to: "/kana/drill", label: "Kana speed drill", where: "Learn · Kana", keywords: ["speed", "drill", "kana", "timed"] },
  { to: "/kana/words", label: "Kana word reading", where: "Learn · Kana", keywords: ["kana words", "reading", "read words"] },
  { to: "/basics", label: "Basics", where: "Learn", keywords: ["basics", "beginner", "基礎"] },
  { to: "/basics/particles", label: "Particles", where: "Learn · Basics", keywords: ["particles", "は", "が", "を", "に", "で", "wa", "ga", "wo", "ni", "de", "助詞"] },
  { to: "/basics/conjugation", label: "Conjugation", where: "Learn · Basics", keywords: ["conjugation", "verbs", "adjectives", "te form", "て形", "masu", "past", "negative", "potential", "活用"] },
  { to: "/basics/numbers", label: "Numbers & time", where: "Learn · Basics", keywords: ["numbers", "counters", "counting", "dates", "days", "time", "clock", "months", "数", "日付", "時間", "助数詞"] },
  { to: "/basics/keigo", label: "Keigo", where: "Learn · Basics", keywords: ["keigo", "honorific", "humble", "polite speech", "sonkeigo", "kenjougo", "敬語", "尊敬語", "謙譲語"] },
  { to: "/basics/sounds", label: "Sound pairs", where: "Learn · Basics", keywords: ["sound pairs", "minimal pairs", "long vowels", "small tsu", "っ", "listening", "聞き分け"] },
  { to: "/basics/loanwords", label: "Loanwords", where: "Learn · Basics", keywords: ["loanwords", "katakana words", "english words", "gairaigo", "外来語"] },
  { to: "/basics/verbpairs", label: "Verb pairs", where: "Learn · Basics", keywords: ["transitive", "intransitive", "verb pairs", "jidoushi", "tadoushi", "自動詞", "他動詞"] },
  { to: "/basics/lookalike", label: "Look-alike kanji", where: "Learn · Basics", keywords: ["look-alike", "similar kanji", "radicals", "parts", "components", "confusing kanji", "部首"] },
  { to: "/basics/unscramble", label: "Unscramble", where: "Learn · Basics", keywords: ["unscramble", "word order", "sentence building", "並べ替え"] },
  { to: "/basics/wordchoice", label: "Word choice", where: "Learn · Basics", keywords: ["word choice", "collocations", "collocation", "word partners", "natural", "near-synonyms", "synonyms", "difference", "コロケーション", "類義語", "言い換え", "使い分け"] },
  { to: "/basics/soundwords", label: "Sound words", where: "Learn · Basics", keywords: ["sound words", "onomatopoeia", "mimetic", "giongo", "gitaigo", "擬音語", "擬態語", "オノマトペ"] },
  { to: "/writing", label: "Writing", where: "Learn", keywords: ["writing", "stroke order", "handwriting", "draw", "書く", "書き順"] },
  { to: "/reader", label: "Reader", where: "Practise", keywords: ["reader", "reading", "texts", "articles", "読書"] },
  { to: "/reader", label: "Graded texts", where: "Practise · Reader", keywords: ["graded", "graded readers", "easy texts", "stories", "short texts", "多読"] },
  { to: "/reader/texts", label: "My texts", where: "Practise · Reader", keywords: ["my texts", "add text", "paste text", "library"] },
  { to: "/reader/mined", label: "Mined sentences", where: "Practise · Reader", keywords: ["mined", "saved sentences", "sentence mining"] },
  { to: "/listen", label: "Listening", where: "Practise", keywords: ["listening", "audio", "dictation", "聴解"] },
  { to: "/speak", label: "Speaking", where: "Practise", keywords: ["speaking", "pronunciation", "shadowing", "pitch", "record", "microphone", "発音"] },
  { to: "/speak/words", label: "Say the word", where: "Practise · Speaking", keywords: ["say the word", "say", "pronounce", "pronunciation", "speak words", "speech recognition", "mic", "発音"] },
  { to: "/speak/shadow", label: "Shadow anything", where: "Practise · Speaking", keywords: ["shadowing", "shadow", "repeat", "imitate", "シャドーイング"] },
  { to: "/speak/pitch", label: "Pitch accent drill", where: "Practise · Speaking", keywords: ["pitch accent", "pitch", "accent", "heiban", "atamadaka", "nakadaka", "odaka", "アクセント", "高低"] },
  { to: "/convo", label: "Conversation", where: "Practise", keywords: ["conversation", "questions", "answer", "talk", "speaking", "personal", "about me", "会話"] },
  { to: "/flash", label: "Flash reading", where: "Practise", keywords: ["flash", "speed reading", "speed", "recognition", "quick", "glance", "reaction", "瞬読"] },
  { to: "/drills", label: "Saved drills", where: "Practise", keywords: ["saved", "favorite", "favourite", "favorites", "starred", "my drills", "redo", "お気に入り"] },
  { to: "/kansai", label: "Kansai-ben", where: "Kansai-ben", keywords: ["kansai", "osaka", "osaka-ben", "dialect", "kyoto", "kobe", "関西弁", "大阪弁", "方言"] },
  { to: "/kansai/cards", label: "Kansai cards", where: "Kansai-ben", keywords: ["kansai review", "osaka cards", "kansai phrases"] },
  { to: "/kansai/convert", label: "Convert it (Kansai-ben)", where: "Kansai-ben", keywords: ["convert", "hen", "へん", "ねん", "kansai conjugation"] },
  { to: "/kansai/talk", label: "Kansai talk", where: "Kansai-ben", keywords: ["kansai conversation", "osaka conversation", "role play"] },
  { to: "/kansai/guide", label: "Melody & manners (Kansai-ben)", where: "Kansai-ben", keywords: ["kansai accent", "osaka accent", "melody", "intonation"] },
  { to: "/practice", label: "JLPT practice", where: "Exams", keywords: ["jlpt", "practice test", "test", "exam", "模試"] },
  { to: "/practice", label: "Mock exam", where: "Exams · JLPT", keywords: ["mock", "mock exam", "full test", "exam"] },
  { to: "/practice", label: "Official workbooks", where: "Exams · JLPT", keywords: ["official", "workbook", "samples", "公式問題集"] },
  { to: "/practice", label: "Readiness", where: "Exams · JLPT", keywords: ["readiness", "ready", "pass"] },
  ...(EXAM_SECTIONS.jft ? [{ to: "/exams/jft", label: "JFT-Basic", where: "Exams", keywords: ["jft", "jft basic", "a2", "japan foundation", "everyday japanese test", "国際交流基金"] }] : []),
  ...(EXAM_SECTIONS.auto ? [
    { to: "/exams/auto", label: "Car mechanic exam (SSW1)", where: "Exams", keywords: ["car", "mechanic", "automotive", "ssw", "specified skill", "tokutei ginou", "caliper", "micrometer", "自動車整備", "特定技能"] },
    { to: "/exams/auto/words", label: "Workshop words", where: "Exams · Car mechanic", keywords: ["car parts", "tools", "workshop", "工具", "部品"] },
  ] : []),
  { to: "/progress", label: "Progress", where: "Exams", keywords: ["progress", "stats", "statistics", "history", "retention", "進歩"] },
  { to: "/planner", label: "Study plan", where: "Exams", keywords: ["study plan", "planner", "schedule", "session", "timer", "計画"] },
  { to: "/inbox", label: "Lookup inbox", where: "Tools", keywords: ["inbox", "captures", "shared", "受信"] },
  { to: "/scan", label: "Scan text", where: "Tools", keywords: ["scan", "ocr", "photo", "image", "screenshot", "camera", "読取"] },
  { to: "/dictionaries", label: "Dictionaries", where: "Tools", keywords: ["dictionaries", "yomitan", "import", "monolingual", "辞書"] },
  { to: "/graph", label: "Kanji graph", where: "Tools", keywords: ["graph", "network", "relationships", "関係"] },
  { to: "/settings", label: "Settings", where: "Settings", keywords: ["settings", "preferences", "options", "設定"] },
  { to: "/settings", label: "Study reminders", where: "Settings", keywords: ["reminders", "notifications", "alarm"] },
  { to: "/settings", label: "Sync between devices", where: "Settings", keywords: ["sync", "phone", "github", "devices"] },
  { to: "/settings#speech", label: "Speech input (Whisper)", where: "Settings", keywords: ["speech input", "whisper", "microphone", "mic", "speech recognition", "voice input", "dictation", "download", "音声入力"] },
  { to: "/settings#voice", label: "Voice (VOICEVOX)", where: "Settings", keywords: ["voicevox", "voice", "tts", "text to speech", "synthetic voice", "speaker", "narrator", "読み上げ"] },
  { to: "/settings", label: "Offline recordings", where: "Settings", keywords: ["offline", "download", "recordings", "audio"] },
  { to: "/settings", label: "Export and backup", where: "Settings", keywords: ["export", "backup", "data"] },
];

// Best matches first, at most `limit`.
export function matchPages(query: string, limit = 5): PageEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const score = (p: PageEntry) => {
    const label = p.label.toLowerCase();
    if (label === q) return 0;
    if (label.startsWith(q)) return 1;
    if (p.keywords.some((k) => k === q)) return 2;
    if (q.length >= 2 && p.keywords.some((k) => k.startsWith(q))) return 3;
    if (q.length >= 3 && (label.includes(q) || p.keywords.some((k) => k.includes(q)))) return 4;
    return null;
  };
  return PAGES.map((p, i) => ({ p, s: score(p), i }))
    .filter((x): x is { p: PageEntry; s: number; i: number } => x.s !== null)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.p);
}
