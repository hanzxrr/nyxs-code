import { describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

const { setPluginEnabled } = await import("../pluginSettings");
const { LocalizedError } = await import("@/lib/localizedError");
const { getTranslations } = await import("@/lib/i18n");

describe("plugin settings", () => {
  it("refuse a change when the settings can't be read, saying so, and write nothing", async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "nyxs_read_settings") throw "Couldn't read settings.json: the file is in use";
      return null;
    });
    const caught = await setPluginEnabled("p@m", true).catch((e: unknown) => e);
    expect(caught).toBeInstanceOf(LocalizedError);
    const err = caught as InstanceType<typeof LocalizedError>;
    expect(err.key).toBe("settingsUnreadable");
    expect(err.text(getTranslations("en-US"))).toContain("the file is in use");
    expect(invoke.mock.calls.map((c) => c[0])).toEqual(["nyxs_read_settings"]);
  });
});
