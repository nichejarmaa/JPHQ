import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App.tsx";
import "./styles.css";

const theme = localStorage.getItem("jhq.theme");
const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
document.documentElement.classList.toggle("dark", dark);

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
