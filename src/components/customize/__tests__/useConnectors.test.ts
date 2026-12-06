import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectorCatalogEntry, McpServer } from "@/lib/mcp";

// The store these tests drive: what the page reads at start and what it saves back.
let stored: McpServer[] = [];
/** The token the keychain holds for the connector. */
let token: string | null = null;
/** Whether the keychain keeps what the sign-in hands it (a locked one doesn't). */
let savesToken = true;
const saved = vi.fn();

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));
vi.mock("@/lib/plugins/paths", () => ({ isTauri: false }));
vi.mock("@/lib/i18n", () => ({ localizedError: (e: unknown) => String((e as Error)?.message ?? e) }));
vi.mock("@/lib/mcp", () => ({
  loadMcpServers: () => stored,
  saveMcpServers: (next: McpServer[]) => {
    stored = next;
    saved(next);
  },
  loadMergedMcpServers: () => [],
  probeMcpServers: async () => {},
  stopMcpServer: async () => {},
  applyMcpIdleStop: async () => {},
  getMcpStatuses: () => ({}),
  subscribeMcpStatuses: () => () => {},
  setOAuthClient: () => {},
}));
vi.mock("@/lib/connectorTokens", () => ({
  connectorAccessToken: async () => token,
  saveConnectorTokens: async () => {
    if (savesToken) token = "access-token";
  },
  forgetConnectorTokens: async () => {},
}));
vi.mock("@/lib/mcpOAuth", () => ({
  OAuthCancelledError: class OAuthCancelledError extends Error {},
  runMcpOAuth: vi.fn(async () => ({
    accessToken: "access-token",
    tokenEndpoint: "https://mcp.vidiq.com/mcp/token",
    resource: "https://mcp.vidiq.com/mcp",
  })),
}));

const vidIQ: ConnectorCatalogEntry = {
  name: "vidIQ",
  url: "https://mcp.vidiq.com/mcp",
  description: "Research YouTube channels, videos and keywords with vidIQ.",
  auth: "oauth",
};

/** The page's module, fresh: its connector list is read once, when it first loads. */
async function page(servers: McpServer[]) {
  stored = servers;
  vi.resetModules();
  return await import("@/components/customize/useConnectors");
}

beforeEach(() => {
  // The mocked modules keep one instance across resets: their call counts have to start over.
  vi.clearAllMocks();
  token = null;
  savesToken = true;
});

describe("connecting a connector that signs in", () => {
  it("signs in again when it's saved as OAuth but its token is gone", async () => {
    const { connectCatalogEntry } = await page([
      { id: "v1", name: "vidIQ", url: vidIQ.url, oauth: true, enabled: true },
    ]);
    const { runMcpOAuth } = await import("@/lib/mcpOAuth");
    // Without a token the server answers 401 with no header at all, so Connect has to sign in
    // again: it can't just re-enable a connector that can only fail.
    expect(await connectCatalogEntry(vidIQ)).toBe(true);
    expect(runMcpOAuth).toHaveBeenCalledTimes(1);
    expect(saved).toHaveBeenCalled();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ id: "v1", oauth: true, enabled: true });
  });

  it("signs in on the one added by its URL alone, without adding a second", async () => {
    const { connectCatalogEntry } = await page([{ id: "v1", name: "vidIQ", url: vidIQ.url, enabled: true }]);
    const { runMcpOAuth } = await import("@/lib/mcpOAuth");
    expect(await connectCatalogEntry(vidIQ)).toBe(true);
    expect(runMcpOAuth).toHaveBeenCalledTimes(1);
    expect(stored).toEqual([{ id: "v1", name: "vidIQ", url: vidIQ.url, oauth: true, enabled: true }]);
  });

  it("only turns it on while its token still works", async () => {
    token = "access-token";
    const { connectCatalogEntry } = await page([
      { id: "v1", name: "vidIQ", url: vidIQ.url, oauth: true, enabled: false },
    ]);
    const { runMcpOAuth } = await import("@/lib/mcpOAuth");
    expect(await connectCatalogEntry(vidIQ)).toBe(true);
    expect(runMcpOAuth).not.toHaveBeenCalled();
    expect(stored[0].enabled).toBe(true);
  });

  it("says so, and leaves it out, when the keychain won't keep the token", async () => {
    savesToken = false;
    const { connectCatalogEntry, lastConnectorError } = await page([]);
    expect(await connectCatalogEntry(vidIQ)).toBe(false);
    expect(stored).toHaveLength(0);
    expect(lastConnectorError()).toContain("vidIQ");
  });
});
