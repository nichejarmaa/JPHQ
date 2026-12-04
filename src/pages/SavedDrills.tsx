// Saved drills: drills you kept with "Save drill", to redo any time. Opening one starts it with the
// same setup (or, for a saved flash round, the very same items). Nothing here touches reviews.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, useApi } from "../lib/api.ts";
import { Button, ErrorNote, Loading, Page, Section } from "../components/ui.tsx";
import type { SavedDrill } from "../../server/savedDrills.ts";

const KIND: [RegExp, string][] = [
  [/^\/kana\/drill/, "Kana speed drill"], [/^\/kana\/words/, "Kana word reading"], [/^\/flash/, "Flash reading"],
  [/^\/basics\/particles/, "Particles"], [/^\/basics\/conjugation/, "Conjugation"], [/^\/basics\/numbers/, "Numbers & time"], [/^\/basics\/keigo/, "Keigo"],
];
const kindOf = (path: string) => KIND.find(([re]) => re.test(path))?.[1] ?? "Drill";

export function SavedDrills() {
  const { data, error, reload } = useApi<SavedDrill[]>("/drills");
  const navigate = useNavigate();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const open = (d: SavedDrill) => {
    void api(`/drills/${d.id}`, { method: "PATCH", body: { used: true } }).catch(() => {});
    navigate(d.path + (d.path.includes("?") ? "&" : "?") + "go=1");
  };
  const rename = async (d: SavedDrill) => {
    try { await api(`/drills/${d.id}`, { method: "PATCH", body: { name } }); setEditing(null); setErr(null); await reload(); }
    catch (e) { setErr((e as Error).message); }
  };
  const remove = async (d: SavedDrill) => {
    if (!confirm(`Delete the saved drill “${d.name}”? Your practice history stays.`)) return;
    try { await api(`/drills/${d.id}`, { method: "DELETE" }); await reload(); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <Page title={<>Saved drills <span className="jp text-ink-faint font-normal text-base">お気に入り</span></>}>
      <ErrorNote error={error ?? err} />
      {!data ? (!error && <Loading />) : !data.length ? (
        <Section title="Nothing saved yet">
          <p className="text-sm text-ink-soft">
            Set up a drill the way you like it and press <b className="font-medium text-ink">☆ Save drill</b>: the
            {" "}<Link to="/kana/drill" className="text-accent hover:underline">kana speed drill</Link>,{" "}
            <Link to="/kana/words" className="text-accent hover:underline">kana word reading</Link>,{" "}
            <Link to="/flash" className="text-accent hover:underline">flash reading</Link> (its exact items too) and the{" "}
            <Link to="/basics" className="text-accent hover:underline">Basics drills</Link>. It shows up here to redo any time, on every device you sync.
          </p>
        </Section>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((d) => (
            <li key={d.id} className="rounded-lg border border-line bg-panel p-4 flex flex-col gap-2">
              <div className="text-[11px] uppercase tracking-wide text-ink-faint">{kindOf(d.path)}{d.items ? ` · same ${d.items.length} item${d.items.length > 1 ? "s" : ""}` : ""}</div>
              {editing === d.id ? (
                <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void rename(d); }}>
                  <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Name"
                    className="h-8 flex-1 min-w-0 rounded-md border border-line bg-paper px-2 text-sm outline-none focus:border-ink-faint" />
                  <Button type="submit" className="h-8 text-xs">Save</Button>
                </form>
              ) : <p className="font-medium">{d.name}</p>}
              {d.desc && <p className="text-xs text-ink-soft">{d.desc}</p>}
              {d.items && <p lang="ja" className="jp text-sm text-ink-soft truncate">{d.items.slice(0, 12).map((x) => x.text).join("　")}</p>}
              <div className="mt-auto flex items-center gap-1.5 pt-1">
                <Button variant="primary" className="h-8 text-xs" onClick={() => open(d)}>Start</Button>
                <Button variant="ghost" className="h-8 text-xs" onClick={() => { setEditing(editing === d.id ? null : d.id); setName(d.name); }}>Rename</Button>
                <Button variant="ghost" className="h-8 text-xs ml-auto" onClick={() => void remove(d)}>Delete</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
