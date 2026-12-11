// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const { AppearanceSettingsSection } = await import("../AppearanceSettingsSection");
const { getTranslations, setLanguage } = await import("@/lib/i18n");
const { APPEARANCE_KEY, getAppearance, initAppearance } = await import("@/lib/appearance");

beforeAll(() => {
  setLanguage("en-US");
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});
beforeEach(() => localStorage.clear());
afterEach(cleanup);

const ap = () => getTranslations("en-US").settings.appearancePane;
const rootVar = (name: string) => document.documentElement.style.getPropertyValue(name);

describe("the code font size setting", () => {
  it("offers 11 to 20 px with 13 px as the default", () => {
    const view = render(<AppearanceSettingsSection />);
    const button = view.getByRole("button", { name: ap().codeFontSize });
    expect(button.textContent).toBe("Default · 13 px");
    act(() => fireEvent.click(button));
    expect(view.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([
      "11 px", "12 px", "Default · 13 px", "14 px", "15 px", "16 px", "18 px", "20 px",
    ]);
  });

  it("sets the size code is drawn at, and a pixel less for diffs and tool output", () => {
    initAppearance();
    expect(rootVar("--code-font-size")).toBe("13px");
    const view = render(<AppearanceSettingsSection />);
    act(() => fireEvent.click(view.getByRole("button", { name: ap().codeFontSize })));
    act(() => fireEvent.click(view.getByRole("menuitemradio", { name: "18 px" })));
    expect(getAppearance().codeFontSize).toBe(18);
    expect(rootVar("--code-font-size")).toBe("18px");
    expect(rootVar("--code-font-size-sm")).toBe("17px");
  });

  it("falls back to 13 px when the saved size isn't one of the choices", () => {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ codeFontSize: 7 }));
    expect(getAppearance().codeFontSize).toBe(13);
  });
});

describe("the scroll to the bottom on send setting", () => {
  it("is on by default and can be turned off", () => {
    const view = render(<AppearanceSettingsSection />);
    const toggle = view.getByRole("switch", { name: ap().scrollOnSend });
    expect(getAppearance().scrollOnSend).toBe(true);
    act(() => fireEvent.click(toggle));
    expect(getAppearance().scrollOnSend).toBe(false);
  });
});
