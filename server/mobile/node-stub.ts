// Stand-in for node:* modules in the phone engine bundle (scripts/build-mobile.mjs). Only code
// paths that never run on the phone still import them (the desktop backup folder, the kuromoji
// folder lookup); anything that does reach a filesystem call fails with a clear message.
const desktopOnly = (name: string) => (): never => {
  throw new Error(`${name} is only available in the desktop app.`);
};

export const mkdirSync = desktopOnly("Writing files");
export const readdirSync = desktopOnly("Reading folders");
export const rmSync = desktopOnly("Deleting files");
export const existsSync = () => false;
export const createRequire = desktopOnly("Loading Node modules");

// Enough of node:path for the code that only builds strings.
export const sep = "/";
export const join = (...parts: string[]) => parts.filter(Boolean).join("/").replace(/([^:/])\/{2,}/g, "$1/");
export const dirname = (p: string) => p.replace(/\/[^/]*\/?$/, "") || "/";
export default { join, dirname, sep };
