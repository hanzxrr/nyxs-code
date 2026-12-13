import { beforeEach, describe, expect, it, vi } from "vitest";

/** The commands sent to Rust, and whether its keychain takes what it's given. */
const rust = vi.hoisted(() => {
  Object.assign(globalThis, { window: { __TAURI_INTERNALS__: {} } });
  return { calls: [] as { cmd: string; args: Record<string, unknown> }[], broken: false };
});
vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown>) => {
    rust.calls.push({ cmd, args });
    if (rust.broken) throw new Error("The keychain didn't keep the secret");
    return cmd === "connector_has_client_secret";
  }),
}));

const local = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => void local.set(k, String(v)),
  removeItem: (k: string) => void local.delete(k),
});

const { moveConnectorSecrets, SAVED_CLIENT_SECRET, saveOAuthClient, getOAuthClientId, stdioTarget, typedClientSecret } = await import("@/lib/connectorSecrets");

const SERVERS = "optimicer.mcp.v1";
const CLIENTS = "optimicer.oauthClients.v1";
const LINEAR = "https://mcp.linear.app/mcp";
const store = (servers: unknown[]) => local.set(SERVERS, JSON.stringify(servers));
const stored = () => JSON.parse(local.get(SERVERS)!);

beforeEach(() => {
  local.clear();
  rust.calls.length = 0;
  rust.broken = false;
});

describe("the keys earlier versions left in localStorage", () => {
  it("become the sign-in of a connector that signs in, so it needn't again", async () => {
    store([{ id: "c1", name: "Linear", url: LINEAR, headers: { Authorization: "Bearer old-token" }, enabled: true }]);
    await moveConnectorSecrets();
    expect(rust.calls).toEqual([{ cmd: "connector_adopt_token", args: { id: "c1", url: LINEAR, token: "old-token" } }]);
    expect(stored()).toEqual([{ id: "c1", name: "Linear", url: LINEAR, enabled: true, oauth: true }]);
  });

  it("go to the keychain with the address or command they are for", async () => {
    store([
      { id: "s1", name: "Stripe", url: "https://mcp.stripe.com", headers: { Authorization: "Bearer sk", "X-Retries": 3 }, enabled: true },
      { id: "l1", name: "files", url: "", transport: "stdio", command: "npx", args: ["-y", "a b"], env: { TOKEN: "t" }, enabled: false },
      { id: "o1", name: "Mine", url: "https://mine.example/mcp", oauthClientId: "id", oauthClientSecret: "shh", enabled: true },
    ]);
    await moveConnectorSecrets();
    expect(rust.calls.map((c) => c.args)).toEqual([
      { id: "s1", target: "https://mcp.stripe.com", headers: { Authorization: "Bearer sk", "X-Retries": "3" }, env: {}, clientSecret: undefined },
      { id: "l1", target: '[["npx","-y","a b"],""]', headers: {}, env: { TOKEN: "t" }, clientSecret: undefined },
      { id: "o1", target: "https://mine.example/mcp", headers: {}, env: {}, clientSecret: "shh" },
    ]);
    expect(stored()).toEqual([
      { id: "s1", name: "Stripe", url: "https://mcp.stripe.com", enabled: true, privateHeaders: true },
      { id: "l1", name: "files", url: "", transport: "stdio", command: "npx", args: ["-y", "a b"], enabled: false, privateEnv: true },
      { id: "o1", name: "Mine", url: "https://mine.example/mcp", oauthClientId: "id", enabled: true },
    ]);
  });

  it("stay where they are when the keychain doesn't take them, so the connector keeps working", async () => {
    const servers = [{ id: "c1", name: "Linear", url: LINEAR, headers: { Authorization: "Bearer old-token" }, enabled: true }];
    store(servers);
    local.set(CLIENTS, JSON.stringify({ Gmail: { clientId: "id", clientSecret: "s" } }));
    rust.broken = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await moveConnectorSecrets();
    expect(stored()).toEqual(servers);
    expect(JSON.parse(local.get(CLIENTS)!)).toEqual({ Gmail: { clientId: "id", clientSecret: "s" } });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("old-token");
    warn.mockRestore();
  });

  it("are moved once: a list without any is left alone", async () => {
    store([{ id: "c1", name: "Linear", url: LINEAR, oauth: true, enabled: true }, { id: "s1", name: "Stripe", url: "https://mcp.stripe.com", privateHeaders: true, enabled: true }]);
    await moveConnectorSecrets();
    expect(rust.calls).toEqual([]);
  });
});

describe("an OAuth client the user registered", () => {
  const gmail = "https://gmailmcp.googleapis.com/mcp/v1";

  it("keeps its secret in the keychain, for its connector", async () => {
    await saveOAuthClient("Gmail", gmail, { clientId: "id-1", clientSecret: "s-1" });
    expect(rust.calls).toEqual([{ cmd: "connector_save_client_secret", args: { account: "mcp-oauth-client:Gmail", secret: "s-1", url: gmail } }]);
    expect([...local.values()].join()).not.toContain("s-1");
    expect(getOAuthClientId("Gmail")).toBe("id-1");
  });

  it("keeps the saved secret when the form comes back with it untouched", async () => {
    await saveOAuthClient("Gmail", gmail, { clientId: "id-2", clientSecret: SAVED_CLIENT_SECRET });
    expect(rust.calls).toEqual([]);
    expect(getOAuthClientId("Gmail")).toBe("id-2");
    // Typing over it starts a new one.
    expect(typedClientSecret(`${SAVED_CLIENT_SECRET}n`)).toBe("n");
  });

  it("has an old one moved from localStorage", async () => {
    local.set(CLIENTS, JSON.stringify({ Gmail: { clientId: "id", clientSecret: "old" } }));
    await moveConnectorSecrets();
    expect(rust.calls[0].args).toEqual({ account: "mcp-oauth-client:Gmail", secret: "old", url: gmail });
    expect(JSON.parse(local.get(CLIENTS)!)).toEqual({ Gmail: { clientId: "id" } });
  });
});

describe("stdioTarget", () => {
  it("tells commands apart by their arguments and folder", () => {
    const server = { id: "a", name: "a", url: "", command: "node", args: ["x.js"], enabled: true };
    expect(stdioTarget(server)).toBe('[["node","x.js"],""]');
    expect(stdioTarget({ ...server, cwd: "C:/w" })).toBe('[["node","x.js"],"C:/w"]');
  });
});
