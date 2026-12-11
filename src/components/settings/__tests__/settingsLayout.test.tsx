// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/lib/useSettings", () => ({ useSettings: () => ({ settings: {}, update: vi.fn() }) }));

const { NAV, resolveSection } = await import("../settingsNav");
const { CodeSettingsSection } = await import("../CodeSettingsSection");
const { getTranslations } = await import("@/lib/i18n");

afterEach(cleanup);

describe("the Settings menu", () => {
  it("is grouped as Claude's desktop app groups it: account, the assistant, plugins and code, the app", () => {
    expect(NAV.map((g) => g.items.map((i) => i.id))).toEqual([
      ["cuenta", "providers", "uso"],
      ["apariencia", "tunyxs", "capacidades", "notificaciones", "privacidad"],
      ["extensiones", "code"],
      ["escritorio"],
    ]);
  });

  it("still opens old links where their settings went", () => {
    expect(resolveSection("general")).toEqual({ section: "apariencia" });
    expect(resolveSection("nube")).toEqual({ section: "code", anchor: "cloud" });
    expect(resolveSection("musica")).toEqual({ section: "capacidades", anchor: "music" });
    expect(resolveSection("acerca")).toEqual({ section: "escritorio" });
    expect(resolveSection("code")).toEqual({ section: "code" });
    expect(resolveSection("nonsense")).toEqual({ section: "providers" });
  });
});

describe("Settings › Nyxs Code", () => {
  const t = getTranslations("en-US");

  it("opens settings.json for what it doesn't show", () => {
    render(<CodeSettingsSection />);
    expect(screen.getByText("settings.json")).toBeTruthy();
    expect(screen.getByRole("button", { name: t.codeSettings.settingsJsonEdit })).toBeTruthy();
  });

  it("leaves the internal switches to settings.json", () => {
    render(<CodeSettingsSection />);
    const switches = screen.getAllByRole("switch").map((s) => s.getAttribute("aria-label"));
    // Language servers, the parallel agents cap and isolated sub-agents are no longer rows.
    expect(switches.some((l) => /language server|LSP/i.test(l ?? ""))).toBe(false);
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByText(t.codeSettings.comingSoon)).toBeNull();
  });

  it("follows Claude's group order", () => {
    render(<CodeSettingsSection />);
    const groups = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    const cs = t.codeSettings;
    const order = [cs.yourConfigTitle, t.settings.code, cs.pullRequestsTitle, cs.toolsTitle, cs.localDevTitle, cs.sleepTitle];
    expect(groups.filter((g) => order.includes(g ?? ""))).toEqual(order);
  });
});
