import { getMergedSnapshot, updateSettingsForSource } from "@/lib/settingsRuntime";

/** Settings › Desktop app's switches for this computer, as they sit in settings.json `desktop`. */
export interface DesktopSettings {
  /** The icon in the system tray (menu bar on macOS); closing the window keeps Nyxs there. */
  tray?: boolean;
  /** The computer doesn't idle-sleep while Nyxs is open (the title bar's switch too). */
  keepAwake?: boolean;
  /** The global shortcut that opens Quick Entry: an accelerator ("Ctrl+Alt+K"), null for none,
   *  unset for the default. */
  quickEntryShortcut?: string | null;
}

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** The Quick Entry shortcut before the user changes it. A development build adds Alt so it
 *  doesn't fight an installed Nyxs for the same keys (quick_window.rs). */
export const DEFAULT_QUICK_SHORTCUT = import.meta.env.DEV ? "Ctrl+Shift+Alt+Space" : "Ctrl+Shift+Space";

export const desktopSettings = (): DesktopSettings =>
  ((getMergedSnapshot() as { desktop?: DesktopSettings }).desktop ?? {}) as DesktopSettings;

/** On unless switched off. Only in the desktop app: a browser tab has no tray. */
export const trayEnabled = (): boolean => isTauri && desktopSettings().tray !== false;
export const keepAwakeEnabled = (): boolean => desktopSettings().keepAwake === true;
/** The accelerator in use, or null when the user chose no shortcut. */
export const quickEntryShortcut = (): string | null => {
  const v = desktopSettings().quickEntryShortcut;
  if (v === null) return null;
  return typeof v === "string" && v.trim() ? v : DEFAULT_QUICK_SHORTCUT;
};

/** Saves part of the desktop settings (only the change goes in: settings.json is deep-merged). */
export function setDesktopSettings(patch: DesktopSettings): Promise<unknown> {
  return updateSettingsForSource("user", { desktop: patch } as Parameters<typeof updateSettingsForSource>[1]);
}

// Quitting on purpose (the menu's Quit, the tray's Quit) closes the window for real even while
// the tray would otherwise keep Nyxs running.
let quitting = false;
export function markQuitting(): void {
  quitting = true;
}
export function isQuitting(): boolean {
  return quitting;
}

/** Closes Nyxs for good: the window closes (asking first when sessions are working) instead of
 *  going to the tray. */
export async function quitApp(): Promise<void> {
  if (!isTauri) return;
  markQuitting();
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().close();
}

/** An accelerator for a key event, as the global shortcut takes it ("Ctrl+Alt+K", "Ctrl+Shift+Space"),
 *  or null while only modifiers are down or for a key that can't be one. Needs Ctrl, Alt or the
 *  Windows/Command key, so typing alone never opens it. */
export function acceleratorOf(e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">): string | null {
  if (["Control", "Shift", "Alt", "Meta", "AltGraph", "OS"].includes(e.key)) return null;
  let key: string | null = null;
  const letter = /^Key([A-Z])$/.exec(e.code);
  const digit = /^Digit([0-9])$/.exec(e.code);
  if (letter) key = letter[1];
  else if (digit) key = digit[1];
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.code)) key = e.code;
  else if (["Space", "Enter", "Backquote", "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Comma", "Period", "Slash", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Insert", "Delete"].includes(e.code)) key = e.code;
  if (!key) return null;
  if (!e.ctrlKey && !e.altKey && !e.metaKey) return null;
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super", key].filter(Boolean).join("+");
}

const KEY_NAMES: Record<string, string> = {
  Space: "Space", Enter: "Enter", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
  Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
};

/** An accelerator as it's shown: "Ctrl+Alt+Space"; Super is the Windows key (Command on macOS). */
export function acceleratorLabel(accel: string, mac = false): string {
  return accel
    .split("+")
    .map((p) => (p === "Super" ? (mac ? "⌘" : "Win") : (KEY_NAMES[p] ?? p)))
    .join("+");
}
