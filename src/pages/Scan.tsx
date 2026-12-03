// Scan text: Japanese OCR of a picture, a photo or a pasted screenshot, entirely on this device
// (tesseract.js, src/lib/ocr.ts). Lazy-loaded with the OCR engine, so neither is in the main bundle.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api.ts";
import { recognize, stopOcr, type Direction, type OcrProgress } from "../lib/ocr.ts";
import { joinWrappedLines } from "../lib/ocrText.ts";
import { Button, Page, Section, cx } from "../components/ui.tsx";

interface Rect { x: number; y: number; w: number; h: number } // fractions of the image, 0..1

const STATUS: Record<string, string> = {
  "loading tesseract core": "Loading the OCR engine",
  "initializing tesseract": "Starting the OCR engine",
  "loading language traineddata": "Loading the Japanese model",
  "initializing api": "Loading the Japanese model",
  "recognizing text": "Reading the text",
};

export function Scan() {
  const nav = useNavigate();
  const [image, setImage] = useState<{ url: string; name: string } | null>(null);
  const [direction, setDirection] = useState<Direction>("horizontal");
  const [sel, setSel] = useState<Rect | null>(null);
  const [busy, setBusy] = useState<OcrProgress | null>(null);
  const [result, setResult] = useState<{ text: string; confidence: number } | null>(null);
  const [note, setNote] = useState<React.ReactNode>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const output = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  const load = useCallback((file: Blob | undefined, name: string) => {
    if (!file?.type.startsWith("image/")) { setError("That isn't an image."); return; }
    setImage({ url: URL.createObjectURL(file), name }); // the old URL is revoked by the effect below
    setSel(null); setError(null); setNote(null);
  }, []);

  // Paste anywhere on the page: Win+Shift+S (or Print Screen), then Ctrl+V. Text pastes are left alone.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      load(file, "Pasted image");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [load]);
  // The worker holds the model in memory; free it when leaving the page.
  useEffect(() => () => void stopOcr(), []);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

  const scan = async (region: Rect | null) => {
    const img = imgRef.current;
    if (!img || busy) return;
    setBusy({ status: "loading tesseract core", progress: 0 }); setError(null); setNote(null);
    // On a phone the text panel sits below the image: bring it into view.
    output.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    try {
      setResult(await recognize(crop(img, region), direction, setBusy));
    } catch (e) {
      setError(`OCR failed: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  // Drag a box over the image to read just that part; a plain tap clears it.
  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const down = (e: React.PointerEvent) => {
    if (busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = at(e);
    setSel(null);
  };
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const p = at(e), s = drag.current;
    setSel({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const up = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const p = at(e), s = drag.current;
    drag.current = null;
    const r = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) };
    const box = e.currentTarget.getBoundingClientRect();
    if (r.w * box.width < 12 || r.h * box.height < 12) { setSel(null); return; }
    setSel(r);
    void scan(r);
  };

  const text = result?.text.trim() ?? "";
  const toReader = async () => {
    const title = text.replace(/\s+/g, " ").slice(0, 24);
    const { id } = await api<{ id: number }>("/reader/texts", { body: { title, body: text, source: "Scanned image", source_url: null } });
    nav(`/reader/${id}`);
  };
  const toInbox = async () => {
    await api("/inbox", { body: { text, source: "Scan text" } });
    setNote(<>Sent to the <Link to="/inbox" className="underline">lookup inbox</Link>.</>);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setNote("Copied."); return; } catch { /* no clipboard permission */ }
    // Older route that works where the Clipboard API is refused (some WebViews, embedded browsers).
    area.current?.select();
    setNote(document.execCommand("copy") ? "Copied." : "Couldn't copy here: the text is selected, copy it with your keyboard or menu.");
  };
  const run = (f: () => Promise<void>) => () => f().catch((e) => setError((e as Error).message));

  // Phones and tablets (a touch-screen laptop still has a mouse as its main pointer).
  const touch = matchMedia("(pointer: coarse)").matches;
  const fileInput = (ref: React.RefObject<HTMLInputElement | null>, capture?: boolean) => (
    <input ref={ref} type="file" accept="image/*" capture={capture ? "environment" : undefined} hidden
      onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f, f.name || "Photo"); e.target.value = ""; }} />
  );

  return (
    <Page title="Scan text" actions={<>
      <Button onClick={() => pick.current?.click()}>Choose image</Button>
      {touch && <Button onClick={() => camera.current?.click()}>Take photo</Button>}
    </>}>
      {fileInput(pick)}{fileInput(camera, true)}
      <div className="space-y-4"
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
        onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; load(f, f?.name ?? "Dropped image"); }}>
        <p className="text-sm text-ink-soft max-w-2xl">
          Recognise Japanese text in a picture, on this device: nothing is uploaded.{" "}
          {touch ? "Choose an image or take a photo." : "Choose an image, paste a screenshot (Win+Shift+S, then Ctrl+V), or drop an image here."}{" "}
          Drag a box over the image to read just that part.
        </p>
        {error && <p className="text-sm rounded-md border border-accent/40 bg-accent-soft px-3 py-2" role="alert">{error}</p>}

        <div className="grid gap-4 lg:grid-cols-2 items-start">
          <Section title="Image" right={
            <div role="group" aria-label="Text direction" className="inline-flex rounded-md border border-line bg-panel p-0.5">
              {([["horizontal", "Horizontal 横"], ["vertical", "Vertical 縦"]] as const).map(([v, l]) => (
                <button key={v} onClick={() => setDirection(v)} aria-pressed={direction === v}
                  className={cx("px-2.5 h-7 rounded text-sm", direction === v ? "bg-paper font-medium" : "text-ink-soft hover:bg-paper")}>{l}</button>
              ))}
            </div>
          }>
            {!image ? (
              <button onClick={() => pick.current?.click()}
                className={cx("w-full rounded-md border-2 border-dashed px-4 py-12 text-sm text-ink-soft", dragging ? "border-accent bg-accent-soft" : "border-line hover:border-ink-faint")}>
                {touch ? "Tap to choose an image." : "Drop an image here, paste a screenshot, or click to choose one."}
              </button>
            ) : (
              <div className="space-y-3">
                <div className={cx("relative inline-block max-w-full select-none touch-none cursor-crosshair", dragging && "outline-2 outline-accent")}
                  onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}>
                  <img ref={imgRef} src={image.url} alt={image.name} draggable={false} className="block max-w-full max-h-[70vh] w-auto h-auto rounded" />
                  {sel && (
                    <div className="absolute border-2 border-accent bg-accent/10 pointer-events-none"
                      style={{ left: `${sel.x * 100}%`, top: `${sel.y * 100}%`, width: `${sel.w * 100}%`, height: `${sel.h * 100}%` }} />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" disabled={!!busy} onClick={() => void scan(sel)}>{sel ? "Scan selection" : "Scan whole image"}</Button>
                  {sel && <Button variant="ghost" disabled={!!busy} onClick={() => setSel(null)}>Clear selection</Button>}
                  <span className="text-xs text-ink-faint truncate">{image.name}</span>
                </div>
              </div>
            )}
          </Section>

          <div ref={output} className="scroll-mt-4">
            <Section title="Recognised text" right={result && !busy ? <span className="text-xs text-ink-faint">confidence {result.confidence}%</span> : undefined}>
              {busy ? (
                <div role="status" className="space-y-2 py-4">
                  <p className="text-sm text-ink-soft">{STATUS[busy.status] ?? busy.status}… {Math.round(busy.progress * 100)}%</p>
                  <div className="h-1 rounded bg-line overflow-hidden"><div className="h-full bg-m-young transition-[width]" style={{ width: `${busy.progress * 100}%` }} /></div>
                </div>
              ) : !result ? (
                <p className="text-sm text-ink-faint py-4">The text appears here, ready to correct before you use it.</p>
              ) : (
                <div className="space-y-3">
                  <textarea ref={area} lang="ja" value={result.text} onChange={(e) => setResult({ ...result, text: e.target.value })} rows={8} aria-label="Recognised text"
                    placeholder="No text found. Try a box around the text, the other direction, or a sharper image."
                    className="jp w-full rounded-md border border-line bg-panel px-3 py-2 text-[17px] leading-relaxed outline-none focus:border-ink-faint" />
                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" disabled={!text} onClick={run(toReader)}>Open in reader</Button>
                    <Button disabled={!text} onClick={run(toInbox)}>Send to inbox</Button>
                    <Button disabled={!text} onClick={run(copy)}>Copy</Button>
                    <Button variant="ghost" disabled={!text} onClick={() => setResult({ ...result, text: joinWrappedLines(result.text) })}
                      title="Join lines the image wrapped in the middle of a sentence">Join lines</Button>
                  </div>
                  {result.confidence < 50 && text && (
                    <p className="text-xs text-m-learning">Low confidence: try the other text direction, or drag a box around just the text.</p>
                  )}
                  {note && <p className="text-sm rounded-md bg-m-young/15 px-3 py-2" role="status">{note}</p>}
                </div>
              )}
            </Section>
          </div>
        </div>

        <p className="text-xs text-ink-faint max-w-2xl">
          OCR here uses Tesseract (jpn and jpn_vert models), which works best on clean printed text: book pages, signs,
          screenshots. It is weaker than manga-ocr / owocr on stylised fonts, handwriting and manga, so check the result.
          On the PC, owocr through the lookup inbox bridge (see Dictionaries) is still available for those.
        </p>
      </div>
    </Page>
  );
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

// The chosen part of the image at a size tesseract reads well: small crops are enlarged (it wants
// characters a few dozen pixels tall), very large photos are reduced to keep the phone quick.
function crop(img: HTMLImageElement, r: Rect | null) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const sx = (r?.x ?? 0) * W, sy = (r?.y ?? 0) * H, sw = (r?.w ?? 1) * W, sh = (r?.h ?? 1) * H;
  const scale = Math.min(3, 2000 / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; // transparent screenshots: dark text on white, not on black
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}
