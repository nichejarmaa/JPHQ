// Clean-up for text that tesseract recognised. Kept apart from src/lib/ocr.ts (which pulls in
// tesseract.js) so tests can import it.

// Kana, kanji and the Japanese punctuation/full-width forms that go with them.
const JP = String.raw`[\p{scx=Hira}\p{scx=Kana}\p{scx=Hani}　-〿！-｠]`;
// Tesseract's Japanese models put a space between almost every character ("日 本 語 の 本").
// Japanese has no spaces between words, so any space touching Japanese goes; spaces between
// Latin words ("Windows 11") stay.
const SPACE_NEAR_JP = new RegExp(`(?<=${JP})[ \\t]+|[ \\t]+(?=${JP})`, "gu");
// A single line break between Japanese characters is where the image wrapped the line.
const WRAP = new RegExp(`(?<=${JP})\\n(?=${JP})`, "gu");

export function cleanOcrText(raw: string): string {
  return raw
    .replace(SPACE_NEAR_JP, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[ \t]+|[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Joins lines the image wrapped mid-sentence; blank lines (paragraphs) are kept. */
export function joinWrappedLines(text: string): string {
  return text.replace(WRAP, "");
}
