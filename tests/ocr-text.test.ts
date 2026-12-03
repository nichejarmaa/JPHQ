// Clean-up of tesseract's output (src/lib/ocrText.ts).
import { describe, it, expect } from "vitest";
import { cleanOcrText, joinWrappedLines } from "../src/lib/ocrText.ts";

describe("OCR text clean-up", () => {
  it("drops the spaces tesseract puts between Japanese characters", () => {
    expect(cleanOcrText("日 本 語 の 本 を 読 み ま す 。")).toBe("日本語の本を読みます。");
    expect(cleanOcrText("「 カ タ カ ナ 」 と ひ ら が な 、 漢 字 ！")).toBe("「カタカナ」とひらがな、漢字！");
    expect(cleanOcrText("コ ー ヒ ー ・ ショ ッ プ")).toBe("コーヒー・ショップ");
  });

  it("keeps spaces between Latin words but not next to Japanese", () => {
    expect(cleanOcrText("Windows  11 を 使 う")).toBe("Windows 11を使う");
    expect(cleanOcrText("JLPT N2 の 試 験")).toBe("JLPT N2の試験");
  });

  it("keeps line breaks, trims lines and collapses runs of blank lines", () => {
    expect(cleanOcrText("  一 行 目 \n二 行 目\n\n\n\n三 行 目  ")).toBe("一行目\n二行目\n\n三行目");
  });

  it("handles characters outside the Basic Multilingual Plane", () => {
    expect(cleanOcrText("𠮟 ら れ る")).toBe("𠮟られる");
  });

  it("joins wrapped lines but keeps paragraphs and Latin line ends", () => {
    expect(joinWrappedLines("今日は天気が\nいいです。\n\n明日は雨。")).toBe("今日は天気がいいです。\n\n明日は雨。");
    expect(joinWrappedLines("item one\nitem two")).toBe("item one\nitem two");
  });
});
