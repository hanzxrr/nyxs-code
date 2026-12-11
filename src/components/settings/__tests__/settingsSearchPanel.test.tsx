// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// The pages are stand-ins drawing one row each with the real row component, so the test is about
// the search box taking you to the right page and row, not about the pages themselves.
vi.mock("../AppearanceSettingsSection", async () => {
  const { PaneGroup, PaneRow } = await import("../settingsControls");
  const { getTranslations } = await import("@/lib/i18n");
  const t = getTranslations("en-US");
  return { AppearanceSettingsSection: () => <PaneGroup title="General"><PaneRow label={t.settings.appearancePane.theme} /></PaneGroup> };
});
vi.mock("../CodeSettingsSection", async () => {
  const { PaneGroup, PaneRow } = await import("../settingsControls");
  const { getTranslations } = await import("@/lib/i18n");
  const t = getTranslations("en-US");
  return { CodeSettingsSection: () => <PaneGroup title="Code"><PaneRow label={t.settings.codePane.worktreeLocation} /></PaneGroup> };
});
vi.mock("../ProvidersSection", () => ({ ProvidersSection: () => <p>providers page</p> }));
vi.mock("../AccountSection", () => ({ AccountSection: () => null }));
vi.mock("../YourNyxsSection", () => ({ YourNyxsSection: () => null }));
vi.mock("../CapabilitiesSection", () => ({ CapabilitiesSection: () => null }));
vi.mock("../NotificationsSection", () => ({ NotificationsSection: () => null }));
vi.mock("../PrivacySection", () => ({ PrivacySection: () => null }));
vi.mock("../DesktopAppSection", () => ({ DesktopAppSection: () => null }));
vi.mock("../usage/UsageSection", () => ({ UsageSection: () => null }));
vi.mock("../ConnectorDirectory", () => ({ ConnectorDirectory: () => null, McpServersSection: () => null }));
vi.mock("@/components/PluginsPanel", () => ({ PluginsPanel: () => null }));

const { SettingsPanel } = await import("../../SettingsPanel");
const { getTranslations } = await import("@/lib/i18n");
const { loadSettings } = await import("@/lib/settings");
const DEFAULT_SETTINGS = loadSettings();

afterEach(cleanup);

describe("picking a settings search result", () => {
  const t = getTranslations("en-US");

  it("opens the row's page and lights the row up", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout"] });
    try {
      render(<SettingsPanel open settings={DEFAULT_SETTINGS} onClose={vi.fn()} onChange={vi.fn()} />);
      expect(screen.getByText("providers page")).toBeTruthy();
      const box = screen.getByRole("combobox", { name: t.settings.searchSettingsLabel });
      fireEvent.focus(box);
      fireEvent.change(box, { target: { value: t.settings.codePane.worktreeLocation } });
      // The first choice is the page, the second its row.
      fireEvent.keyDown(box, { key: "ArrowDown" });
      fireEvent.keyDown(box, { key: "Enter" });
      await act(async () => { vi.advanceTimersByTime(50); });
      const row = screen.getByText(t.settings.codePane.worktreeLocation).closest("[data-setting-row]")!;
      expect(row.classList.contains("setting-flash")).toBe(true);
      expect(screen.getByRole("button", { name: t.settings.code }).getAttribute("aria-current")).toBe("page");
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(row.classList.contains("setting-flash")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a page picked by its name", () => {
    render(<SettingsPanel open settings={DEFAULT_SETTINGS} onClose={vi.fn()} onChange={vi.fn()} />);
    const box = screen.getByRole("combobox", { name: t.settings.searchSettingsLabel });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "apariencia" } });
    // English names only: nothing for a Spanish word in an English app.
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    fireEvent.change(box, { target: { value: t.settings.appearanceNav.toUpperCase() } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByText(t.settings.appearancePane.theme)).toBeTruthy();
  });
});
