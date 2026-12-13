import { invoke } from "@/lib/ipc";
import { accountKey } from "@/lib/accountScope";
import { CONNECTOR_CATALOG, isStdioServer, loadMcpServers, saveMcpServers, type McpServer } from "@/lib/mcp";

// A connector's tokens and keys are kept and used in Rust (src-tauri/src/connectors): from here
// they can be handed over, forgotten and asked about, never read. In localStorage a connector
// only says that it has them (`oauth`, `privateHeaders`, `privateEnv`).

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Whether the connector holds a sign-in for `url`. */
export function connectorSignedIn(id: string, url: string): Promise<boolean> {
  return invoke<boolean>("connector_signed_in", { id, url }).catch(() => false);
}

/** Forgets a removed connector's tokens and keys. */
export async function forgetConnector(id: string): Promise<void> {
  await invoke("connector_forget", { id }).catch((e) => console.warn(`Couldn't forget the keys of connector ${id}:`, String(e)));
}

/** What a local server's environment is kept for: Rust gives it to this command only, and writes
 *  the same text (`stdio_target` in connectors/mod.rs). */
export function stdioTarget(server: McpServer): string {
  return JSON.stringify([[server.command ?? "", ...(server.args ?? [])], server.cwd?.trim() ? server.cwd : ""]);
}

function texts(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, String(v)]));
}

/** Connectors that sign in saved their token as a header before it went to the keychain. */
function signInHeader(server: McpServer, headers: Record<string, string>): { key: string; token: string } | null {
  if (server.oauth || CONNECTOR_CATALOG.find((c) => c.url === server.url)?.auth !== "oauth") return null;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === "authorization");
  const token = key && /^Bearer\s+(\S+)$/i.exec(headers[key].trim())?.[1];
  return token ? { key, token } : null;
}

/**
 * Moves what a connector carries that may be a key (its headers, its environment, a client
 * secret) to the keychain, and returns the connector without it. When the keychain doesn't take
 * it, the connector comes back as it was: it keeps working, and the next start tries again.
 */
export async function keepPrivate(server: McpServer): Promise<McpServer> {
  if (!isTauri) return server;
  const headers = texts(server.headers);
  const env = texts(server.env);
  const { headers: _headers, env: _env, oauthClientSecret: clientSecret, ...rest } = server;
  const next: McpServer = { ...rest };
  try {
    const signIn = isStdioServer(server) ? null : signInHeader(server, headers);
    if (signIn) {
      await invoke("connector_adopt_token", { id: server.id, url: server.url, token: signIn.token });
      delete headers[signIn.key];
      next.oauth = true;
    }
    if (Object.keys(headers).length) next.privateHeaders = true;
    if (Object.keys(env).length) next.privateEnv = true;
    if (Object.keys(headers).length || Object.keys(env).length || clientSecret) {
      const target = isStdioServer(server) ? stdioTarget(server) : server.url;
      await invoke("connector_save_private", { id: server.id, target, headers, env, clientSecret });
    }
    return next;
  } catch (e) {
    console.warn(`Couldn't move the keys of ${server.name} to the keychain:`, String(e));
    return server;
  }
}

const OAUTH_CLIENTS_KEY = "optimicer.oauthClients.v1";

type OAuthClients = Record<string, { clientId?: string; clientSecret?: string }>;

function loadOAuthClients(): OAuthClients {
  try {
    const map = JSON.parse(localStorage.getItem(accountKey(OAUTH_CLIENTS_KEY)) || "{}");
    return map && typeof map === "object" ? map : {};
  } catch {
    return {};
  }
}

function saveOAuthClients(map: OAuthClients): void {
  try {
    localStorage.setItem(accountKey(OAUTH_CLIENTS_KEY), JSON.stringify(map));
  } catch {
    /* storage unavailable */
  }
}

/** Where the keychain has the secret of the OAuth client the user registered for `name`. Its id
 *  stays in localStorage. */
export const clientSecretAccount = (name: string) => accountKey(`mcp-oauth-client:${name}`);

/** What a form shows in the place of a saved client secret, which it can't read: the field is as
 *  full as before, and sent back unchanged it means "the one saved". */
export const SAVED_CLIENT_SECRET = "•".repeat(24);

/** What the user typed in a client secret field that may have been showing the saved one. */
export const typedClientSecret = (value: string) => value.replaceAll("•", "");

export function getOAuthClientId(name: string): string {
  return loadOAuthClients()[name]?.clientId || "";
}

export function hasOAuthClientSecret(name: string): Promise<boolean> {
  return invoke<boolean>("connector_has_client_secret", { account: clientSecretAccount(name) }).catch(() => false);
}

/** Keeps the OAuth client the user registered for the connector at `url`. */
export async function saveOAuthClient(name: string, url: string, client: { clientId: string; clientSecret: string }): Promise<void> {
  saveOAuthClients({ ...loadOAuthClients(), [name]: { clientId: client.clientId } });
  if (client.clientSecret === SAVED_CLIENT_SECRET) return;
  await invoke("connector_save_client_secret", { account: clientSecretAccount(name), secret: client.clientSecret, url });
}

async function moveClientSecrets(): Promise<void> {
  for (const [name, client] of Object.entries(loadOAuthClients())) {
    const url = CONNECTOR_CATALOG.find((c) => c.name === name)?.url;
    if (!client?.clientSecret || !url) continue;
    await saveOAuthClient(name, url, { clientId: client.clientId ?? "", clientSecret: client.clientSecret }).catch((e) => {
      saveOAuthClients({ ...loadOAuthClients(), [name]: client });
      console.warn(`Couldn't move the OAuth client of ${name} to the keychain:`, String(e));
    });
  }
}

/** Moves to the keychain the tokens and keys earlier versions left in localStorage, once the
 *  account is known and before anything reads the connectors. */
export async function moveConnectorSecrets(): Promise<void> {
  if (!isTauri) return;
  await moveClientSecrets();
  const servers = loadMcpServers();
  const moved: McpServer[] = [];
  for (const server of servers) {
    const carries = server.headers || server.env || server.oauthClientSecret;
    moved.push(carries ? await keepPrivate(server) : server);
  }
  if (moved.some((s, i) => s !== servers[i])) saveMcpServers(moved);
}
