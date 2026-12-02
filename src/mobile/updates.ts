// Phone app only: self-update from the GitHub releases. The APK is downloaded natively and handed to
// Android's package installer (ApkInstallerPlugin.java in the Android project), which always asks
// the learner to confirm; the new APK must be signed with the same key as the installed one.
import { registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { downloadNative, latestApp, latestReference, native, versionCode, type AppOffer, type Progress, type ReferenceOffer } from "./releases.ts";
import type { ReferenceInfo } from "../../server/mobile/protocol.ts";

interface ApkInstallerPlugin {
  // Starts the system installer; resolves { needsPermission: true } after opening the
  // "install unknown apps" settings when this app isn't allowed to install yet.
  install(o: { path: string }): Promise<{ started: boolean; needsPermission?: boolean }>;
}
const ApkInstaller = registerPlugin<ApkInstallerPlugin>("ApkInstaller");

export async function installedVersion(): Promise<{ version: string; code: number } | null> {
  if (!native) return null;
  const info = await App.getInfo();
  return { version: info.version, code: Number(info.build) || versionCode(info.version) };
}

export interface Offers { app: AppOffer | null; reference: ReferenceOffer | null }

// What's newer than what this phone has. Errors (offline, rate limit) mean "nothing to offer".
export async function checkForUpdates(current: ReferenceInfo | null): Promise<Offers> {
  const [app, reference] = await Promise.all([
    (async () => {
      const mine = await installedVersion();
      if (!mine) return null;
      const offer = await latestApp();
      return offer && offer.code > mine.code ? offer : null;
    })().catch(() => null),
    latestReference()
      .then((r) => (r && current && Date.parse(r.builtAt) > Date.parse(current.builtAt) ? r : null))
      .catch(() => null),
  ]);
  return { app, reference };
}

export async function installApp(offer: AppOffer, onProgress: Progress) {
  const path = await downloadNative(offer.url, offer.file, offer.size, onProgress);
  const r = await ApkInstaller.install({ path });
  return r;
}
