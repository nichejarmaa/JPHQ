// Moving on after a wrong answer in the typed drills (kana speed drill, Flash reading): a big
// Continue button, and the card itself can be tapped. Neither takes focus from the answer box, so
// on a phone the keyboard stays open and its own Enter key continues too.
import type { ReactNode } from "react";
import { cx } from "./ui.tsx";

// A physical keyboard is likely when the main pointer is a mouse or trackpad.
export const hasKeyboard = () => typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches;

/** A key hint (Enter, Space) shown only where there is a keyboard to press it on. */
export function Key({ children, className }: { children: ReactNode; className?: string }) {
  return hasKeyboard() ? <kbd className={className}>{children}</kbd> : null;
}

// Tapping must not blur the answer box (that would close the phone's keyboard).
const keepFocus = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();

// quiet: the Check button before answering (Enter does the same on a keyboard).
export function ContinueButton({ onClick, label = "Continue", quiet, disabled, className }: {
  onClick: () => void; label?: string; quiet?: boolean; disabled?: boolean; className?: string;
}) {
  return (
    <button type="button" onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={onClick} disabled={disabled}
      className={cx("w-full max-w-xs h-12 rounded-md font-medium disabled:opacity-40",
        quiet ? "border border-line bg-panel text-ink-soft" : "bg-accent text-white hover:brightness-110", className)}>
      {label} <Key className={cx("ml-2", !quiet && "!text-white/70 !border-white/30")}>Enter</Key>
    </button>
  );
}

/** Wraps the card and feedback: while `active`, a tap anywhere on it continues. */
export function TapToContinue({ active, onContinue, children, className }: { active: boolean; onContinue: () => void; children: ReactNode; className?: string }) {
  return (
    <div className={cx(className, active && "cursor-pointer")} onPointerDown={active ? keepFocus : undefined}
      onClick={active ? onContinue : undefined} role={active ? "button" : undefined} aria-label={active ? "Continue" : undefined}>
      {children}
    </div>
  );
}
