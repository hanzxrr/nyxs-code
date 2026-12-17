// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const { AppearanceSettingsSection } = await import("../AppearanceSettingsSection");
const { getTranslations, setLanguage } = await import("@/lib/i18n");
const { getAppearance, APPEARANCE_KEY } = await import("@/lib/appearance");
const { THEME_KEY, getThemePreference, initTheme, resolveTheme, setThemePreference } = await import("@/lib/theme");
const { setCustomTheme } = await import("@/themes");

let systemDark = false;
let systemMoreContrast = false;
const contrastListeners = new Set<() => void>();

beforeAll(() => {
  setLanguage("en-US");
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("prefers-contrast") ? systemMoreContrast : query.includes("dark") && systemDark;
    },
    addEventListener: (_: string, fn: () => void) => {
      if (query.includes("prefers-contrast")) contrastListeners.add(fn);
    },
    removeEventListener: (_: string, fn: () => void) => contrastListeners.delete(fn),
  })) as unknown as typeof window.matchMedia;
  initTheme();
});

beforeEach(() => {
  localStorage.clear();
  // The app's own light and dark themes, without Nyxs' default picture theme over them.
  setCustomTheme(null);
  systemDark = false;
  systemMoreContrast = false;
});
afterEach(cleanup);

const ap = () => getTranslations("en-US").settings.appearancePane;
const systemLabel = () => getTranslations("en-US").codeSettings.motionSystem;

function pickContrast(view: ReturnType<typeof render>, name: string) {
  act(() => fireEvent.click(view.getByRole("button", { name: ap().contrast })));
  act(() => fireEvent.click(view.getByRole("menuitemradio", { name })));
}

describe("the contrast setting", () => {
  it("offers System and Increased, System by default", () => {
    const view = render(<AppearanceSettingsSection />);
    expect(view.getByRole("button", { name: ap().contrast }).textContent).toBe(systemLabel());
    expect(getAppearance().contrast).toBe("system");
  });

  it("Increased paints the high contrast theme of the chosen theme's mode and keeps the theme", () => {
    for (const [theme, painted] of [["light", "high-contrast-light"], ["pink", "high-contrast-light"], ["dark", "high-contrast-dark"]] as const) {
      setThemePreference(theme);
      const view = render(<AppearanceSettingsSection />);
      pickContrast(view, ap().contrastIncreased);
      expect(getThemePreference()).toBe(theme);
      expect(resolveTheme(theme)).toBe(painted);
      pickContrast(view, systemLabel());
      expect(resolveTheme(theme)).toBe(theme);
      cleanup();
    }
  });

  it("on the automatic theme, follows the system's light or dark mode", () => {
    setThemePreference("auto");
    const view = render(<AppearanceSettingsSection />);
    pickContrast(view, ap().contrastIncreased);
    expect(resolveTheme("auto")).toBe("high-contrast-light");
    systemDark = true;
    expect(resolveTheme("auto")).toBe("high-contrast-dark");
    expect(getThemePreference()).toBe("auto");
  });

  it("System turns high contrast on only while the system asks for it, and follows it live", () => {
    setThemePreference("dark");
    expect(resolveTheme("dark")).toBe("dark");
    systemMoreContrast = true;
    act(() => contrastListeners.forEach((fn) => fn()));
    expect(resolveTheme("dark")).toBe("high-contrast-dark");
    expect(document.documentElement.style.getPropertyValue("--bg-0")).toBe("#000000");
    systemMoreContrast = false;
    act(() => contrastListeners.forEach((fn) => fn()));
    expect(resolveTheme("dark")).toBe("dark");
    expect(document.documentElement.style.getPropertyValue("--bg-0")).not.toBe("#000000");
  });

  it("repaints the window when the setting changes", () => {
    setThemePreference("light");
    const view = render(<AppearanceSettingsSection />);
    pickContrast(view, ap().contrastIncreased);
    expect(document.documentElement.style.getPropertyValue("--bg-0")).toBe("#ffffff");
    expect(document.documentElement.style.getPropertyValue("--text-100")).toBe("#000000");
  });

  it("hides the theme colors card while high contrast is on", () => {
    setThemePreference("light");
    const view = render(<AppearanceSettingsSection />);
    const cs = getTranslations("en-US").codeSettings;
    const preset = () => view.queryByRole("button", { name: `${cs.lightThemeTitle}: ${cs.themePreset}` });
    expect(preset()).not.toBeNull();
    pickContrast(view, ap().contrastIncreased);
    expect(preset()).toBeNull();
    expect(view.getByRole("button", { name: ap().contrast }).textContent).toBe(ap().contrastIncreased);
  });
});

describe("a high contrast theme saved by an older version", () => {
  it("becomes its light or dark theme with Contrast set to Increased", () => {
    localStorage.setItem(THEME_KEY, "high-contrast-dark");
    expect(getThemePreference()).toBe("dark");
    expect(getAppearance().contrast).toBe("increased");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(resolveTheme("dark")).toBe("high-contrast-dark");
  });

  it("goes back to the theme it was turned on from", () => {
    localStorage.setItem(THEME_KEY, "high-contrast-light");
    localStorage.setItem("nyxs.theme.beforeHighContrast.v1", "pink");
    expect(getThemePreference()).toBe("pink");
    expect(localStorage.getItem("nyxs.theme.beforeHighContrast.v1")).toBeNull();
    expect(getAppearance().contrast).toBe("increased");
  });

  it("keeps the other appearance settings", () => {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ chatWidth: "wide" }));
    localStorage.setItem(THEME_KEY, "high-contrast-light");
    getThemePreference();
    expect(getAppearance()).toMatchObject({ chatWidth: "wide", contrast: "increased" });
  });
});
