import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FakeBackend } from "./fakeBackend";

const state = vi.hoisted(() => {
  (globalThis as Record<string, unknown>).window = { __TAURI_INTERNALS__: {} };
  return { backend: null as FakeBackend | null, enabled: [] as string[] };
});

vi.mock("@/lib/ipc", () => ({
  invoke: (cmd: string, args?: Record<string, unknown>) => state.backend!.handle(cmd, args),
}));
vi.mock("@tauri-apps/api/path", () => ({ homeDir: async () => state.backend!.home }));
vi.mock("@/lib/plugins/pluginSettings", () => ({
  getEnabledPlugins: async () => state.enabled,
  setPluginEnabled: async (id: string, on: boolean) => {
    state.enabled = on ? [...new Set([...state.enabled, id])] : state.enabled.filter((x) => x !== id);
  },
}));
vi.mock("@/lib/settingsRuntime", async (original) => ({
  ...(await original<typeof import("@/lib/settingsRuntime")>()),
  getSettingsForSource: async () => ({}),
}));
vi.mock("@/lib/secureStore", () => ({ getSecret: async () => null, setSecret: async () => {} }));

import { createFakeBackend } from "./fakeBackend";
import { readInstalled } from "../install";
import { installedPluginsPath, pluginInstallDir, writeJsonFile } from "../paths";

const MARKETPLACE = "claude-plugins-official";
const EXAMPLES = `theme-examples@${MARKETPLACE}`;
const OURS = `nyxs-themes@${MARKETPLACE}`;
const OTHER = `code-review@${MARKETPLACE}`;

/** Installs a plugin as an earlier release would have: its folder, its entry, turned on. */
async function seed(name: string): Promise<string> {
  const dest = await pluginInstallDir(MARKETPLACE, name, "1.0.0");
  await state.backend!.handle("agent_write_file", { path: `${dest}/.claude-plugin/plugin.json`, content: JSON.stringify({ name, version: "1.0.0" }) });
  const file = await readInstalled();
  file.plugins.push({ id: `${name}@${MARKETPLACE}`, plugin: name, marketplace: MARKETPLACE, version: "1.0.0", installLocation: dest, installedAt: 1 });
  await writeJsonFile(await installedPluginsPath(), file);
  state.enabled.push(`${name}@${MARKETPLACE}`);
  return dest;
}

const start = async () => {
  vi.resetModules();
  await (await import("../retiredPlugins")).retirePlugins();
};

describe("the /custom-theme plugins earlier releases installed", () => {
  beforeAll(() => {
    state.backend = createFakeBackend();
  });
  afterAll(() => state.backend!.cleanup());

  it("are uninstalled on the first start, folders and all, and other plugins stay", async () => {
    const examples = await seed("theme-examples");
    const ours = await seed("nyxs-themes");
    await seed("code-review");
    await start();
    const ids = (await readInstalled()).plugins.map((p) => p.id);
    expect(ids).toEqual([OTHER]);
    expect(fs.existsSync(examples)).toBe(false);
    expect(fs.existsSync(ours)).toBe(false);
    expect(state.enabled).toEqual([OTHER]);
  });

  it("leave a copy the user installs again afterwards alone", async () => {
    await seed("theme-examples");
    await start();
    expect((await readInstalled()).plugins.map((p) => p.id).sort()).toEqual([OTHER, EXAMPLES].sort());
    expect(state.enabled).toContain(EXAMPLES);
    expect(state.enabled).not.toContain(OURS);
  });
});
