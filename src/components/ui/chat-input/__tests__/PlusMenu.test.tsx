// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const state = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  updates: [] as Record<string, unknown>[],
  picked: null as string | null,
  enabled: [] as string[],
  toggled: [] as [string, boolean][],
}));

vi.mock("@/lib/useSettings", () => ({
  useSettings: () => ({
    settings: state.settings,
    update: (partial: Record<string, unknown>) => {
      state.updates.push(partial);
      Object.assign(state.settings, partial);
    },
  }),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: async () => state.picked }));
vi.mock("@/lib/desktopOs", () => ({ desktopOs: () => "windows" }));
vi.mock("@/lib/plugins", () => ({
  listInstalled: async () => [{ id: "theme-examples@official", plugin: "theme-examples", marketplace: "official", installLocation: "C:/p/theme", version: "1", installedAt: 1 }],
}));
vi.mock("@/lib/plugins/pluginSettings", () => ({ getEnabledPlugins: async () => state.enabled }));
vi.mock("@/lib/plugins/manifestFile", () => ({ readManifest: async () => null }));
vi.mock("@/components/customize/usePluginActions", () => ({
  usePluginActions: (item: { installed: { id: string }; enabled: boolean }) => ({
    toggle: async () => void state.toggled.push([item.installed.id, !item.enabled]),
    dialogs: null,
  }),
}));

const { PlusMenu } = await import("@/components/ui/chat-input/PlusMenu");
const { sessionFolders, resetSessionFoldersForTests } = await import("@/lib/sessionFolders");

function setup(workspace: string | null = "E:\\app") {
  const props = { onPickFiles: vi.fn(), onRecordSkill: vi.fn(), onSlashCommands: vi.fn() };
  render(<PlusMenu sessionKey="chat-1" workspace={workspace} {...props} />);
  return props;
}

describe("the composer's + menu", () => {
  afterEach(cleanup);
  beforeEach(() => {
    state.settings = {};
    state.updates = [];
    state.picked = null;
    state.enabled = [];
    state.toggled = [];
    localStorage.clear();
    resetSessionFoldersForTests();
  });

  it("lists Claude's options and runs the one picked", async () => {
    const user = userEvent.setup();
    const props = setup();
    await user.click(screen.getByRole("button", { name: "Add files and more" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Add files or photosCtrl+U",
      "Add folder",
      "Record a skill",
      "Slash commands",
      "Plugins",
    ]);
    await user.click(screen.getByRole("menuitem", { name: "Record a skill" }));
    expect(props.onRecordSkill).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Add files and more" }));
    await user.click(screen.getByRole("menuitem", { name: /Slash commands/ }));
    expect(props.onSlashCommands).toHaveBeenCalledOnce();
  });

  it("adds the folder picked to the session", async () => {
    state.picked = "D:\\docs";
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "Add files and more" }));
    await user.click(screen.getByRole("menuitem", { name: "Add folder" }));
    await waitFor(() => expect(sessionFolders("chat-1")).toEqual(["D:\\docs"]));
  });

  it("offers no folder to a session on another machine or without a project", async () => {
    const user = userEvent.setup();
    setup("ssh://vps/home/me/app");
    await user.click(screen.getByRole("button", { name: "Add files and more" }));
    expect(screen.queryByRole("menuitem", { name: "Add folder" })).toBeNull();
  });

  it("turns Nyxs' tools and the installed plugins on and off from the Plugins submenu", async () => {
    state.settings = { allowComputerUse: false };
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "Add files and more" }));
    await user.hover(screen.getByRole("menuitem", { name: "Plugins" }));

    const plugin = await screen.findByRole("menuitemcheckbox", { name: /theme-examples/ });
    expect(screen.getByRole("menuitemcheckbox", { name: /Browser/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemcheckbox", { name: /Computer use/ }).getAttribute("aria-checked")).toBe("false");
    expect(plugin.getAttribute("aria-checked")).toBe("false");

    await user.click(screen.getByRole("menuitemcheckbox", { name: /Computer use/ }));
    expect(state.updates).toEqual([{ allowComputerUse: true }]);
    await user.click(plugin);
    await waitFor(() => expect(state.toggled).toEqual([["theme-examples@official", true]]));

    // The search box narrows the list.
    await user.type(screen.getByPlaceholderText("Search plugins"), "vid");
    expect(screen.getAllByRole("menuitemcheckbox").map((r) => r.textContent)).toEqual(["VVideo editor"]);
  });

  it("opens the Plugins page from Manage plugins", async () => {
    const opened: string[] = [];
    const on = (e: Event) => opened.push((e as CustomEvent<string>).detail);
    window.addEventListener("nyxs:open-section", on);
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("button", { name: "Add files and more" }));
    await user.click(screen.getByRole("menuitem", { name: "Plugins" }));
    await user.click(screen.getByRole("menuitem", { name: /Manage plugins/ }));
    expect(opened).toEqual(["customize"]);
    window.removeEventListener("nyxs:open-section", on);
  });
});
