import { defineConfig } from "vite";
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
