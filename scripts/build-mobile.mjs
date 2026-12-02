// Builds the phone app's engine next to the mobile web build (run after `vite build --mode mobile`):
//   mobile/www/engine.js        server/mobile/worker.ts + the whole API, bundled for the browser
//   mobile/www/sqlite3.wasm     SQLite (official WebAssembly build)
//   mobile/www/kuromoji/*.gz    the tokenizer's dictionary
// Node-only modules are swapped for the stand-ins in server/mobile (see the alias table below).
import { build } from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "mobile", "www");
const require = createRequire(import.meta.url);
const m = (f) => join(root, "server", "mobile", f);

if (!existsSync(join(out, "index.html"))) {
  console.error("mobile/www has no index.html: run `vite build --mode mobile` first (npm run build:mobile does both).");
  process.exit(1);
}

// Imported file (absolute) → phone replacement. The phone's export.ts re-exports the desktop's
// pure functions, so its own import of ../export.ts is left alone.
const replace = new Map([
  [join(root, "server", "db.ts"), m("node-db.ts")],
  [join(root, "server", "export.ts"), m("export.ts")],
  [join(root, "server", "vault.ts"), m("vault.ts")],
]);

const aliases = {
  name: "jhq-mobile-aliases",
  setup(b) {
    b.onResolve({ filter: /^node:/ }, () => ({ path: m("node-stub.ts") }));
    b.onResolve({ filter: /^path$/ }, () => ({ path: m("node-stub.ts") })); // kuromoji's path.join
    b.onResolve({ filter: /^@open-spaced-repetition\/binding$/ }, () => ({ path: m("fsrs-binding.ts") }));
    b.onResolve({ filter: /NodeDictionaryLoader$/ }, () => ({ path: m("kuromoji-loader.cjs") }));
    b.onResolve({ filter: /^\.\.?\/.*\.ts$/ }, (args) => {
      const target = resolve(args.resolveDir, args.path);
      const to = replace.get(target);
      if (!to || args.importer === to) return undefined;
      return { path: to };
    });
  },
};

const result = await build({
  entryPoints: [m("worker.ts")],
  outfile: join(out, "engine.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["chrome111"],
  minify: true,
  sourcemap: false,
  legalComments: "linked",
  metafile: true,
  logLevel: "warning",
  plugins: [aliases],
});

// Anything Node-only that slipped through would break at runtime on the phone.
const inputs = Object.keys(result.metafile.inputs);
const leaked = inputs.filter((f) => /^server\/(db|vault|routes\/ankiconnect)\.ts$|node_modules\/@open-spaced-repetition\/binding|^node:/.test(f));
if (leaked.length) {
  console.error("Node-only modules ended up in the phone engine:", leaked);
  process.exit(1);
}

const wasm = join(dirname(require.resolve("@sqlite.org/sqlite-wasm/package.json")), "dist", "sqlite3.wasm");
copyFileSync(wasm, join(out, "sqlite3.wasm"));

const dict = join(dirname(require.resolve("kuromoji/package.json")), "dict");
mkdirSync(join(out, "kuromoji"), { recursive: true });
for (const f of readdirSync(dict)) copyFileSync(join(dict, f), join(out, "kuromoji", f));

const mb = (f) => (statSync(f).size / 1e6).toFixed(1);
console.log(`engine.js ${mb(join(out, "engine.js"))} MB, sqlite3.wasm ${mb(join(out, "sqlite3.wasm"))} MB, kuromoji dictionary copied → ${out}`);
