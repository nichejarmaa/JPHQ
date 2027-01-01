import type { DB } from "./core/db.ts";
import { DEFAULT_RETENTION, RETENTIONS } from "../shared/model.ts";

export interface Settings {
  newPerDay: number;         // new cards (any dimension) introduced per day
  maxReviewsPerDay: number;
  rolloverHour: number;      // local hour when "today" starts
  kanjiReadingCards: boolean; // also create on'yomi/kun'yomi cards whenever a kanji is added
  autoAddKanji: boolean;      // adding a word also adds its not-yet-studied kanji (meaning card)
  newInOrder: boolean;        // show today's new cards in the order they were added (default: shuffled)
  dictionaryProfile: "assisted" | "monolingual" | "immersion";
  furigana: "always" | "unknown" | "never";  // reader/review furigana: always, only on words you don't know, or never
  typeMeanings: boolean;      // kanji and word meaning cards have a box to type the English in
  desiredRetention: number;   // target chance of remembering a card when it's due (RETENTIONS)
}

export const DEFAULT_SETTINGS: Settings = {
  newPerDay: 20, maxReviewsPerDay: 400, rolloverHour: 4, kanjiReadingCards: false, autoAddKanji: true, newInOrder: false,
  dictionaryProfile: "assisted", furigana: "unknown", typeMeanings: true, desiredRetention: DEFAULT_RETENTION,
};
const CHOICES: Partial<Record<keyof Settings, readonly string[]>> = {
  dictionaryProfile: ["assisted", "monolingual", "immersion"],
  furigana: ["always", "unknown", "never"],
};

export function getSettings(db: DB): Settings {
  const rows = db.prepare(`SELECT key, value FROM settings`).all() as { key: string; value: string }[];
  const out: Settings = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in out) (out as unknown as Record<string, unknown>)[r.key] = JSON.parse(r.value);
  if (!(RETENTIONS as readonly number[]).includes(out.desiredRetention)) out.desiredRetention = DEFAULT_RETENTION; // e.g. synced from a newer app
  return out;
}

export function updateSettings(db: DB, patch: Partial<Settings>): Settings {
  const ins = db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULT_SETTINGS)) throw new Error(`Unknown setting ${k}`);
    const def = DEFAULT_SETTINGS[k as keyof Settings];
    if (typeof v !== typeof def) throw new Error(`Setting ${k} must be a ${typeof def}`);
    if (typeof v === "number" && (!Number.isFinite(v) || v < 0)) throw new Error(`Setting ${k} must be a non-negative number`);
    const choices = CHOICES[k as keyof Settings];
    if (choices && !choices.includes(v as string)) throw new Error(`Setting ${k} must be one of ${choices.join(", ")}`);
    if (k === "desiredRetention" && !(RETENTIONS as readonly number[]).includes(v as number)) throw new Error(`Target retention must be one of ${RETENTIONS.join(", ")}`);
    ins.run(k, JSON.stringify(v));
  }
  return getSettings(db);
}
