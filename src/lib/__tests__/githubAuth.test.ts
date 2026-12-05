// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { McpServer } from "@/lib/mcp";

const servers: McpServer[] = [];
vi.mock("@/components/customize/useConnectors", () => ({
  connectorServers: () => servers,
  subscribeConnectors: () => () => {},
  connectCatalogEntry: vi.fn(async () => false),
  lastConnectorError: () => "GitHub: missing client",
  removeConnector: vi.fn(),
}));
const tokens = { access: "old", renewed: "new" as string | null };
vi.mock("@/lib/connectorTokens", () => ({
  connectorAccessToken: vi.fn(async () => tokens.access),
  renewConnectorToken: vi.fn(async () => tokens.renewed),
}));

const { GITHUB_CONNECTOR, connectGithub, githubServer, listGithubRepos } = await import("../githubAuth");

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, ...init });
const repo = { full_name: "octo/app", private: true, html_url: "https://github.com/octo/app", updated_at: "2026-12-01" };

beforeEach(() => {
  servers.length = 0;
  tokens.access = "old";
  tokens.renewed = "new";
});
afterEach(() => vi.unstubAllGlobals());

describe("GitHub through its connector", () => {
  it("is the GitHub connector the user signed in to, and not a disabled one", () => {
    servers.push({ id: "a", name: "GitHub", url: GITHUB_CONNECTOR.url, oauth: true, enabled: false });
    expect(githubServer()).toBeUndefined();
    servers.push({ id: "b", name: "GitHub", url: GITHUB_CONNECTOR.url, oauth: true, enabled: true });
    expect(githubServer()?.id).toBe("b");
  });

  it("lists the repositories with the connector's token, renewing it once when GitHub says 401", async () => {
    servers.push({ id: "b", name: "GitHub", url: GITHUB_CONNECTOR.url, oauth: true, enabled: true });
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      (init?.headers as Record<string, string>).Authorization === "Bearer old" ? new Response("", { status: 401 }) : json([repo], { headers: { link: '<x>; rel="next"' } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(listGithubRepos()).resolves.toEqual({ repos: [{ fullName: "octo/app", private: true, url: "https://github.com/octo/app", updatedAt: "2026-12-01" }], partial: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("lists nothing without the connector, and passes on why a sign-in failed", async () => {
    await expect(listGithubRepos()).resolves.toEqual({ repos: [], partial: false });
    await expect(connectGithub("missing")).resolves.toBe("GitHub: missing client");
  });
});
