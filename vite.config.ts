import { defineConfig, type Plugin } from "vite";
import { copyFileSync, createReadStream, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

// `vite build --mode mobile` builds the Android app's web assets (mobile/www, see docs/ANDROID.md):
// no service worker (the app's files are local), and import.meta.env.VITE_TARGET = "mobile" turns
// on src/mobile (the on-device engine). Every other mode builds the desktop/web app as before.
export default defineConfig(({ mode }) => {
  const mobile = mode === "mobile";
  return {
    define: { "import.meta.env.VITE_TARGET": JSON.stringify(mobile ? "mobile" : "web") },
    build: mobile ? { outDir: "mobile/www", emptyOutDir: true } : undefined,
    plugins: [
      react(),
      tailwindcss(),
      ocrAssets(),
      !mobile && VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["icon.svg"],
        manifest: {
          name: "Japanese HQ",
          short_name: "日本語HQ",
          description: "Personal Japanese study: kanji, vocabulary, reviews and progress.",
          theme_color: "#1b1a18",
          background_color: "#1b1a18",
          display: "standalone",
          start_url: "/",
          icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
          // Android: "Share → Japanese HQ" sends selected text to the lookup inbox.
          share_target: { action: "/inbox", method: "GET", params: { title: "title", text: "text", url: "url" } },
        },
        workbox: {
          navigateFallback: "/index.html",
          navigateFallbackDenylist: [/^\/api\//],
          // OCR files (~7 MB, see ocrAssets) are fetched from the server only when Scan text is used.
          // The speech-recognition runtime (~27 MB) loads only when speech input is used.
          globPatterns: ["**/*.{js,css,html,webp}"], // webp: the photos in the car lessons
          globIgnores: ["ocr/**", "assets/ort-wasm-*"],
          // API reads: network first, cached copy when offline. Reviews made offline go to the
          // app's own outbox (src/lib/api.ts), not the service worker.
          runtimeCaching: [
            {
              urlPattern: ({ url, request }) => url.pathname.startsWith("/api/") && request.method === "GET",
              handler: "NetworkFirst",
              options: {
                cacheName: "jhq-api",
                networkTimeoutSeconds: 4,
                expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
          ],
        },
      }),
    ],
    server: {
      proxy: { "/api": "http://127.0.0.1:8787" },
    },
  };
});

// In-app OCR (src/lib/ocr.ts) loads tesseract's worker, its WebAssembly core and the Japanese models
// from /ocr/. They are copied out of node_modules into every build (web, desktop, phone) so OCR
// works offline from the first use and never fetches from a CDN. Only the SIMD + LSTM core is
// shipped: every browser the app supports has WebAssembly SIMD.
function ocrAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const pkg = (name: string, from?: string) => dirname(require.resolve(`${name}/package.json`, from ? { paths: [from] } : undefined));
  const tesseract = pkg("tesseract.js");
  const core = pkg("tesseract.js-core", tesseract);
  const files: Record<string, string> = {
    "worker.min.js": join(tesseract, "dist", "worker.min.js"),
    "tesseract-core-simd-lstm.js": join(core, "tesseract-core-simd-lstm.js"),
    "tesseract-core-simd-lstm.wasm": join(core, "tesseract-core-simd-lstm.wasm"),
    // best_int: the models tesseract.js itself defaults to for its LSTM engine (~2 MB each).
    "jpn.traineddata.gz": join(pkg("@tesseract.js-data/jpn"), "4.0.0_best_int", "jpn.traineddata.gz"),
    "jpn_vert.traineddata.gz": join(pkg("@tesseract.js-data/jpn_vert"), "4.0.0_best_int", "jpn_vert.traineddata.gz"),
  };
  const types: Record<string, string> = { js: "text/javascript", wasm: "application/wasm", gz: "application/octet-stream" };
  return {
    name: "jhq-ocr-assets",
    configureServer(server) {
      server.middlewares.use("/ocr", (req, res, next) => {
        const name = (req.url ?? "").slice(1).split("?")[0];
        if (!files[name]) return next();
        res.setHeader("content-type", types[name.split(".").pop()!]);
        createReadStream(files[name]).pipe(res);
      });
    },
    writeBundle({ dir }) {
      if (!dir) return;
      mkdirSync(join(dir, "ocr"), { recursive: true });
      for (const [name, from] of Object.entries(files)) copyFileSync(from, join(dir, "ocr", name));
    },
  };
}

