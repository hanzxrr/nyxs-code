// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const setAutoUpdate = vi.fn(async () => {});
vi.mock("@/lib/plugins", () => ({
  ensureDefaultMarketplaces: async () => {},
  listMarketplaces: async () => [
    { name: "claude-plugins-official", autoUpdate: true, builtin: true },
    { name: "mine", autoUpdate: false, source: { source: "directory", path: "C:/plugins" } },
  ],
  describeSource: (s: { path?: string }) => s.path ?? "",
  isBuiltinMarketplace: (n: string) => n === "claude-plugins-official",
  refreshAllMarketplaces: async () => ({ refreshed: [], failed: [] }),
  removeMarketplace: async () => {},
  setAutoUpdate,
}));
const openSection = vi.fn();
vi.mock("@/lib/sections", () => ({ openSection: (s: string) => openSection(s) }));

const item = (key: string, name: string, extra: Record<string, unknown>) => ({ key, name, description: "", keywords: [], enabled: true, ...extra });
vi.mock("@/components/customize/usePluginsData", () => ({
  notifyPluginsChanged: () => {},
  usePluginsData: () => ({
    error: null,
    setError: () => {},
    items: [
      item("plugin:github@mp", "github", { kind: "plugin", group: "mp" }),
      item("plugin:old@mp", "old-plugin", { kind: "plugin", group: "mp", enabled: false }),
      item("skill:user:notes", "notes", { kind: "skill", group: "user" }),
      ...["pdf", "docx", "xlsx", "pptx"].map((n) => item(`skill:builtin:${n}`, n, { kind: "skill", group: "builtin" })),
    ],
  }),
}));
vi.mock("@/components/customize/useConnectors", () => ({
  useConnectors: () => ({ servers: [{ id: "gmail", name: "Gmail", url: "https://gmail.example", enabled: true }], configServers: [], error: null }),
}));
vi.mock("@/components/customize/useWhatsAppConnector", () => ({ useWhatsAppConnector: () => ({ enabled: false }), WHATSAPP_CONNECTOR: { name: "WhatsApp" } }));
vi.mock("@/components/customize/connectorData", () => ({ catalogEntryFor: (s: { id: string }) => (s.id === "gmail" ? { description: "Mail" } : undefined) }));
vi.mock("@/components/customize/PluginsHome", () => ({
  YourConnector: ({ server }: { server: { name: string } }) => <div data-row>{server.name}</div>,
  YourPlugin: ({ item }: { item: { name: string } }) => <div data-row>{item.name}</div>,
  YourWhatsApp: () => <div data-row>WhatsApp</div>,
}));

const { PluginsPanel } = await import("../PluginsPanel");
const { getTranslations } = await import("@/lib/i18n");
const tr = getTranslations("en-US");
const t = tr.settings.pluginsPane;

afterEach(cleanup);
const group = (name: string) => screen.getByRole("heading", { level: 3, name }).closest("section")!;
const names = (el: HTMLElement) => [...el.querySelectorAll("[data-row]")].map((r) => r.textContent);

describe("Settings › Plugins", () => {
  it("lists the user's own, active first, turned off apart, the built-in skills folded", async () => {
    render(<PluginsPanel />);
    await act(async () => {});
    expect(names(group(t.active))).toEqual(["Gmail", "github", "notes"]);
    expect(names(group(t.inactive))).toEqual(["old-plugin"]);
    const included = screen.getByRole("button", { name: t.included.replace("{names}", "pdf, docx, xlsx").replace("{count}", "1") });
    expect(screen.queryByText("pptx")).toBeNull();
    fireEvent.click(included);
    expect(screen.getByText("pptx")).toBeTruthy();
  });

  it("filters by name, by kind and to the ones the user made", async () => {
    render(<PluginsPanel />);
    await act(async () => {});
    fireEvent.change(screen.getByRole("textbox", { name: t.filterPlaceholder }), { target: { value: "git" } });
    expect(names(group(t.active))).toEqual(["github"]);
    fireEvent.change(screen.getByRole("textbox", { name: t.filterPlaceholder }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("radio", { name: tr.customizePage.connectors }));
    expect(names(group(t.active))).toEqual(["Gmail"]);
    fireEvent.click(screen.getByRole("radio", { name: tr.customizePage.filterAll }));
    fireEvent.click(screen.getByRole("button", { name: t.filter }));
    fireEvent.click(screen.getByText(t.createdByYou));
    expect(names(group(t.active))).toEqual(["notes"]);
  });

  it("sends to the Plugins page to add more", async () => {
    render(<PluginsPanel />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: t.browseMore }));
    expect(openSection).toHaveBeenCalledWith("customize");
  });

  it("lists the marketplaces; only the user's own can change or go", async () => {
    render(<PluginsPanel />);
    await act(async () => {});
    const m = group(t.marketplaces);
    const official = within(m).getByRole("switch", { name: `${t.autoUpdate}: claude-plugins-official` }) as HTMLButtonElement;
    expect(official.disabled).toBe(true);
    fireEvent.click(within(m).getByRole("switch", { name: `${t.autoUpdate}: mine` }));
    await act(async () => {});
    expect(setAutoUpdate).toHaveBeenCalledWith("mine", true);
    expect(within(m).getAllByRole("button", { name: tr.pluginsPanel.removeMarketplace })).toHaveLength(1);
  });
});
