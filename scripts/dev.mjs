// npm run dev — API server (restarts on change) + Vite dev server (proxies /api to it).
import { spawn } from "node:child_process";

const procs = [
  spawn(process.execPath, ["--watch-path=server", "--watch-path=shared", "--disable-warning=ExperimentalWarning", "server/main.ts"], { stdio: "inherit" }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js", ...process.argv.slice(2)], { stdio: "inherit" }),
];
const stop = () => { for (const p of procs) p.kill(); process.exit(); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const p of procs) p.on("exit", (code) => code && stop());
