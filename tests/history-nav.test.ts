// Back and Forward (src/lib/historyNav.ts): what the buttons show, and the desktop window's keys and
// mouse side buttons.
import { describe, expect, it, vi } from "vitest";
import { keyStep, mouseStep, reachable, startDesktopNav } from "../src/lib/historyNav.ts";

const press = (type: string, props: object) => Object.assign(new Event(type, { cancelable: true }), props);
const key = (k: string, m: object = {}) => ({ key: k, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, ...m });

describe("back and forward", () => {
  it("are off when there is nowhere to go", () => {
    expect([[false, false], [true, false], [false, true], [true, true]].map(([canGoBack, canGoForward]) => reachable({ canGoBack, canGoForward }))).toEqual([0, 1, 2, 3]);
    expect(reachable(undefined)).toBe(3); // a browser that can't tell
  });

  it("know their keys and mouse buttons", () => {
    expect([keyStep(key("ArrowLeft")), keyStep(key("ArrowRight")), keyStep(key("ArrowUp"))]).toEqual([-1, 1, null]);
    for (const m of [{ altKey: false }, { ctrlKey: true }, { shiftKey: true }, { metaKey: true }]) expect(keyStep(key("ArrowLeft", m))).toBeNull();
    expect([0, 1, 2, 3, 4].map(mouseStep)).toEqual([null, null, null, -1, 1]);
  });

  it("take one step per press in the desktop window, and cancel the browser's own", () => {
    const t = new EventTarget(), go = vi.fn(), page = vi.fn();
    const stop = startDesktopNav(t, go, true);
    t.addEventListener("keydown", page);
    const events = [press("keydown", key("ArrowLeft")), press("mouseup", { button: 3 }), press("mouseup", { button: 4 })];
    events.forEach((e) => t.dispatchEvent(e));
    expect(go.mock.calls).toEqual([[-1], [-1], [1]]);
    expect(events.every((e) => e.defaultPrevented)).toBe(true);
    expect(page).not.toHaveBeenCalled();
    const plain = [press("keydown", key("ArrowLeft", { altKey: false })), press("mouseup", { button: 0 })];
    plain.forEach((e) => t.dispatchEvent(e));
    expect(plain.some((e) => e.defaultPrevented)).toBe(false);
    expect([go.mock.calls.length, page.mock.calls.length]).toEqual([3, 1]);
    stop();
    t.dispatchEvent(press("mouseup", { button: 3 }));
    expect(go).toHaveBeenCalledTimes(3);
  });

  it("leave a normal browser alone", () => {
    const t = new EventTarget(), go = vi.fn();
    startDesktopNav(t, go);
    const e = press("mouseup", { button: 3 });
    t.dispatchEvent(e);
    expect([go.mock.calls.length, e.defaultPrevented]).toEqual([0, false]);
  });
});
