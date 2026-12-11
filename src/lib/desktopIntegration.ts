import { invoke } from "@/lib/ipc";
import { LANG_EVENT, getLanguage, getTranslations } from "@/lib/i18n";
import { getMergedSettings, subscribeSettings } from "@/lib/settingsRuntime";
import { keepAwakeEnabled, quickEntryShortcut, quitApp, trayEnabled } from "@/lib/desktopSettings";

/** What was last sent to the backend, so a settings change only sends what moved. */
interface Applied {
  tray?: string;
  keepAwake?: boolean;
  quick?: string | null;
}

/** Keeps the backend in step with Settings › Desktop app: the tray icon (with its menu in the
 *  app's language), keeping the computer awake and the Quick Entry shortcut, sent once at start
 *  and again whenever they change. The tray's Quit closes the window for real. */
export function installDesktopIntegration(): () => void {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return () => {};
  const applied: Applied = {};

  const sync = () => {
    const tm = getTranslations(getLanguage()).settings.desktopAppPane;
    const tray = trayEnabled() ? `on|${tm.trayOpen}|${tm.trayQuit}` : "off";
    if (tray !== applied.tray) {
      applied.tray = tray;
      void invoke("tray_set", { enabled: tray !== "off", openLabel: tm.trayOpen, quitLabel: tm.trayQuit }).catch(() => undefined);
    }
    const awake = keepAwakeEnabled();
    if (awake !== applied.keepAwake) {
      applied.keepAwake = awake;
      void invoke("keep_awake_set", { on: awake }).catch(() => undefined);
    }
    const quick = quickEntryShortcut();
    if (quick !== applied.quick) {
      applied.quick = quick;
      // A shortcut another app holds is refused; the backend keeps the previous one and the row
      // in Settings says so when the user picks it.
      void invoke("quick_shortcut_set", { accelerator: quick }).catch(() => undefined);
    }
  };

  // Once the settings are read: a tray the user switched off never shows for a moment.
  void getMergedSettings().then(sync, sync);
  const offSettings = subscribeSettings(sync);
  window.addEventListener(LANG_EVENT, sync);
  let offQuit: (() => void) | undefined;
  let alive = true;
  void import("@tauri-apps/api/event").then(({ listen }) =>
    listen("tray:quit", () => void quitApp()).then((off) => {
      if (alive) offQuit = off;
      else off();
    }),
  ).catch(() => undefined);
  return () => {
    alive = false;
    offSettings();
    window.removeEventListener(LANG_EVENT, sync);
    offQuit?.();
  };
}
