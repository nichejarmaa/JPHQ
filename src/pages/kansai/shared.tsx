// Pieces shared by the Kansai-ben pages.
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { cx } from "../../components/ui.tsx";
import { VoiceCredit } from "../../components/VoiceNote.tsx";
import { speak } from "../../lib/speech.ts";

const TABS: [string, string][] = [
  ["/kansai", "Lessons"], ["/kansai/cards", "Cards"], ["/kansai/convert", "Convert it"], ["/kansai/talk", "Talk"], ["/kansai/guide", "Melody & manners"],
];
export function KansaiFrame({ title, right, children }: { title: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 md:px-6 py-4 md:py-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-3">
        <h1 className="text-xl font-semibold">{title}</h1>
        {right && <div className="text-sm text-ink-soft tabular-nums">{right}</div>}
      </div>
      <nav className="flex gap-1 mb-4 text-sm overflow-x-auto pb-1 [scrollbar-width:none]" aria-label="Kansai-ben">
        {TABS.map(([to, label]) => (
          <NavLink key={to} to={to} end={to === "/kansai"} className={({ isActive }) => cx("px-3 h-8 inline-flex items-center rounded-md border whitespace-nowrap",
            isActive ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:bg-paper")}>{label}</NavLink>
        ))}
      </nav>
      {children}
    </div>
  );
}

export function Play({ text, label = "Hear it", big }: { text: string; label?: string; big?: boolean }) {
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); speak(text); }} aria-label={`${label}: ${text}`} title={label}
      className={cx("shrink-0 inline-flex items-center justify-center rounded-full border border-line text-ink-soft hover:text-ink hover:bg-paper", big ? "size-10" : "size-8 text-xs")}>▶</button>
  );
}

// The voices only know Tokyo's melody, so say so wherever they speak.
export function KansaiVoiceNote({ className = "" }: { className?: string }) {
  return (
    <p className={`text-[11px] text-ink-faint ${className}`}>
      Synthetic voice <VoiceCredit />: good for the sounds, but it uses Tokyo's melody, not Osaka's. Copy the melody from real people.
    </p>
  );
}

export const HearTag = () => (
  <span className="inline-flex items-center rounded-full border border-line px-2 h-5 text-[11px] text-ink-soft whitespace-nowrap">understand only</span>
);
