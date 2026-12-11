// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const merged = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const write = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/lib/settingsRuntime", () => ({
  getMergedSnapshot: () => merged.value,
  updateSettingsForSource: write,
}));

(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};

const ds = await import("../desktopSettings");

const key = (code: string, mods: Partial<Record<"ctrlKey" | "altKey" | "shiftKey" | "metaKey", boolean>> = {}, k = code) => ({
  key: k,
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

beforeEach(() => {
  merged.value = {};
  write.mockClear();
});

describe("desktop settings", () => {
  it("keeps the tray on and the computer free to sleep until the user changes them", () => {
    expect(ds.trayEnabled()).toBe(true);
    expect(ds.keepAwakeEnabled()).toBe(false);
    merged.value = { desktop: { tray: false, keepAwake: true } };
    expect(ds.trayEnabled()).toBe(false);
    expect(ds.keepAwakeEnabled()).toBe(true);
  });

  it("uses the default Quick Entry shortcut until one is chosen, and none when cleared", () => {
    expect(ds.quickEntryShortcut()).toBe(ds.DEFAULT_QUICK_SHORTCUT);
    merged.value = { desktop: { quickEntryShortcut: "Ctrl+Alt+K" } };
    expect(ds.quickEntryShortcut()).toBe("Ctrl+Alt+K");
    merged.value = { desktop: { quickEntryShortcut: null } };
    expect(ds.quickEntryShortcut()).toBeNull();
    merged.value = { desktop: { quickEntryShortcut: "  " } };
    expect(ds.quickEntryShortcut()).toBe(ds.DEFAULT_QUICK_SHORTCUT);
  });

  it("saves only the change, in the user's settings", async () => {
    await ds.setDesktopSettings({ tray: false });
    expect(write).toHaveBeenCalledWith("user", { desktop: { tray: false } });
  });

  it("turns key presses into global shortcuts by the key's place", () => {
    expect(ds.acceleratorOf(key("KeyK", { ctrlKey: true, altKey: true }, "k"))).toBe("Ctrl+Alt+K");
    expect(ds.acceleratorOf(key("Space", { ctrlKey: true, shiftKey: true }, " "))).toBe("Ctrl+Shift+Space");
    expect(ds.acceleratorOf(key("Digit1", { metaKey: true }, "1"))).toBe("Super+1");
    // A Cyrillic layout still names the key by its place.
    expect(ds.acceleratorOf(key("KeyQ", { ctrlKey: true }, "й"))).toBe("Ctrl+Q");
  });

  it("refuses a key alone, or with only Shift, and waits while only modifiers are down", () => {
    expect(ds.acceleratorOf(key("KeyK", {}, "k"))).toBeNull();
    expect(ds.acceleratorOf(key("KeyK", { shiftKey: true }, "K"))).toBeNull();
    expect(ds.acceleratorOf(key("ControlLeft", { ctrlKey: true }, "Control"))).toBeNull();
  });

  it("shows a shortcut with the system's key names", () => {
    expect(ds.acceleratorLabel("Ctrl+Alt+Space")).toBe("Ctrl+Alt+Space");
    expect(ds.acceleratorLabel("Super+Backquote")).toBe("Win+`");
    expect(ds.acceleratorLabel("Super+K", true)).toBe("⌘+K");
  });

  it("quitting on purpose is remembered so the window closes instead of going to the tray", () => {
    expect(ds.isQuitting()).toBe(false);
    ds.markQuitting();
    expect(ds.isQuitting()).toBe(true);
  });
});
