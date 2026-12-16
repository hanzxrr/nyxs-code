import { useEffect, useState, useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import { keepAwakeOnBattery, keepAwakeWhileWorking } from "@/lib/featureSettings";
import { subscribeSettings } from "@/lib/settingsRuntime";

/** How long the computer stays awake after the last turn ends: a queued message or the next
 *  step of a routine starts within it, and the hold isn't dropped and taken again in between. */
export const RELEASE_DELAY_MS = 30_000;

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface BatteryLike extends EventTarget {
  charging: boolean;
}

/** Whether the computer runs on battery right now (false on a desktop or where the webview
 *  can't tell), followed as it's plugged in and out. Only watched while `watch` is set. */
export function useOnBattery(watch: boolean): boolean {
  const [onBattery, setOnBattery] = useState(false);
  useEffect(() => {
    if (!watch) return;
    const getBattery = (navigator as Navigator & { getBattery?: () => Promise<BatteryLike> }).getBattery;
    if (typeof getBattery !== "function") return;
    let battery: BatteryLike | null = null;
    let alive = true;
    const read = () => battery && setOnBattery(!battery.charging);
    void getBattery.call(navigator).then((b) => {
      if (!alive) return;
      battery = b;
      read();
      b.addEventListener("chargingchange", read);
    }).catch(() => undefined);
    return () => {
      alive = false;
      battery?.removeEventListener("chargingchange", read);
    };
  }, [watch]);
  return watch && onBattery;
}

/**
 * Keeps the computer from going to sleep while any session has a turn running (a routine runs as
 * one), and lets it sleep again once all are idle (keep_awake.rs). The title bar's switch is a
 * separate reason the backend keeps: this never turns it off. Settings › Nyxs Code › Sleep can
 * turn this off, or keep it only while the computer is plugged in.
 */
export function useKeepAwakeWhileWorking(working: boolean): void {
  // Whatever the setting: while work runs, the page stays visible to WebView2 even with the window
  // minimized or in the tray (webview_idle.rs), so its timers aren't throttled to once a minute.
  // Let go after the same delay, so a queued message starts before the page goes idle.
  useEffect(() => {
    if (!isTauri) return;
    if (working) {
      void invoke("webview_idle_working", { on: true }).catch(() => {});
      return;
    }
    const timer = setTimeout(() => void invoke("webview_idle_working", { on: false }).catch(() => {}), RELEASE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [working]);
  const setting = useSyncExternalStore(subscribeSettings, keepAwakeWhileWorking);
  const onBatteryToo = useSyncExternalStore(subscribeSettings, keepAwakeOnBattery);
  const onBattery = useOnBattery(setting && !onBatteryToo);
  const enabled = setting && !(onBattery && !onBatteryToo);
  const on = enabled && working;
  useEffect(() => {
    if (!isTauri) return;
    if (on) {
      void invoke("keep_awake_working", { on: true }).catch(() => {});
      return;
    }
    const timer = setTimeout(() => void invoke("keep_awake_working", { on: false }).catch(() => {}), enabled ? RELEASE_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [on, enabled]);
}
