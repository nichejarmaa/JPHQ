// Bridge for the main window: study reminders need the app to stay in the tray when the window is
// closed, to bring the window back when a reminder is clicked, and optionally to start with Windows;
// the notepad can pop out into its own always-on-top window.
// CommonJS: sandboxed preloads can't be ES modules.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jhqDesktop", {
  showWindow: () => ipcRenderer.send("show-window"),
  openNotepad: () => ipcRenderer.send("open-notepad"),
  keepRunning: (on) => ipcRenderer.send("keep-running", !!on),
  startAtLogin: (on) => ipcRenderer.invoke("start-at-login", on),
});
