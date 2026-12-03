// Phone app: study reminders as Android notifications, scheduled a week ahead so they arrive while
// the app is closed (src/lib/reminders.ts decides when and what they say).
import { LocalNotifications } from "@capacitor/local-notifications";
import type { ReminderHost } from "../lib/reminders.ts";

const IDS = Array.from({ length: 14 }, (_, i) => ({ id: 7001 + i }));

export function nativeReminderHost(): ReminderHost {
  // Tapping a reminder opens the review queue.
  void LocalNotifications.addListener("localNotificationActionPerformed", () => {
    history.pushState(null, "", "/review");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  return {
    kind: "native",
    permission: async () => {
      const p = (await LocalNotifications.checkPermissions()).display;
      return p === "granted" ? "granted" : p === "denied" ? "denied" : "default";
    },
    request: async () => (await LocalNotifications.requestPermissions()).display === "granted",
    async schedule(list) {
      await LocalNotifications.cancel({ notifications: IDS }).catch(() => {});
      if (!list.length) return;
      await LocalNotifications.schedule({
        notifications: list.map((r) => ({ id: r.id, title: r.title, body: r.body, schedule: { at: r.at, allowWhileIdle: true } })),
      });
    },
  };
}
