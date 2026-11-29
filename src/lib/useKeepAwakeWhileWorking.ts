import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import { keepAwakeWhileWorking } from "@/lib/featureSettings";
import { subscribeSettings } from "@/lib/settingsRuntime";

/** How long the computer stays awake after the last turn ends: a queued message or the next
 *  step of a routine starts within it, and the hold isn't dropped and taken again in between. */
export const RELEASE_DELAY_MS = 30_000;

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Keeps the computer from going to sleep while any session has a turn running (a routine runs as
 * one), and lets it sleep again once all are idle (keep_awake.rs). The title bar's switch is a
 * separate reason the backend keeps: this never turns it off. Settings › Sessions can turn this
 * off.
 */
export function useKeepAwakeWhileWorking(working: boolean): void {
  const enabled = useSyncExternalStore(subscribeSettings, keepAwakeWhileWorking);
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
