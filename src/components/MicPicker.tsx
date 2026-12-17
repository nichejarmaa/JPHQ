// Settings → Speech input: which microphone to record from, with a level meter to find the one
// that hears you. The choice is kept on this device (src/lib/mic.ts). Not on the phone: there the
// speech recogniser is Android's own, and phones have one microphone.
import { useEffect, useRef, useState } from "react";
import { listMics, micChoice, openMic, setMicChoice, watchLevel, type Mic } from "../lib/mic.ts";
import { Button, cx } from "./ui.tsx";

const SYSTEM = typeof navigator !== "undefined" && /Windows/.test(navigator.userAgent) ? "Windows default" : "System default";
const TEST_MS = 30_000;

export function MicPicker() {
  const [mics, setMics] = useState<Mic[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const [defaultLabel, setDefaultLabel] = useState<string | null>(null);
  const [chosen, setChosen] = useState(micChoice()?.deviceId ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [testing, setTesting] = useState<{ label: string } | null>(null);
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const stopTest = useRef<(() => void) | null>(null);

  const load = async (ask: boolean) => {
    try {
      const r = await listMics(ask);
      setMics(r.mics); setDefaultLabel(r.defaultLabel); setHidden(r.hidden); setErr(null);
      // A saved mic found again under a new id (same name): show it as chosen.
      const c = micChoice();
      if (c && !r.mics.some((m) => m.deviceId === c.deviceId)) {
        const same = r.mics.find((m) => m.label === c.label);
        if (same) { setMicChoice({ deviceId: same.deviceId, label: c.label }); setChosen(same.deviceId); }
      }
    } catch (e) { setErr((e as Error).name === "NotAllowedError" ? "Microphone access was refused, so the microphones can't be named." : (e as Error).message); }
  };
  useEffect(() => {
    void load(false);
    const onChange = () => void load(false);
    navigator.mediaDevices?.addEventListener("devicechange", onChange);
    return () => { navigator.mediaDevices?.removeEventListener("devicechange", onChange); stopTest.current?.(); };
  }, []);

  const end = () => { stopTest.current?.(); stopTest.current = null; setTesting(null); setLevel(0); setPeak(0); };
  const test = async () => {
    end();
    try {
      const { stream, label } = await openMic();
      const stopLevel = watchLevel(stream, (l) => { setLevel(l); setPeak((p) => Math.max(p * 0.97, l)); });
      const timer = setTimeout(() => end(), TEST_MS);
      stopTest.current = () => { clearTimeout(timer); stopLevel(); stream.getTracks().forEach((t) => t.stop()); };
      setTesting({ label });
      if (hidden) void load(false); // names show once the microphone is allowed
    } catch (e) { setErr((e as Error).message); }
  };
  const pick = (deviceId: string) => {
    setChosen(deviceId);
    const m = mics?.find((x) => x.deviceId === deviceId);
    setMicChoice(m ? { deviceId: m.deviceId, label: m.label } : null);
    if (testing) void test(); // listen to the new one straight away
  };

  if (!navigator.mediaDevices?.enumerateDevices) return null;
  const missing = chosen && mics && !mics.some((m) => m.deviceId === chosen);
  return (
    <div className="space-y-2">
      <label className="block space-y-1">
        <span className="block font-medium">Microphone</span>
        <select value={missing ? "" : chosen} onChange={(e) => pick(e.target.value)}
          className="h-8 w-full rounded-md border border-line bg-panel px-2 text-sm">
          <option value="">{SYSTEM}{defaultLabel ? ` (${defaultLabel})` : ""}</option>
          {(mics ?? []).map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label}</option>)}
        </select>
      </label>
      {missing && <p className="text-xs text-accent">The microphone you picked ({micChoice()?.label}) isn't connected, so the {SYSTEM.toLowerCase()} is used.</p>}
      {hidden && (
        <p className="text-xs text-ink-soft">
          The microphones show without names until the app may use the microphone.{" "}
          <button className="underline" onClick={() => void load(true)}>Show their names</button>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => (testing ? end() : void test())}>{testing ? "Stop" : "Test microphone"}</Button>
        <div className="flex min-w-40 flex-1 items-center gap-2" aria-hidden={!testing}>
          <div className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-paper border border-line" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
            <div className={cx("absolute inset-y-0 left-0 rounded-full transition-[width] duration-100", level > 0.35 ? "bg-m-mature" : "bg-ink-faint")} style={{ width: `${level * 100}%` }} />
            {peak > 0.02 && <div className="absolute inset-y-0 w-0.5 bg-ink-soft" style={{ left: `${peak * 100}%` }} />}
          </div>
        </div>
      </div>
      <p className="text-xs text-ink-soft" aria-live="polite">
        {testing
          ? <>Listening to “{testing.label}”: speak and watch the bar. If it stays still, pick another microphone. Stops by itself after 30 seconds.</>
          : <>Didn't hear anything? Test, speak, and pick the microphone whose bar moves. The choice is kept on this computer.</>}
      </p>
      {err && <p className="text-xs text-accent">{err}</p>}
    </div>
  );
}
