// Study reminders: "time to study" notifications at a time you pick, on the days you pick. A
// per-device choice (stored here, not synced): you may want them on the phone only.
//
// The phone app hands the next week of reminders to Android (src/mobile/reminders.ts), so they
// arrive even when the app is closed. The desktop app and the browser check once a minute while
// the app runs; the desktop app stays in the tray for that while reminders are on.
import { api } from "./api.ts";

export interface ReminderSettings {
  on: boolean;
  time: string;          // "HH:MM", local time
  days: number[];        // 0 = Sunday … 6 = Saturday
  skipIfStudied: boolean; // no reminder on a day you already reviewed
  onlyIfDue: boolean;    // no reminder when nothing is due and no new words are waiting
}
export const DEFAULT_REMINDERS: ReminderSettings = { on: false, time: "19:00", days: [0, 1, 2, 3, 4, 5, 6], skipIfStudied: true, onlyIfDue: false };

const KEY = "jhq.reminders";
export function loadReminders(): ReminderSettings {
  try { return { ...DEFAULT_REMINDERS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULT_REMINDERS; }
}

export interface Reminder { id: number; at: Date; title: string; body: string }
export interface ReminderHost {
  /** "native": delivered by the OS even when the app is closed; "page": only while the app runs. */
  kind: "native" | "page";
  permission(): Promise<NotificationPermission | "unsupported">;
  request(): Promise<boolean>;
  /** Replaces every scheduled reminder with `list`. */
  schedule(list: Reminder[]): Promise<void>;
}

// The next `count` reminder times after `now` (at most two weeks ahead).
export function nextTimes(r: Pick<ReminderSettings, "time" | "days">, now = new Date(), count = 7): Date[] {
  const [h, m] = r.time.split(":").map(Number);
  const out: Date[] = [];
  for (let d = 0; d < 15 && out.length < count; d++) {
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h, m);
    if (t > now && r.days.includes(t.getDay())) out.push(t);
  }
  return out;
}

export interface Counts { studiedToday: boolean; newAvailable: number; at: { at: number; due: number }[] }

// The reminder's text, or null when this occurrence should be skipped.
export function reminderText(r: ReminderSettings, due: number, newAvailable: number, skipToday: boolean) {
  if (skipToday) return null;
  if (r.onlyIfDue && due === 0 && newAvailable === 0) return null;
  const body = due > 0
    ? `${due} review${due === 1 ? "" : "s"} due${newAvailable > 0 ? ` · ${newAvailable} new waiting` : ""}.`
    : newAvailable > 0 ? `No reviews due. ${newAvailable} new item${newAvailable === 1 ? "" : "s"} waiting.` : "Nothing due: a good time for reading or listening.";
  return { title: "Time for Japanese", body };
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

// ---- Page host: desktop app and browser ----

interface DesktopBridge { showWindow(): void; keepRunning(on: boolean): void; startAtLogin(on?: boolean): Promise<boolean>; openNotepad?(): void }
export const desktop = (globalThis as { jhqDesktop?: DesktopBridge }).jhqDesktop ?? null;

let pageList: Reminder[] = [];
const pageHost: ReminderHost = {
  kind: "page",
  permission: async () => ("Notification" in globalThis ? Notification.permission : "unsupported"),
  request: async () => "Notification" in globalThis && (await Notification.requestPermission()) === "granted",
  schedule: async (list) => { pageList = list; },
};

// Fires a due page reminder, with the counts as they are now rather than when it was scheduled.
async function firePageReminders(now = new Date()) {
  const due = pageList.filter((x) => x.at <= now);
  if (!due.length) return;
  pageList = pageList.filter((x) => x.at > now);
  const r = loadReminders();
  if (!r.on || Notification.permission !== "granted") return;
  try {
    const c = await api<Counts>(`/reminders?at=${now.getTime()}`);
    const text = reminderText(r, c.at[0]?.due ?? 0, c.newAvailable, r.skipIfStudied && c.studiedToday);
    if (!text) return;
    const n = new Notification(text.title, { body: text.body, icon: "/icon.svg", tag: "jhq-reminder" });
    n.onclick = () => { desktop?.showWindow(); window.focus(); history.pushState(null, "", "/review"); dispatchEvent(new PopStateEvent("popstate")); };
  } catch { /* server unreachable: skip this one */ }
}

let host: ReminderHost = pageHost;
export function setReminderHost(h: ReminderHost) { host = h; }
export const reminderHost = () => host;

// Works out the next week of reminders and hands them to the host. Called at start, when the app
// comes back to the foreground, every half hour, and when the settings change.
export async function rescheduleReminders(now = new Date()) {
  const r = loadReminders();
  desktop?.keepRunning(r.on);
  if (!r.on) return host.schedule([]);
  const times = nextTimes(r, now, host.kind === "native" ? 7 : 2);
  let c: Counts;
  try { c = await api<Counts>(`/reminders?at=${times.map((t) => t.getTime()).join(",")}`); } catch { return; }
  const list: Reminder[] = [];
  times.forEach((at, i) => {
    const text = reminderText(r, c.at[i]?.due ?? 0, c.newAvailable, r.skipIfStudied && c.studiedToday && sameDay(at, now));
    if (text) list.push({ id: 7001 + i, at, ...text });
  });
  await host.schedule(list);
}

export function saveReminders(r: ReminderSettings) {
  localStorage.setItem(KEY, JSON.stringify(r));
  return rescheduleReminders();
}

export function startReminders() {
  void rescheduleReminders();
  const tick = setInterval(() => { if (host.kind === "page") void firePageReminders(); }, 60_000);
  const every = setInterval(() => void rescheduleReminders(), 30 * 60_000);
  const visible = () => { if (document.visibilityState === "visible") void rescheduleReminders(); };
  document.addEventListener("visibilitychange", visible);
  return () => { clearInterval(tick); clearInterval(every); document.removeEventListener("visibilitychange", visible); };
}
