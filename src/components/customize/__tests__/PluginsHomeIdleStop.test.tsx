// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PluginsHome } from "@/components/customize/PluginsHome";
import { NO_FILTER } from "@/components/customize/connectorData";
import type { Connectors } from "@/components/customize/useConnectors";
import type { McpServer, McpServerStatus } from "@/lib/mcp";
import { getTranslations } from "@/lib/i18n";

vi.mock("@/lib/secureStore", () => ({ getSecret: async () => null, setSecret: async () => {} }));

const t = getTranslations("en-US");
const idle = t.settings.connectorDetail.mcpStatus;
afterEach(cleanup);

const local: McpServer = { id: "fs", name: "Files server", transport: "stdio", url: "", command: "npx", args: ["-y", "server-files"], enabled: true };
const remote: McpServer = { id: "web", name: "Web server", url: "https://mcp.example.com/mcp", enabled: true };

function setup(servers: McpServer[], statuses: Record<string, McpServerStatus> = {}) {
  const connectors = {
    servers,
    configServers: [],
    statuses,
    installedUrls: new Set(),
    serverFor: () => undefined,
    toggle: vi.fn(),
    remove: vi.fn(),
    retry: vi.fn(),
    setIdleStop: vi.fn(),
  } as unknown as Connectors;
  render(
    <PluginsHome
      scope="connectors"
      query=""
      filter={NO_FILTER}
      onClearFilter={() => {}}
      view={null}
      onView={() => {}}
      connectors={connectors}
      items={[]}
      catalog={[]}
      marketplaces={[]}
      onOpenConnector={() => {}}
      onOpenWhatsApp={() => {}}
      onOpenPlugin={() => {}}
      onOpenCatalogPlugin={() => {}}
      error={null}
      onError={() => {}}
    />,
  );
  return connectors;
}

async function openMenu(name: string) {
  const row = screen.getByText(name).closest("div")!.parentElement!.parentElement!;
  const buttons = Array.from(row.querySelectorAll("button")).filter((b) => b.getAttribute("aria-label") === t.customizePage.moreOptions);
  fireEvent.click(buttons[buttons.length - 1]);
  await act(async () => {});
}

describe("a local MCP server in Your plugins", () => {
  it("offers to stop it after going unused, from its menu", async () => {
    const connectors = setup([local]);
    await openMenu("Files server");
    expect(screen.getByText(idle.idleStopLabel)).toBeTruthy();
    expect(screen.getByText(idle.idleStopNote)).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: idle.idleStopAfter.replace("{minutes}", "30") }));
    expect(connectors.setIdleStop).toHaveBeenCalledWith("fs", 30);
  });

  it("doesn't offer it for a remote server", async () => {
    setup([remote]);
    await openMenu("Web server");
    expect(screen.queryByText(idle.idleStopLabel)).toBeNull();
  });

  it("says when a stopped server is resting", () => {
    setup([local], { fs: { state: "asleep", toolCount: 4, at: 0 } });
    expect(screen.getByText(idle.asleep.replace("{count}", "4"))).toBeTruthy();
  });
});
