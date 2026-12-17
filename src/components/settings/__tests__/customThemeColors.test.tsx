// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/plugins/retiredPlugins", () => ({ retirePlugins: () => Promise.resolve() }));
vi.mock("@/lib/mods/io", () => ({
  modHost: {
    activate: () => {}, subscribe: () => () => {}, getVersion: () => 1,
    theme: () => null, isLookKnown: () => true, commands: () => [],
  },
  setReservedCommands: () => {},
  setSessionInfoSource: () => {},
}));

const { AppearanceSettingsSection } = await import("../AppearanceSettingsSection");
const { getTranslations, setLanguage } = await import("@/lib/i18n");
const { useMods } = await import("@/lib/mods/useMods");
const { paintModTheme } = await import("@/lib/mods/paint");
const { getThemePreference, setThemePreference } = await import("@/lib/theme");
const { applyPreset, getThemeColors } = await import("@/lib/themeColors");
const { setCustomTheme } = await import("@/themes");
const cs = getTranslations("en-US").codeSettings;

function Settings() {
  useMods({ activeId: null, workspace: null, chats: [], reservedCommands: [], themed: true });
  return <AppearanceSettingsSection />;
}

beforeEach(() => {
  localStorage.clear();
  setLanguage("en-US");
  setCustomTheme(null);
  setThemePreference("dark");
});
afterEach(() => {
  cleanup();
  paintModTheme(null);
});

describe("custom theme colors", () => {
  it("selects the sun or moon with the picture and restores the saved mode after clearing it", () => {
    setThemePreference("auto");
    const view = render(<Settings />);
    const labels = getTranslations("en-US").settings.appearance;
    const radio = (name: string) => view.getByRole("radio", { name });
    const selected = (name: string) => expect(radio(name).getAttribute("aria-checked")).toBe("true");
    const pick = (name: string) => fireEvent.click(radio(name));
    pick("Cerezos de Medianoche");
    selected(labels.dark);
    pick("Tinta y Arce");
    selected(labels.light);
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--bg-100")).toBe("#fffdfb");
    pick(labels.light);
    selected("Tinta y Arce");
    expect(getThemePreference()).toBe("auto");
    pick(getTranslations("en-US").settings.appearancePane.customThemeNone);
    selected(labels.auto);
    pick("Tinta y Arce");
    pick(labels.dark);
    selected(labels.dark);
    selected(getTranslations("en-US").settings.appearancePane.customThemeNone);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("edits a picture's palette live, remembers it separately and restores the ordinary preset", () => {
    applyPreset("dark", "dracula");
    const ordinary = getThemeColors();
    const view = render(<Settings />);
    const pick = (name: string) => fireEvent.click(view.getByRole("radio", { name }));
    const field = (label: string) => view.getByLabelText(`${cs.darkThemeTitle}: ${label} (hex)`) as HTMLInputElement;
    const css = (key: string) => document.documentElement.style.getPropertyValue(key).toUpperCase();
    pick("Santuario de Oro");
    expect([cs.themeBackground, cs.themeForeground, cs.themeAccent].map((key) => field(key).value)).toEqual(["100F0E", "FFF6E6", "E5B461"]);
    fireEvent.change(field(cs.themeBackground), { target: { value: "#182838" } });
    fireEvent.change(field(cs.themeForeground), { target: { value: "cceeff" } });
    fireEvent.change(view.getByLabelText(`${cs.darkThemeTitle}: ${cs.themeAccent}`), { target: { value: "#33ddee" } });
    expect(["--bg-0", "--text-100", "--accent", "--mod-glass-tint"].map(css)).toEqual(["#182838", "#CCEEFF", "#33DDEE", "#182838"]);
    pick("Eclipse de Plata");
    expect(field(cs.themeAccent).value).toBe("9BAEE6");
    pick("Santuario de Oro");
    expect(field(cs.themeAccent).value).toBe("33DDEE");
    fireEvent.click(view.getByRole("button", { name: cs.resetThemeColors }));
    expect(css("--accent")).toBe("#E5B461");
    expect(css("--bg-100")).toBe("#201D19");
    act(() => setCustomTheme(null));
    expect(getThemeColors()).toEqual(ordinary);
    expect(css("--bg-0")).toBe(ordinary.dark.background);
    expect(css("--accent")).toBe(ordinary.dark.accent);
  });

  it("uses the picture's mode even over pink and keeps presets local to that picture", () => {
    setThemePreference("pink");
    setCustomTheme("tinta-y-arce");
    const view = render(<Settings />);
    const select = view.getByRole("button", { name: `${cs.lightThemeTitle}: ${cs.themePreset}` });
    expect(select.textContent).toBe("Tinta y Arce");
    fireEvent.click(select);
    fireEvent.click(view.getByRole("menuitemradio", { name: "Solarized Light" }));
    expect(document.documentElement.style.getPropertyValue("--bg-0")).toBe("#FAF4E5");
    expect(getThemeColors().light.preset).toBe("nyxs");
    fireEvent.click(select);
    fireEvent.click(view.getByRole("menuitemradio", { name: "Tinta y Arce" }));
    expect(document.documentElement.style.getPropertyValue("--bg-0")).toBe("#fbf8f6");
  });
});
