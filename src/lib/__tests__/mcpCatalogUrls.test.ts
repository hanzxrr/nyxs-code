import { describe, expect, it } from "vitest";
import { withCatalogUrls, type ConnectorCatalogEntry, type McpServer } from "@/lib/mcp";

const catalog = [
  { name: "The New Pipeline", url: "https://api.thenewpipeline.com/api/mcp", description: "", auth: "oauth" },
  { name: "Local Tool", url: "http://localhost:9000/mcp", description: "", auth: "none" },
] as ConnectorCatalogEntry[];

const server = (name: string, url: string, extra: Partial<McpServer> = {}): McpServer => ({ id: name, name, url, enabled: true, ...extra });

describe("catalog connectors saved with a local address", () => {
  it("move to the catalog's address and drop the local OAuth client", () => {
    const { servers, changed } = withCatalogUrls(
      [server("The New Pipeline", "http://localhost:4100/api/mcp", { oauth: true, oauthClientId: "dev-client", oauthClientSecret: "s" })],
      catalog,
    );
    expect(changed).toBe(true);
    expect(servers[0]).toEqual({ id: "The New Pipeline", name: "The New Pipeline", url: "https://api.thenewpipeline.com/api/mcp", enabled: true, oauth: true });
  });

  it("leave everything else alone", () => {
    const input = [
      server("The New Pipeline", "https://api.thenewpipeline.com/api/mcp"),
      server("My server", "http://localhost:3000/mcp"),
      server("Local Tool", "http://127.0.0.1:9000/mcp"),
    ];
    const { servers, changed } = withCatalogUrls(input, catalog);
    expect(changed).toBe(false);
    expect(servers).toEqual(input);
  });
});
