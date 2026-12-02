// Bridge for the first-run window (setup.html): progress in, retry/quit out. CommonJS: sandboxed
// preloads can't be ES modules.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jhq", {
  onState: (cb) => ipcRenderer.on("setup-state", (_e, state) => cb(state)),
  retry: () => ipcRenderer.send("setup-retry"),
  quit: () => ipcRenderer.send("setup-quit"),
});
