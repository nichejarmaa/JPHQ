// The car exam's word deck on its own, because the server needs only this (to add words to reviews).
import raw from "../../content/exams/auto-words.json" with { type: "json" };

export const WORD_GROUPS = {
  engine: "Engine", chassis: "Chassis", electric: "Electrical", tool: "Tools and testers", material: "Materials", part: "Small parts", measure: "Measuring", fault: "Faults", verb: "Work words",
} as const;
export type WordGroup = keyof typeof WORD_GROUPS;
export interface AutoWord { id: string; jp: string; reading: string; en: string; cat: WordGroup; ex: string; exEn: string }
export const WORDS = raw as AutoWord[];
