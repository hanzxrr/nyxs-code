import { useEffect, useState, useSyncExternalStore } from "react";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { CONNECTOR_CATALOG, type ConnectorCatalogEntry, type McpServer } from "@/lib/mcp";
import { connectorAccessToken, renewConnectorToken } from "@/lib/connectorTokens";
import { connectCatalogEntry, connectorServers, lastConnectorError, removeConnector, subscribeConnectors } from "@/components/customize/useConnectors";

// The user's GitHub account, as Claude's "Connect GitHub so Claude can use your repositories":
// it is the GitHub connector (Customize › Connectors), signed in with Nyxs' own OAuth app. One
// connection: connecting here adds the connector, and a connector added there connects here.

const API = "https://api.github.com";
const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const http = (input: string, init?: RequestInit): Promise<Response> => (isTauri ? (tauriFetch as typeof fetch) : globalThis.fetch)(input, init);

export const GITHUB_CONNECTOR: ConnectorCatalogEntry = CONNECTOR_CATALOG.find((e) => e.name === "GitHub")!;

/** The GitHub connector the user added and signed in to, if any. */
export function githubServer(servers: McpServer[] = connectorServers()): McpServer | undefined {
  return servers.find((s) => s.url === GITHUB_CONNECTOR.url && s.oauth && s.enabled !== false);
}

export type GithubStatus = { state: "loading" } | { state: "disconnected" } | { state: "connected"; login: string };

/** Logins already asked of GitHub, by connector. */
const logins = new Map<string, string>();

/** Whether GitHub is connected, and as whom (asked of GitHub once per connector). */
export function useGithubStatus(): GithubStatus {
  const servers = useSyncExternalStore(subscribeConnectors, connectorServers);
  const server = githubServer(servers);
  const [login, setLogin] = useState<{ id: string; login: string | null } | null>(null);
  useEffect(() => {
    if (!server || logins.has(server.id)) return;
    let alive = true;
    void fetchLogin(server.id)
      .then((l) => {
        if (l) logins.set(server.id, l);
        if (alive) setLogin({ id: server.id, login: l });
      })
      .catch(() => { if (alive) setLogin({ id: server.id, login: null }); });
    return () => { alive = false; };
  }, [server]);
  if (!server) return { state: "disconnected" };
  const known = logins.get(server.id) ?? (login?.id === server.id ? login.login : undefined);
  if (known === undefined) return { state: "loading" };
  return known ? { state: "connected", login: known } : { state: "disconnected" };
}

/** Signs in to GitHub the way Connect does on the Connectors page. Resolves to an error to show,
 *  or null once connected (or called off). */
export async function connectGithub(missingClientMessage: string): Promise<string | null> {
  const ok = await connectCatalogEntry(GITHUB_CONNECTOR, undefined, missingClientMessage);
  return ok ? null : lastConnectorError();
}

export function disconnectGithub(): void {
  const server = githubServer();
  if (server) {
    logins.delete(server.id);
    removeConnector(server.id);
  }
}

async function api<T>(path: string, connectorId: string): Promise<{ data: T; next: boolean }> {
  const call = async (token: string) =>
    http(`${API}${path}`, { headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" } });
  const token = await connectorAccessToken(connectorId);
  if (!token) throw new Error("GitHub isn't connected");
  let res = await call(token);
  // An expired token: renewed once, as the connector's own requests do.
  if (res.status === 401) {
    const renewed = await renewConnectorToken(connectorId);
    if (renewed) res = await call(renewed);
  }
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return { data: (await res.json()) as T, next: /rel="next"/.test(res.headers.get("link") ?? "") };
}

async function fetchLogin(connectorId: string): Promise<string | null> {
  const { data } = await api<{ login?: string }>("/user", connectorId);
  return data.login ?? null;
}

export interface GithubRepo {
  fullName: string;
  private: boolean;
  url: string;
  updatedAt: string;
}

const toRepo = (r: { full_name: string; private: boolean; html_url: string; updated_at: string }): GithubRepo => ({
  fullName: r.full_name,
  private: r.private,
  url: r.html_url,
  updatedAt: r.updated_at,
});

/** The repositories the user can reach, most recently updated first (one page of 100), and
 *  whether there are more than shown. */
export async function listGithubRepos(): Promise<{ repos: GithubRepo[]; partial: boolean }> {
  const server = githubServer();
  if (!server) return { repos: [], partial: false };
  const { data, next } = await api<Parameters<typeof toRepo>[0][]>("/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member", server.id);
  return { repos: data.map(toRepo), partial: next };
}

/** Searches the user's own repositories and their organizations' by name, past the first page. */
export async function searchGithubRepos(query: string): Promise<GithubRepo[]> {
  const server = githubServer();
  const q = query.trim();
  if (!server || !q) return [];
  const login = logins.get(server.id) ?? (await fetchLogin(server.id));
  const { data: orgs } = await api<{ login: string }[]>("/user/orgs?per_page=100", server.id).catch(() => ({ data: [] as { login: string }[] }));
  const owners = [...(login ? [`user:${login}`] : []), ...orgs.map((o) => `org:${o.login}`)].join(" ");
  const { data } = await api<{ items: Parameters<typeof toRepo>[0][] }>(`/search/repositories?per_page=30&q=${encodeURIComponent(`${q} in:name ${owners}`)}`, server.id);
  return data.items.map(toRepo);
}
