// Real photos of the parts in the car lessons: small copies of Wikimedia Commons files, shipped with the
// app so they work offline. Their licences ask for the author, the licence and a note of changes, so
// every photo carries its own credit (content/exams/auto-photos.json).
import list from "../../../content/exams/auto-photos.json";
import { cx } from "../../components/ui.tsx";

export interface Photo {
  file: string; // content/exams/photos/<file>
  w: number; h: number;
  lesson: string; part: number; // the part's number in the lesson, as in the drawing
  alt: string;
  note?: string; // what to look at, when the photo shows more than the part
  title: string; author: string; licence: string; licenceUrl?: string; page: string;
}
export const PHOTOS = list as Photo[];
const URLS = import.meta.glob<string>("../../../content/exams/photos/*.webp", { eager: true, query: "?url&no-inline", import: "default" });
const src = (file: string) => URLS[`../../../content/exams/photos/${file}`];
export const photoOf = (lesson: string, part: number) => PHOTOS.find((p) => p.lesson === lesson && p.part === part);

export function PhotoView({ p, className }: { p: Photo; className?: string }) {
  return (
    <figure className={cx("space-y-1", className)}>
      <img src={src(p.file)} width={p.w} height={p.h} alt={p.alt} loading="lazy" decoding="async" className="w-full h-auto rounded-md border border-line bg-white" />
      <figcaption className="text-[11px] leading-snug text-ink-faint">
        {p.note && <span className="block text-xs text-ink-soft">{p.note}</span>}
        Photo: <a href={p.page} target="_blank" rel="noreferrer" title={p.title} className="hover:underline break-words">{p.author}</a>
        {", "}{p.licenceUrl ? <a href={p.licenceUrl} target="_blank" rel="noreferrer" className="hover:underline whitespace-nowrap">{p.licence}</a> : p.licence}
      </figcaption>
    </figure>
  );
}
export const PhotoNote = ({ lesson }: { lesson: string }) => PHOTOS.some((p) => p.lesson === lesson) ? <p className="text-xs text-ink-faint">Photos from Wikimedia Commons, made smaller and sometimes cropped. The parts in your car can look different.</p> : null;
