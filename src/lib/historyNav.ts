// Back and Forward through the pages you've opened. The buttons are in the sidebar (components/Nav.tsx).
// A normal browser already does Alt+Left/Right and the mouse's side buttons itself; the desktop
// window has no browser around it, so startDesktopNav() does them there and only there.
import { useSyncExternalStore } from "react";
import { desktop } from "./reminders.ts";

// The browser's own record of where it can go (Navigation API): right after a reload, and after a
// new page has replaced the ones ahead. Missing in old browsers, which then keep both buttons on.
interface Navigation extends EventTarget { canGoBack: boolean; canGoForward: boolean }
const navigation = (globalThis as { navigation?: Navigation }).navigation;

export type Step = -1 | 1;
export const goStep = (step: Step) => { if (step < 0) history.back(); else history.forward(); };

const BACK = 1, FORWARD = 2;
export const reachable = (n: Pick<Navigation, "canGoBack" | "canGoForward"> | undefined) =>
  (n ? (n.canGoBack ? BACK : 0) | (n.canGoForward ? FORWARD : 0) : BACK | FORWARD);
function subscribe(changed: () => void) {
  navigation?.addEventListener("currententrychange", changed);
  return () => navigation?.removeEventListener("currententrychange", changed);
}
export function useReachable() {
  const now = useSyncExternalStore(subscribe, () => reachable(navigation));
  return { back: !!(now & BACK), forward: !!(now & FORWARD) };
}

/** The step a key press asks for: Alt+Left or Alt+Right with no other modifier. */
export function keyStep(e: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">): Step | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  return e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : null;
}
/** The step a mouse button asks for: 3 and 4 are the side buttons. */
export const mouseStep = (button: number): Step | null => (button === 3 ? -1 : button === 4 ? 1 : null);

/** Keys and side buttons in the desktop app. Chromium may also act on the side buttons there;
 *  cancelling the event stops that, so one press is always one step. */
export function startDesktopNav(target: EventTarget = window, go = goStep, on = !!desktop) {
  if (!on) return () => {};
  const take = (e: Event, step: Step | null) => {
    if (!step) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // pages use the arrow keys too (tests, the reader)
    go(step);
  };
  const key = (e: Event) => take(e, keyStep(e as KeyboardEvent));
  const mouse = (e: Event) => take(e, mouseStep((e as MouseEvent).button));
  const first = { capture: true };
  target.addEventListener("keydown", key, first);
  target.addEventListener("mouseup", mouse, first);
  return () => { target.removeEventListener("keydown", key, first); target.removeEventListener("mouseup", mouse, first); };
}
