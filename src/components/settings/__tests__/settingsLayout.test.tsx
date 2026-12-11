// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/lib/useSettings", () => ({ useSettings: () => ({ settings: {}, update: vi.fn() }) }));

const { NAV, resolveSection } = await import("../settingsNav");
const { CodeSettingsSection } = await import("../CodeSettingsSection");
const { getTranslations } = await import("@/lib/i18n");

afterEach(cleanup);

describe("the Settings menu", () => {
  it("groups account, the assistant, plugins and code, and the app", () => {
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
    expect(screen.getByRole("button", { name: `${t.settings.codePane.edit} settings.json` })).toBeTruthy();
  });

  it("leaves the internal switches to settings.json", () => {
    render(<CodeSettingsSection />);
    const switches = screen.getAllByRole("switch").map((s) => s.getAttribute("aria-label"));
    // Language servers, the parallel agents cap and isolated sub-agents are no longer rows.
    expect(switches.some((l) => /language server|LSP/i.test(l ?? ""))).toBe(false);
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByText(t.codeSettings.comingSoon)).toBeNull();
  });

  it("orders its groups from your configuration to cloud environments", () => {
    render(<CodeSettingsSection />);
    // A heading may carry a "Local only" tag after its name.
    const local = t.settings.codePane.localOnly;
    const groups = screen.getAllByRole("heading", { level: 3 }).map((h) => (h.textContent ?? "").replace(local, ""));
    const p = t.settings.codePane;
    const order = [p.yourSetup, t.settings.code, p.pullRequests, p.tools, p.localDev, p.sleep];
    expect(groups.filter((g) => order.includes(g))).toEqual(order);
  });
});
