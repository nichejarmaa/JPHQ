import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App.tsx";
import "./styles.css";

const theme = localStorage.getItem("jhq.theme");
const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
document.documentElement.classList.toggle("dark", dark);

// After an update (the desktop app updates itself), the page that opened first can still be the
// old version, served by the old service worker. Once the new worker takes over it deletes the
// old files, and the old page can no longer load its lazy parts (speech input, the voice…), which
// then look "unavailable". So: reload when a new worker takes control of a page an older one served,
// and reload once if a lazy part fails to load anyway.
if (import.meta.env.VITE_TARGET !== "mobile") {
  if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
  }
  window.addEventListener("vite:preloadError", (e) => {
    const k = "jhq.reloadedForUpdate";
    if (sessionStorage.getItem(k)) return; // once per tab: don't loop if a file is really missing
    sessionStorage.setItem(k, "1");
    e.preventDefault();
    location.reload();
  });
}

const root = createRoot(document.getElementById("root")!);
const app = (
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
// The Android app (vite build --mode mobile) runs the engine on the phone itself: src/mobile.
if (import.meta.env.VITE_TARGET === "mobile") void import("./mobile/boot.tsx").then((m) => m.bootMobile(root, app));
else root.render(app);
