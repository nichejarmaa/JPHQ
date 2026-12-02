// App updates from the public GitHub releases (electron-updater, GitHub provider; the feed comes from
// app-update.yml, which electron-builder writes from the "publish" config). Checks on start and every
// few hours, downloads in the background, installs when the app quits or when the user picks
// "Restart now". Release notes are never shown (releases carry none).
import { dialog } from "electron";
import electronUpdater from "electron-updater";

const { autoUpdater } = electronUpdater;
const EVERY = 4 * 60 * 60 * 1000;

export interface Updater {
  /** Version downloaded and waiting for a restart, if any. */
  readonly ready: string | null;
  check(manual?: boolean): void;
  restart(): void;
}

export function startUpdater(onChange: () => void): Updater {
  let ready: string | null = null;
  let manual = false;
  let prompted = false;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: (m: unknown) => console.log("[update]", m), warn: (m: unknown) => console.warn("[update]", m),
    error: (m: unknown) => console.error("[update]", m), debug: () => {} };

  autoUpdater.on("update-not-available", () => {
    if (manual) void dialog.showMessageBox({ type: "info", title: "Japanese HQ", message: "Japanese HQ is up to date.", buttons: ["OK"], noLink: true });
    manual = false;
  });
  autoUpdater.on("error", (e) => {
    if (manual) void dialog.showMessageBox({ type: "warning", title: "Japanese HQ", message: "Couldn't check for updates.", detail: String(e?.message ?? e), buttons: ["OK"], noLink: true });
    manual = false;
  });
  autoUpdater.on("update-downloaded", async (info) => {
    manual = false;
    ready = info.version;
    onChange();
    if (prompted) return;
    prompted = true;
    // Not modal to the main window: the learner can ignore it and keep studying.
    const { response } = await dialog.showMessageBox({
      type: "info", title: "Japanese HQ", message: "Update ready",
      detail: "Restart now, or later: it installs when you quit Japanese HQ.",
      buttons: ["Restart now", "Later"], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (response === 0) autoUpdater.quitAndInstall(true, true);
  });

  const check = (isManual = false) => {
    if (ready) {
      if (isManual) void dialog.showMessageBox({ type: "info", title: "Japanese HQ", message: "An update is ready. Restart Japanese HQ to install it.", buttons: ["OK"], noLink: true });
      return;
    }
    manual = isManual;
    autoUpdater.checkForUpdates().catch(() => { /* reported through "error" */ });
  };
  check();
  setInterval(check, EVERY).unref();

  return {
    get ready() { return ready; },
    check,
    restart: () => autoUpdater.quitAndInstall(true, true),
  };
}
