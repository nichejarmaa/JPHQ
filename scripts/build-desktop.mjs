// Bundles the desktop app's JavaScript into out/desktop/ (see docs/DESKTOP.md):
//   main.mjs    Electron main process (electron-updater bundled in)
//   server.mjs  the whole server, for Electron's built-in Node (no TypeScript at runtime)
// plus the first-run window, its preload and the icons. Run `npm run build` first for the web app.
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const out = join(root, "out", "desktop");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// CommonJS packages (kuromoji, electron-updater) call require(); give the ESM bundle a real one.
const banner = { js: `import { createRequire as __jhqCreateRequire } from "node:module"; const require = __jhqCreateRequire(import.meta.url);` };
const common = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  banner,
  logLevel: "warning",
  legalComments: "none",
};

await build({
  ...common,
  entryPoints: [join(root, "electron", "main.ts")],
  outfile: join(out, "main.mjs"),
  external: ["electron"],
});

await build({
  ...common,
  entryPoints: [join(root, "electron", "server-entry.ts")],
  outfile: join(out, "server.mjs"),
  // napi-rs loader picks the prebuilt .node for the platform at runtime; shipped as node_modules.
  external: ["@open-spaced-repetition/binding"],
});

for (const f of ["preload.cjs", "app-preload.cjs", "setup.html", "icon.png", "tray.png"]) cpSync(join(root, "electron", f), join(out, f));
console.log(`desktop bundles in ${out}`);
