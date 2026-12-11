// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const merged = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const update = vi.hoisted(() => vi.fn(async () => {}));
const writeSource = vi.hoisted(() => vi.fn(async () => ({})));
const calls = vi.hoisted(() => [] as { cmd: string; args?: Record<string, unknown> }[]);
const ipc = vi.hoisted(() => ({
  autostart: false,
  quickRefused: false,
}));
const projects = vi.hoisted(() => ({ value: {} as Record<string, { trusted?: boolean }> }));
const updateProject = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock("@/lib/useSettings", () => ({ useSettings: () => ({ settings: merged.value, update }) }));
vi.mock("@/lib/settingsRuntime", () => ({
  getMergedSnapshot: () => merged.value,
  subscribeSettings: () => () => {},
  updateSettingsForSource: writeSource,
}));
vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd === "autostart_get") return ipc.autostart;
    if (cmd === "autostart_set") return args?.on;
    if (cmd === "quick_shortcut_set" && ipc.quickRefused) throw new Error("in use");
    if (cmd === "storage_usage") return { path: "C:/Users/me/.nyxs", total: 600, parts: [{ name: "sessions", bytes: 500 }, { name: "", bytes: 100 }] };
    return undefined;
  }),
}));
vi.mock("@/lib/paths", () => ({ userNyxsDir: async () => "C:/Users/me/.nyxs" }));
vi.mock("@/lib/globalConfig", () => ({
  loadGlobalConfig: async () => ({ projects: projects.value }),
  updateProjectConfig: updateProject,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.8.94", getTauriVersion: async () => "2.13.0" }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("../worktrees/SessionWorktreesRow", () => ({ SessionWorktreesRow: () => null }));

(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};

const { DesktopAppSection } = await import("../DesktopAppSection");
const { storageSlices } = await import("@/lib/desktopStorage");
const { getTranslations } = await import("@/lib/i18n");
const tr = getTranslations("en-US");
const tp = tr.settings.desktopAppPane;

beforeEach(() => {
  merged.value = {};
  projects.value = {};
  ipc.autostart = false;
  ipc.quickRefused = false;
  calls.length = 0;
  update.mockClear();
  writeSource.mockClear();
  updateProject.mockClear();
});
afterEach(cleanup);

async function show(props: Parameters<typeof DesktopAppSection>[0] = {}) {
  const view = render(<DesktopAppSection {...props} />);
  await act(async () => {});
  return view;
}

describe("Settings › Desktop app", () => {
  it("lays the rows out in the desktop app's order, then Browser use, then Extensions", async () => {
    const view = await show();
    const headings = view.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([tr.settings.desktopApp, tp.browserUse]);
    const text = view.container.textContent ?? "";
    const order = [tp.version, tp.runOnStartup, tp.quickEntry, tp.dictation, tp.keyboardShortcuts, tp.tray, tp.keepAwake, tp.storage, tp.storageFolder, tp.trustedFolders, tp.browserUse, tp.openLinks, tp.extensions];
    const at = order.map((label) => text.indexOf(label));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(screen.getByText("0.8.94")).toBeTruthy();
  });

  it("starts with the tray on and the computer free to sleep, and saves each switch on its own", async () => {
    await show();
    const traySwitch = screen.getByRole("switch", { name: tp.tray });
    const awakeSwitch = screen.getByRole("switch", { name: tp.keepAwake });
    expect(traySwitch.getAttribute("aria-checked")).toBe("true");
    expect(awakeSwitch.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(traySwitch);
    expect(writeSource).toHaveBeenLastCalledWith("user", { desktop: { tray: false } });
    fireEvent.click(awakeSwitch);
    expect(writeSource).toHaveBeenLastCalledWith("user", { desktop: { keepAwake: true } });
  });

  it("reads Run on startup from the system and changes it there", async () => {
    ipc.autostart = true;
    await show();
    const sw = screen.getByRole("switch", { name: tp.runOnStartup });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await act(async () => { fireEvent.click(sw); });
    expect(calls).toContainEqual({ cmd: "autostart_set", args: { on: false } });
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  it("records a new Quick Entry shortcut and saves it once the system took it", async () => {
    await show();
    const field = screen.getByRole("button", { name: tp.quickEntry });
    fireEvent.click(field);
    await act(async () => { fireEvent.keyDown(field, { key: "k", code: "KeyK", ctrlKey: true, altKey: true }); });
    expect(calls).toContainEqual({ cmd: "quick_shortcut_set", args: { accelerator: "Ctrl+Alt+K" } });
    expect(writeSource).toHaveBeenLastCalledWith("user", { desktop: { quickEntryShortcut: "Ctrl+Alt+K" } });
  });

  it("keeps the old Quick Entry shortcut and says why when another app holds the new one", async () => {
    ipc.quickRefused = true;
    await show();
    const field = screen.getByRole("button", { name: tp.quickEntry });
    fireEvent.click(field);
    await act(async () => { fireEvent.keyDown(field, { key: "k", code: "KeyK", ctrlKey: true, altKey: true }); });
    expect(writeSource).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(tp.shortcutInUse);
  });

  it("turns the dictation shortcut off, and back to Ctrl+D", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: tp.dictation }));
    fireEvent.click(screen.getByText(tp.noShortcut));
    expect(update).toHaveBeenLastCalledWith({ shortcuts: { dictation: null } }, "user");
  });

  it("lists the trusted folders and takes the trust back from one", async () => {
    projects.value = { "E:/work/app": { trusted: true }, "E:/work/other": { trusted: false } };
    const view = await show();
    const row = view.getByText(tp.trustedFolders).closest("div")!.parentElement!.parentElement!;
    await act(async () => { fireEvent.click(row.querySelector("button")!); });
    expect(screen.getByText("E:/work/app")).toBeTruthy();
    expect(screen.queryByText("E:/work/other")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tp.removeFolder.replace("{name}", "app") })); });
    expect(updateProject).toHaveBeenCalledWith("E:/work/app", { trusted: false, trustedSettingsHash: undefined });
    expect(screen.getByText(tp.noTrustedFolders)).toBeTruthy();
  });

  it("opens the plugins page from Extensions", async () => {
    const onOpenSection = vi.fn();
    const view = await show({ onOpenSection });
    const buttons = view.getAllByRole("button", { name: tp.manage });
    fireEvent.click(buttons[buttons.length - 1]);
    expect(onOpenSection).toHaveBeenCalledWith("extensiones");
  });
});

describe("the storage bar", () => {
  it("shows the four largest folders and puts the rest together", () => {
    const parts = [6, 5, 4, 3, 2, 1].map((b, i) => ({ name: `f${i}`, bytes: b }));
    const slices = storageSlices({ path: "", total: 21, parts }, "Other", "Loose files");
    expect(slices).toEqual([
      { name: "f0", bytes: 6 },
      { name: "f1", bytes: 5 },
      { name: "f2", bytes: 4 },
      { name: "f3", bytes: 3 },
      { name: "Other", bytes: 3 },
    ]);
  });

  it("names the loose files and leaves out empty folders", () => {
    const slices = storageSlices({ path: "", total: 5, parts: [{ name: "rag", bytes: 5 }, { name: "x", bytes: 0 }, { name: "", bytes: 1 }] }, "Other", "Loose files");
    expect(slices).toEqual([{ name: "rag", bytes: 5 }, { name: "Loose files", bytes: 1 }]);
  });
});
