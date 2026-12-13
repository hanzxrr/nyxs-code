// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { McpServer } from "@/lib/mcp";

const servers: McpServer[] = [];
vi.mock("@/components/customize/useConnectors", () => ({
  connectorServers: () => servers,
  subscribeConnectors: () => () => {},
  connectCatalogEntry: vi.fn(async () => false),
  lastConnectorError: () => "GitHub: missing client",
  removeConnector: vi.fn(),
}));
const rust = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ invoke: rust.invoke }));

const { GITHUB_CONNECTOR, connectGithub, githubServer, listGithubRepos } = await import("../githubAuth");

const repo = { full_name: "octo/app", private: true, html_url: "https://github.com/octo/app", updated_at: "2026-12-01" };

beforeEach(() => {
  servers.length = 0;
  rust.invoke.mockReset();
});

describe("GitHub through its connector", () => {
  it("is the GitHub connector the user signed in to, and not a disabled one", () => {
    servers.push({ id: "a", name: "GitHub", url: GITHUB_CONNECTOR.url, oauth: true, enabled: false });
    expect(githubServer()).toBeUndefined();
    servers.push({ id: "b", name: "GitHub", url: GITHUB_CONNECTOR.url, oauth: true, enabled: true });
    expect(githubServer()?.id).toBe("b");
  });

  it("lists the repositories through Rust, which adds the connector's token", async () => {
    servers.push({ id: "b", name: "GitHub", url: GITHUB_CONNECTOR.url, oauth: true, enabled: true });
    rust.invoke.mockResolvedValue({ data: [repo], next: true });
    await expect(listGithubRepos()).resolves.toEqual({ repos: [{ fullName: "octo/app", private: true, url: "https://github.com/octo/app", updatedAt: "2026-12-01" }], partial: true });
    expect(rust.invoke).toHaveBeenCalledExactlyOnceWith("connector_github", { id: "b", path: expect.stringMatching(/^\/user\/repos\?/) });
  });

  it("lists nothing without the connector, and passes on why a sign-in failed", async () => {
    await expect(listGithubRepos()).resolves.toEqual({ repos: [], partial: false });
    await expect(connectGithub("missing")).resolves.toBe("GitHub: missing client");
  });
});
