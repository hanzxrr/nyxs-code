import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, string>();
const mtimes = new Map<string, number>();
let clock = 1;
/** Runs once, right before the next write reaches the disk. */
let beforeWrite: (() => void) | null = null;
/** Holds the next read of the user's file: it answers what it saw, but only once released. */
let heldRead: Promise<void> | null = null;

const HOME = "C:/Users/me";
const USER = `${HOME}/.nyxs/settings.json`;
const A = "E:/a";
const B = "E:/b";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    const path = String(args.path ?? "").replace(/\\/g, "/");
    if (cmd === "agent_read_text") {
      const text = files.get(path) ?? null;
      if (path === USER && heldRead) {
        const held = heldRead;
        heldRead = null;
        await held;
      }
      return text;
    }
    if (cmd === "agent_file_mtime") return mtimes.get(path) ?? null;
    if (cmd === "agent_file_stamps") {
      return (args.paths as string[]).map((p) => {
        const key = String(p).replace(/\\/g, "/");
        return mtimes.has(key) ? { mtime: mtimes.get(key), size: files.get(key)?.length ?? 0 } : null;
      });
    }
    if (cmd === "agent_write_file") {
      const edit = beforeWrite;
      beforeWrite = null;
      edit?.();
      if (args.expectedMtime !== undefined && args.expectedMtime !== mtimes.get(path)) throw "the file changed on disk";
      put(path, String(args.content));
      return "OK";
    }
    return null;
  }),
}));
const setSecret = vi.fn(async () => {});
vi.mock("@/lib/secureStore", () => ({ getSecret: async () => null, setSecret }));

function put(path: string, content: string): void {
  files.set(path, content);
  mtimes.set(path, ++clock);
}

const onDisk = (path = USER) => JSON.parse(files.get(path)!) as Record<string, unknown>;

let rt: typeof import("@/lib/settingsRuntime");
let plugins: typeof import("../pluginSettings");
let config: typeof import("../userConfig");
let safe: typeof import("@/lib/safeJsonFile");
let LocalizedError: typeof import("@/lib/localizedError").LocalizedError;
let getTranslations: typeof import("@/lib/i18n").getTranslations;

beforeAll(async () => {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {}, __NYXS_HOME__: HOME, dispatchEvent: () => true });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  safe = await import("@/lib/safeJsonFile");
  rt = await import("@/lib/settingsRuntime");
  plugins = await import("../pluginSettings");
  config = await import("../userConfig");
  ({ LocalizedError } = await import("@/lib/localizedError"));
  ({ getTranslations } = await import("@/lib/i18n"));
});

async function start(settings: unknown): Promise<void> {
  put(USER, typeof settings === "string" ? settings : JSON.stringify(settings));
  rt.resetSettingsCache();
  await rt.getMergedSettings();
}

beforeEach(() => {
  files.clear();
  mtimes.clear();
  beforeWrite = null;
  heldRead = null;
  setSecret.mockClear();
  safe.resetWriteBlocks();
  rt.setSettingsWorkspace(null);
});

describe("a plugin and a setting changed before the next poll", () => {
  it("are both kept, on disk and in memory", async () => {
    await start({ model: "a", enabledPlugins: ["old@m"] });
    await plugins.setPluginEnabled("new@m", true);
    expect(rt.getMergedSnapshot().enabledPlugins).toEqual(["old@m", "new@m"]);
    await rt.updateSettingsForSource("user", { promptSuggestions: false });
    const expected = { model: "a", enabledPlugins: ["old@m", "new@m"], promptSuggestions: false };
    expect(onDisk()).toEqual(expected);
    expect(rt.getMergedSnapshot()).toEqual(expected);
  });

  it("are both kept when they're made at the same time", async () => {
    await start({});
    await Promise.all([
      plugins.setPluginEnabled("a@m", true),
      rt.updateSettingsForSource("user", { model: "x" }),
      plugins.setPluginEnabled("b@m", true),
    ]);
    expect(onDisk()).toEqual({ enabledPlugins: ["a@m", "b@m"], model: "x" });
  });
});

describe("saving the settings", () => {
  it("keeps what was edited by hand since the last read, unknown keys too", async () => {
    await start({ model: "a" });
    put(USER, JSON.stringify({ model: "b", mine: { x: 1 }, permissions: { deny: ["Bash(rm:*)"] } }));
    await rt.updateSettingsForSource("user", { permissions: { autoApproveReadOnly: false } } as never);
    const expected = { model: "b", mine: { x: 1 }, permissions: { deny: ["Bash(rm:*)"], autoApproveReadOnly: false } };
    expect(onDisk()).toEqual(expected);
    expect(rt.getMergedSnapshot()).toEqual(expected);
  });

  it("starts again from the file when it's edited between the read and the write", async () => {
    await start({ model: "a" });
    beforeWrite = () => put(USER, JSON.stringify({ model: "a", mine: 1 }));
    await plugins.setPluginEnabled("p@m", true);
    expect(onDisk()).toEqual({ model: "a", mine: 1, enabledPlugins: ["p@m"] });
  });

  it("goes on after a save that failed", async () => {
    await start("{ broken");
    await expect(rt.updateSettingsForSource("user", { model: "x" })).rejects.toBeInstanceOf(safe.UnreadableFileError);
    put(USER, JSON.stringify({ mine: 1 }));
    await rt.updateSettingsForSource("user", { model: "x" });
    expect(onDisk()).toEqual({ mine: 1, model: "x" });
  });

  it.each(["{ broken", "[]"])("never replaces a file that breaks while the app runs (%s)", async (text) => {
    await start({ model: "a" });
    put(USER, text);
    await expect(rt.updateSettingsForSource("user", { model: "b" })).rejects.toBeInstanceOf(safe.UnreadableFileError);
    expect(files.get(USER)).toBe(text);
    expect(rt.getMergedSnapshot().model).toBe("a");
  });

  it.each(["load", "poll"])("isn't undone in memory by a %s that read the file before it", async (kind) => {
    await start({ model: "a" });
    if (kind === "poll") put(USER, JSON.stringify({ model: "hand" }));
    let release = () => {};
    heldRead = new Promise((r) => (release = r));
    let reading: Promise<unknown>;
    if (kind === "poll") reading = rt.pollForChanges();
    else {
      rt.resetSettingsCache();
      reading = rt.getMergedSettings();
    }
    await vi.waitFor(() => expect(heldRead).toBeNull());
    const saving = rt.updateSettingsForSource("user", { model: "b" });
    // A poll doesn't hold a save; a load does, so it's let go first.
    if (kind === "poll") await saving;
    release();
    await Promise.all([reading, saving]);
    expect(rt.getMergedSnapshot().model).toBe("b");
  });

  it("writes to the project that was open when it was asked for", async () => {
    await start({});
    rt.setSettingsWorkspace(A);
    await rt.getMergedSettings();
    const saving = rt.updateSettingsForSource("project", { model: "for-a" });
    rt.setSettingsWorkspace(B);
    await saving;
    expect(onDisk(`${A}/.nyxs/settings.json`)).toEqual({ model: "for-a" });
    expect(files.has(`${B}/.nyxs/settings.json`)).toBe(false);
    expect((await rt.getMergedSettings()).model).toBeUndefined();
  });

  it("creates the file to open only when there's none", async () => {
    rt.resetSettingsCache();
    await rt.ensureUserSettingsFile();
    expect(onDisk()).toEqual({});
    put(USER, "{ broken");
    await rt.ensureUserSettingsFile();
    expect(files.get(USER)).toBe("{ broken");
  });
});

describe("plugin settings", () => {
  const manifest = {
    name: "p",
    userConfig: { url: { type: "string" }, team: { type: "string" }, token: { type: "string", sensitive: true } },
  } as never;

  it("replace the plugin's options and leave the other plugins' alone", async () => {
    await start({ pluginConfig: { "p@m": { url: "u", team: "t" }, "q@m": { k: 1 } } });
    await config.setPluginConfig("p@m", manifest, { url: "v", team: "", token: "s" });
    expect(onDisk()).toEqual({ pluginConfig: { "p@m": { url: "v" }, "q@m": { k: 1 } } });
    expect(setSecret).toHaveBeenCalledWith("plugin:p@m:token", "s");
    await config.setPluginConfig("p@m", manifest, {});
    expect(onDisk()).toEqual({ pluginConfig: { "q@m": { k: 1 } } });
  });

  it("refuse a change when the settings can't be read, saying so, and write nothing", async () => {
    await start("{ broken");
    const caught = await plugins.setPluginEnabled("p@m", true).catch((e: unknown) => e);
    expect(caught).toBeInstanceOf(LocalizedError);
    const err = caught as InstanceType<typeof LocalizedError>;
    expect(err.key).toBe("settingsUnreadable");
    expect(err.text(getTranslations("en-US"))).toContain("invalid JSON");
    await expect(config.setPluginConfig("p@m", manifest, { token: "s" })).rejects.toBeInstanceOf(LocalizedError);
    expect(setSecret).not.toHaveBeenCalled();
    expect(files.get(USER)).toBe("{ broken");
  });
});
