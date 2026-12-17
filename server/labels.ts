// What to call a studied item in a list (card browser, struggling cards), and where its page is.
import { json, type DB } from "./core/db.ts";
import { getConvo } from "./convo.ts";
import { wordSummaries } from "./dict.ts";
import { radicalCardContent } from "./radicals.ts";
import { noteContent, noteGloss, noteIdOf, noteLabel } from "./custom.ts";
import type { ItemKind } from "../shared/model.ts";

export interface Label { text: string; reading: string | null; gloss: string; href: string }

// What to call an item in a list, and where its page is. Keyed `${kind}:${ref}`.
export function itemLabels(db: DB, items: { kind: ItemKind; ref: string }[]): Map<string, Label> {
  const out = new Map<string, Label>();
  const refs = (k: ItemKind) => [...new Set(items.filter((i) => i.kind === k).map((i) => i.ref))];
  const vocab = refs("vocab").map(Number).filter(Number.isInteger);
  for (let i = 0; i < vocab.length; i += 500) {
    for (const w of wordSummaries(db, vocab.slice(i, i + 500))) {
      out.set(`vocab:${w.id}`, { text: w.text, reading: w.reading ?? null, gloss: w.gloss, href: `/word/${w.id}` });
    }
  }
  const kanji = db.prepare(`SELECT data FROM kanji WHERE literal = ?`);
  for (const r of refs("kanji")) {
    const k = kanji.get(r) as { data: string } | undefined;
    out.set(`kanji:${r}`, { text: r, reading: null, gloss: k ? json<{ meanings: string[] }>(k.data).meanings.slice(0, 3).join(", ") : "", href: `/kanji/${encodeURIComponent(r)}` });
  }
  const grammar = db.prepare(`SELECT data FROM grammar_points WHERE id = ?`);
  for (const r of refs("grammar")) {
    const g = grammar.get(r) as { data: string } | undefined;
    const d = g ? json<{ pattern: string; meaning: string }>(g.data) : null;
    out.set(`grammar:${r}`, { text: d?.pattern ?? r, reading: null, gloss: d?.meaning ?? "", href: `/grammar/${encodeURIComponent(r)}` });
  }
  for (const r of refs("convo")) {
    const q = getConvo(db, r);
    out.set(`convo:${r}`, { text: q?.jp ?? r, reading: null, gloss: q?.en ?? "", href: `/convo?q=${encodeURIComponent(r)}` });
  }
  for (const r of refs("radical")) {
    const c = radicalCardContent(db, r);
    out.set(`radical:${r}`, { text: c?.form ?? r, reading: null, gloss: c?.name ?? "", href: `/radicals/${encodeURIComponent(r)}` });
  }
  for (const r of refs("kana")) out.set(`kana:${r}`, { text: r, reading: null, gloss: "", href: "/kana" });
  for (const r of refs("note")) {
    const c = noteContent(db, r);
    out.set(`note:${r}`, { text: noteLabel(c), reading: null, gloss: noteGloss(c), href: `/cards?edit=${noteIdOf(r)}` });
  }
  return out;
}
