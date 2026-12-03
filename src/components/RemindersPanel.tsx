import { useEffect, useState } from "react";
import { Button, Section, cx } from "./ui.tsx";
import { desktop, loadReminders, nextTimes, reminderHost, saveReminders, type ReminderSettings } from "../lib/reminders.ts";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Settings → study reminders on this device.
export function RemindersPanel() {
  const host = reminderHost();
  const [r, setR] = useState<ReminderSettings>(loadReminders);
  const [perm, setPerm] = useState<string>("default");
  const [atLogin, setAtLogin] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void host.permission().then(setPerm); void desktop?.startAtLogin().then(setAtLogin); }, [host]);

  const update = async (patch: Partial<ReminderSettings>) => {
    const next = { ...r, ...patch };
    setError(null);
    if (patch.on && perm !== "granted") {
      const ok = await host.request();
      setPerm(ok ? "granted" : await host.permission());
      if (!ok) { setError("Notifications are blocked for Japanese HQ. Allow them in the system settings, then turn reminders on again."); return; }
    }
    setR(next);
    await saveReminders(next).catch((e) => setError((e as Error).message));
  };
  const toggleDay = (d: number) => void update({ days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d].sort() });
  const next = r.on ? nextTimes(r, new Date(), 1)[0] : null;

  return (
    <Section title="Study reminders">
      <div className="space-y-3 text-sm">
        <p className="text-ink-soft">
          A notification at the time you choose, saying how many reviews are due. Set on this device only.
          {host.kind === "native"
            ? " Android delivers it even when the app is closed."
            : desktop
              ? " The desktop app stays in the tray while reminders are on so it can send them."
              : " In a browser it only arrives while a Japanese HQ tab is open; the desktop and phone apps don't have that limit."}
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={r.on} onChange={(e) => void update({ on: e.target.checked })} />
          <span>Remind me to study</span>
        </label>
        <div className={cx("space-y-3", !r.on && "opacity-50 pointer-events-none")} aria-disabled={!r.on}>
          <label className="flex items-center gap-2">
            At
            <input type="time" value={r.time} onChange={(e) => e.target.value && void update({ time: e.target.value })}
              className="h-8 rounded-md border border-line bg-panel px-2" />
          </label>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Days">
            {DAYS.map((d, i) => (
              <button key={d} type="button" onClick={() => toggleDay(i)} aria-pressed={r.days.includes(i)}
                className={cx("px-2.5 h-7 rounded-full text-xs border", r.days.includes(i) ? "border-ink bg-ink text-paper" : "border-line text-ink-soft")}>
                {d}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={r.skipIfStudied} onChange={(e) => void update({ skipIfStudied: e.target.checked })} />
            <span>Skip the day's reminder if I've already reviewed that day</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={r.onlyIfDue} onChange={(e) => void update({ onlyIfDue: e.target.checked })} />
            <span>Only when reviews are due or new words are waiting</span>
          </label>
          {desktop && atLogin !== null && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={atLogin} onChange={(e) => void desktop?.startAtLogin(e.target.checked).then(setAtLogin)} />
              <span>Start Japanese HQ in the tray when I sign in to Windows (so reminders still come after a restart)</span>
            </label>
          )}
        </div>
        {next && <p className="text-xs text-ink-soft">Next reminder: {next.toLocaleString(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit" })}.</p>}
        {perm === "denied" && <p className="text-xs text-accent">Notifications are blocked for this app in the system settings.</p>}
        {error && <p className="text-xs text-accent">{error}</p>}
        {r.on && perm === "granted" && host.kind === "page" && (
          <Button onClick={() => new Notification("Time for Japanese", { body: "This is what a reminder looks like.", icon: "/icon.svg" })}>Send a test notification</Button>
        )}
      </div>
    </Section>
  );
}
