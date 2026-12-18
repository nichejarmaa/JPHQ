// Japanese HQ desktop app (Electron main process). Runs the same server as `npm start`, in-process on
// 127.0.0.1, with the learner's data in the per-user app data folder, and shows it in a window.
// See docs/DESKTOP.md.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, shell, Tray } from "electron";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { downloadReference, findReferenceRelease, isNewer, localReferenceInfo, RELEASES_API } from "./reference.ts";
import { startUpdater, type Updater } from "./updater.ts";

type ServerModule = typeof import("./server-entry.ts");
type Running = Awaited<ReturnType<ServerModule["startServer"]>>;

const HERE = import.meta.dirname; // build/desktop (bundles, preload, setup page, icons)
const DEFAULT_PORT = 47821;       // a stable port keeps the page's origin (and its localStorage) the same across starts

app.setName("Japanese HQ");
app.setAppUserModelId("com.jphq.app");
// JHQ_DESKTOP_DATA_DIR: run against another folder (development, testing with a copy of real data).
const DATA_DIR = process.env.JHQ_DESKTOP_DATA_DIR ?? join(app.getPath("appData"), "Japanese HQ");
app.setPath("userData", DATA_DIR);
mkdirSync(DATA_DIR, { recursive: true });
process.env.JHQ_DATA_DIR = DATA_DIR; // backups/, media/ and vault/ follow it (read when the server module loads)

// ---------- Log file (a packaged app has no console) ----------
const LOG = join(DATA_DIR, "desktop.log");
try { if (statSync(LOG).size > 1_000_000) renameSync(LOG, `${LOG}.old`); } catch { /* no log yet */ }
for (const level of ["log", "warn", "error"] as const) {
  const orig = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    orig(...args);
    try { appendFileSync(LOG, `${new Date().toISOString()} ${level} ${args.map((a) => (a instanceof Error ? a.stack : typeof a === "string" ? a : JSON.stringify(a))).join(" ")}\n`); } catch { /* ignore */ }
  };
}

// ---------- Small persisted state: port and window bounds ----------
interface DesktopState { port?: number; bounds?: Electron.Rectangle; maximized?: boolean; notepadBounds?: Electron.Rectangle }
const STATE = join(DATA_DIR, "desktop.json");
const readState = (): DesktopState => { try { return JSON.parse(readFileSync(STATE, "utf8")); } catch { return {}; } };
const saveState = (patch: DesktopState) => { try { writeFileSync(STATE, JSON.stringify({ ...readState(), ...patch })); } catch { /* ignore */ } };

let win: BrowserWindow | null = null;
let notepad: BrowserWindow | null = null;
let tray: Tray | null = null;
let running: Running | null = null;
let server: ServerModule | null = null;
let updater: Updater | null = null;
let quitting = false;
let referenceNote: string | null = null;
// Study reminders are on (src/lib/reminders.ts): closing the window keeps the app in the tray.
let keepRunning = false;
let toldTray = false;
// Started with Windows for reminders: open in the tray, no window.
const startHidden = process.argv.includes("--hidden");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow());
  app.whenReady().then(main).catch((e) => {
    console.error(e);
    dialog.showErrorBox("Japanese HQ couldn't start", String((e as Error)?.message ?? e));
    app.exit(1);
  });
}

async function main() {
  Menu.setApplicationMenu(null);
  server = (await import(pathToFileURL(join(HERE, "server.mjs")).href)) as ServerModule;

  // JHQ_REF_DB (development): use that reference.db as is; no download, no update check.
  const devReference = process.env.JHQ_REF_DB;
  const refPath = devReference ?? join(DATA_DIR, "reference.db");
  if (!devReference) {
    const ok = await ensureReference(refPath);
    if (!ok) return app.quit();
  }

  running = await listen();
  createWindow(running.url, startHidden);
  createTray();
  ipcMain.on("show-window", showWindow);
  ipcMain.on("open-notepad", openNotepad);
  ipcMain.on("keep-running", (_e, on: boolean) => { keepRunning = on; });
  ipcMain.handle("start-at-login", (_e, on?: boolean) => {
    if (typeof on === "boolean" && app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: ["--hidden"] });
    return app.getLoginItemSettings({ args: ["--hidden"] }).openAtLogin;
  });
  if (app.isPackaged && process.env.JHQ_NO_UPDATES !== "1") updater = startUpdater(refreshTray);
  if (!devReference) void backgroundReferenceUpdate(refPath);
}

async function listen(): Promise<Running> {
  const opts = {
    dataDir: DATA_DIR,
    host: "127.0.0.1",
    distDir: join(app.getAppPath(), "dist"),
    // Packaged: kuromoji's dictionary ships as a plain folder in resources/.
    dictDir: app.isPackaged ? join(process.resourcesPath, "kuromoji-dict") : join(app.getAppPath(), "node_modules", "kuromoji", "dict"),
    // VOICEVOX's engine, started hidden when the VOICEVOX voice is chosen and it isn't running.
    voicevoxAutostart: process.platform === "win32",
  };
  const preferred = readState().port ?? DEFAULT_PORT;
  try {
    return await server!.startServer({ ...opts, port: preferred });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
    const r = await server!.startServer({ ...opts, port: 0 });
    saveState({ port: r.port });
    return r;
  }
}

// ---------- Reference data ----------

const fetchFn = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => net.fetch(url, init);
const releasesApi = process.env.JHQ_RELEASES_API ?? RELEASES_API;

/** Makes sure a usable reference.db (or a verified reference.db.new) exists, downloading it with a progress window if not. */
async function ensureReference(refPath: string): Promise<boolean> {
  const pending = existsSync(`${refPath}.new`);
  const info = localReferenceInfo(pending ? `${refPath}.new` : refPath);
  const want = server!.REFERENCE_SCHEMA_VERSION;
  if (info && (info.schemaVersion == null || info.schemaVersion === want)) return true;

  const setup = new BrowserWindow({
    width: 460, height: 190, useContentSize: true, resizable: false, maximizable: false, minimizable: true, fullscreenable: false,
    title: "Japanese HQ", icon: join(HERE, "icon.png"), backgroundColor: "#1b1a18", show: false,
    webPreferences: { preload: join(HERE, "preload.cjs"), contextIsolation: true, sandbox: true },
  });
  setup.once("ready-to-show", () => setup.show());
  await setup.loadFile(join(HERE, "setup.html"));
  const send = (s: object) => { if (!setup.isDestroyed()) setup.webContents.send("setup-state", s); };

  try {
    for (;;) {
      try {
        send({ phase: "checking" });
        const rel = await findReferenceRelease(want, fetchFn, releasesApi);
        if (!rel) throw new Error("No dictionary data for this version of Japanese HQ has been published yet. Try again later, or check for an app update.");
        await downloadReference(rel, refPath, { fetchFn, onProgress: (p) => send({ phase: "downloading", ...p }) });
        send({ phase: "starting" });
        return true;
      } catch (e) {
        console.error("reference download failed:", e);
        const msg = (e as Error).message ?? String(e);
        const offline = /fetch failed|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_CONNECTION/i.test(msg);
        send({
          phase: "error",
          message: offline
            ? "Japanese HQ needs to download its dictionary data once and couldn't reach GitHub. Check your internet connection and try again."
            : msg,
        });
        const choice = await new Promise<"retry" | "quit">((resolve) => {
          const retry = () => done("retry");
          const quit = () => done("quit");
          const done = (c: "retry" | "quit") => {
            ipcMain.off("setup-retry", retry); ipcMain.off("setup-quit", quit); setup.off("closed", quit);
            resolve(c);
          };
          ipcMain.on("setup-retry", retry);
          ipcMain.on("setup-quit", quit);
          setup.on("closed", quit);
        });
        if (choice === "quit") return false;
      }
    }
  } finally {
    if (!setup.isDestroyed()) setup.destroy();
  }
}

/** If a newer reference file is published, fetch it quietly; openDb swaps it in at the next start. */
async function backgroundReferenceUpdate(refPath: string) {
  try {
    if (existsSync(`${refPath}.new`)) return; // one is already waiting for a restart
    const local = localReferenceInfo(refPath);
    const rel = await findReferenceRelease(server!.REFERENCE_SCHEMA_VERSION, fetchFn, releasesApi);
    if (!rel || !isNewer(rel.manifest.builtAt, local?.builtAt ?? null)) return;
    console.log(`reference: downloading ${rel.tag} (${rel.manifest.builtAt}) in the background`);
    await downloadReference(rel, refPath, { fetchFn });
    referenceNote = "Dictionary update downloaded: applies at the next start";
    refreshTray();
  } catch (e) {
    console.warn("reference update check failed:", (e as Error).message ?? e);
  }
}

// ---------- Window and tray ----------

function createWindow(url: string, hidden = false) {
  const state = readState();
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 420, minHeight: 500, ...state.bounds,
    title: "Japanese HQ", icon: join(HERE, "icon.png"), backgroundColor: "#1b1a18", show: false,
    webPreferences: { preload: join(HERE, "app-preload.cjs"), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  if (state.maximized && !hidden) win.maximize();
  if (!hidden) win.once("ready-to-show", () => win?.show());

  // Links to other sites open in the browser, never inside the app window.
  const own = (u: string) => u.startsWith(`${url}/`) || u === url;
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    if (/^https?:/.test(u) && !own(u)) void shell.openExternal(u);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, u) => {
    if (!own(u)) { e.preventDefault(); if (/^https?:/.test(u)) void shell.openExternal(u); }
  });
  if (!app.isPackaged) {
    win.webContents.on("before-input-event", (_e, input) => {
      if (input.type === "keyDown" && input.control && input.shift && input.key.toUpperCase() === "I") win?.webContents.toggleDevTools();
    });
  }

  // Closing the window quits, except while a study session timer is running or study reminders are
  // on: then the app keeps running in the tray (Quit from the tray ends it).
  win.on("close", (e) => {
    if (!win) return;
    saveState({ bounds: win.isMaximized() ? readState().bounds : win.getBounds(), maximized: win.isMaximized() });
    const session = sessionRunning();
    if (quitting || (!session && !keepRunning)) return;
    e.preventDefault();
    win.hide();
    if (!session && toldTray) return; // say it once per run, not on every close
    toldTray = true;
    const why = session ? "Your study session is still running." : "Study reminders are on.";
    tray?.displayBalloon?.({ title: "Japanese HQ", content: `${why} Japanese HQ is in the tray.`, iconType: "info" });
  });
  win.on("closed", () => { win = null; });
  void win.loadURL(url);
}

function sessionRunning() {
  try { return !!running && server!.currentSession(running.db)?.status === "running"; } catch { return false; }
}

function showWindow() {
  if (!win) { if (running) createWindow(running.url); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// The notepad popped out of the app: a small window that stays on top of other windows (games,
// video, a browser) and shows the same synced note as the in-app panel.
function openNotepad() {
  if (notepad) { notepad.show(); notepad.focus(); return; }
  if (!running) return;
  notepad = new BrowserWindow({
    width: 340, height: 420, minWidth: 220, minHeight: 160, ...readState().notepadBounds,
    title: "Notepad · Japanese HQ", icon: join(HERE, "icon.png"), backgroundColor: "#1b1a18", show: false, alwaysOnTop: true,
    webPreferences: { preload: join(HERE, "app-preload.cjs"), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  notepad.once("ready-to-show", () => notepad?.show());
  notepad.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  notepad.webContents.on("will-navigate", (e) => e.preventDefault());
  notepad.on("close", () => { if (notepad) saveState({ notepadBounds: notepad.getBounds() }); });
  notepad.on("closed", () => { notepad = null; });
  void notepad.loadURL(`${running.url}/notepad`);
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(join(HERE, "tray.png")));
  tray.on("click", showWindow);
  refreshTray();
}

function refreshTray() {
  if (!tray) return;
  const ready = updater?.ready;
  tray.setToolTip(referenceNote ? `Japanese HQ\n${referenceNote}` : "Japanese HQ");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Japanese HQ", click: showWindow },
    { label: "Open notepad", click: openNotepad },
    ready
      ? { label: `Restart to update (${ready})`, click: () => updater?.restart() }
      : { label: "Check for updates", enabled: !!updater, click: () => updater?.check(true) },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ]));
}

app.on("before-quit", () => { quitting = true; });
// (Not while the first-run window closes and the main one isn't open yet.)
app.on("window-all-closed", () => { if (running) app.quit(); });
// Close the database cleanly (checkpoints the WAL into jhq.db).
app.on("will-quit", () => { try { running?.db.close(); } catch { /* already closed */ } });
