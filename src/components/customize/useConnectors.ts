import { useEffect, useState, useSyncExternalStore } from "react";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { isTauri } from "@/lib/plugins/paths";
import {
  loadMcpServers,
  saveMcpServers,
  loadMergedMcpServers,
  probeMcpServers,
  stopMcpServer,
  applyMcpIdleStop,
  getMcpStatuses,
  subscribeMcpStatuses,
  setOAuthClient,
  type McpServer,
  type McpServerStatus,
  type ConnectorCatalogEntry,
} from "@/lib/mcp";
import { OAuthCancelledError, runMcpOAuth } from "@/lib/mcpOAuth";
import { connectorAccessToken, forgetConnectorTokens, saveConnectorTokens } from "@/lib/connectorTokens";
import { LocalizedError } from "@/lib/localizedError";
import { localizedError } from "@/lib/i18n";
import type { CustomPrefill } from "@/components/settings/ConnectorDirectory";

const probeDeps = { fetchImpl: tauriFetch as unknown as typeof fetch };

type State = {
  servers: McpServer[];
  /** The connector whose sign-in is being prepared and opened in the browser: its Connect shows
   *  a spinner for those few seconds, then goes back to Connect. */
  opening: string | null;
  /** The last failed sign-in, prefixed with the connector's name. */
  error: string | null;
  /** The custom-connector form: `null` empty, a value prefilled, `undefined` closed. */
  customPrefill: CustomPrefill | undefined;
};

// One store for the page and the directory dialog over it: a connector added in one shows
// in the other at once.
let state: State = { servers: [], opening: null, error: null, customPrefill: undefined };
/** The spinner stays at least this long, so a quick opening doesn't just flicker. */
const MIN_SPINNER_MS = 800;
let loaded = false;
const listeners = new Set<() => void>();
/** The sign-in open in the browser, to call off: one at a time. */
let attempt: AbortController | null = null;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

// Filled on first read, so the module costs nothing until the page opens.
const getState = () => {
  if (!loaded) {
    loaded = true;
    state = { ...state, servers: loadMcpServers() };
  }
  return state;
};

function persist(next: McpServer[]) {
  saveMcpServers(next);
  set({ servers: next });
}

function stopIfRunning(server: McpServer | undefined) {
  if (isTauri && server) void stopMcpServer(server);
}

export type ManualClient = { clientId: string; clientSecret: string };

/** Removes a connector: stops it, forgets its OAuth tokens. */
export function removeConnector(id: string): void {
  const target = getState().servers.find((x) => x.id === id);
  stopIfRunning(target);
  if (target?.oauth) void forgetConnectorTokens(id);
  persist(state.servers.filter((x) => x.id !== id));
}

/** The user's connectors, for a view outside the Connectors page (a project's Connect GitHub). */
export const connectorServers = () => getState().servers;
export const subscribeConnectors = subscribe;
/** The last failed sign-in ("GitHub: …"), as the Connectors page shows it. */
export const lastConnectorError = () => state.error;

/**
 * Adds a catalog connector: signs in with OAuth in the browser, asks for a token in the
 * custom form, or just adds it when it needs neither. Resolves to whether it was added.
 */
export async function connectCatalogEntry(
  entry: ConnectorCatalogEntry,
  manual?: ManualClient,
  missingClientMessage = "missing OAuth Client ID",
): Promise<boolean> {
  // Called from outside the page too, before anything read the store.
  const existing = getState().servers.find((x) => x.url === entry.url);
  // What decides is the token, not the flag: one added by its URL alone, or saved as OAuth with
  // a token the keychain never kept, answers 401 forever unless Connect signs in again. It signs
  // in on that same connector, so the list doesn't grow a second one.
  const holdsToken = existing?.oauth ? !!(await connectorAccessToken(existing.id)) : false;
  if (existing && (entry.auth !== "oauth" || holdsToken)) {
    if (!existing.enabled) persist(state.servers.map((x) => (x.id === existing.id ? { ...x, enabled: true } : x)));
    return true;
  }
  if (entry.auth === "token") {
    set({ customPrefill: { name: entry.name, url: entry.url } });
    return false;
  }
  if (entry.auth === "none") {
    persist([...state.servers, { id: crypto.randomUUID(), name: entry.name, url: entry.url, enabled: true }]);
    return true;
  }
  let clientOpts: { clientId?: string; clientSecret?: string } = {};
  if (entry.oauthManualClient) {
    const builtinId = entry.oauthClientId?.trim();
    if (builtinId) {
      clientOpts = { clientId: builtinId, clientSecret: entry.oauthClientSecret?.trim() };
    } else {
      const cid = manual?.clientId.trim() ?? "";
      if (!cid) {
        set({ error: `${entry.name}: ${missingClientMessage}` });
        return false;
      }
      setOAuthClient(entry.name, { clientId: cid, clientSecret: manual?.clientSecret.trim() ?? "" });
      clientOpts = { clientId: cid, clientSecret: manual?.clientSecret.trim() };
    }
  }
  // A new sign-in calls off the one still waiting (its tab may be long closed).
  // Nothing shows it waiting: Connect stays Connect, and pressing it again starts over.
  attempt?.abort();
  const ctrl = new AbortController();
  attempt = ctrl;
  const started = Date.now();
  const stopSpinner = () => {
    const left = MIN_SPINNER_MS - (Date.now() - started);
    const clear = () => { if (attempt === ctrl || attempt === null) { if (state.opening === entry.name) set({ opening: null }); } };
    if (left > 0) setTimeout(clear, left);
    else clear();
  };
  set({ error: null, opening: entry.name });
  try {
    const tokens = await runMcpOAuth(entry.url, entry.name, {
      scopes: entry.oauthScopes,
      callbackPort: entry.oauthCallbackPort,
      waitMs: entry.oauthWaitMinutes ? entry.oauthWaitMinutes * 60_000 : undefined,
      logo: entry.logo,
      color: entry.color,
      signal: ctrl.signal,
      onOpened: stopSpinner,
      ...clientOpts,
    });
    // The tokens go to the keychain; the connector only says it signs in with OAuth.
    const id = existing?.id ?? crypto.randomUUID();
    await saveConnectorTokens(id, tokens);
    // A keychain that drops it leaves a connector that can only fail: better said than hidden.
    if (!(await connectorAccessToken(id))) {
      throw new LocalizedError(
        "oauthTokenNotSaved",
        { service: entry.name },
        `${entry.name}'s sign-in worked, but its token couldn't be saved.`,
      );
    }
    persist(
      existing
        ? state.servers.map((x) => (x.id === id ? { ...x, oauth: true, enabled: true } : x))
        : [...state.servers, { id, name: entry.name, url: entry.url, oauth: true, enabled: true }],
    );
    return true;
  } catch (e) {
    if (!(e instanceof OAuthCancelledError)) set({ error: `${entry.name}: ${localizedError(e)}` });
    return false;
  } finally {
    // It failed before the browser opened (or was replaced by another): no spinner left behind.
    if (attempt === ctrl) {
      attempt = null;
      if (state.opening === entry.name) set({ opening: null });
    }
  }
}

/** The user's connectors and what can be done with them, shared by every view of them. */
export function useConnectors() {
  const s = useSyncExternalStore(subscribe, getState);
  const statuses = useSyncExternalStore(subscribeMcpStatuses, getMcpStatuses) as Record<string, McpServerStatus>;
  // Servers from settings files and plugins: shown, not editable here.
  const [configServers] = useState<McpServer[]>(() =>
    loadMergedMcpServers().filter((x) => x.id.startsWith("file:")),
  );

  useEffect(() => {
    // The account may have changed since the store was filled.
    set({ servers: loadMcpServers() });
  }, []);

  useEffect(() => {
    if (isTauri) void probeMcpServers([...s.servers, ...configServers], probeDeps);
  }, [s.servers, configServers]);

  const retry = () => {
    if (isTauri) void probeMcpServers([...state.servers, ...configServers], probeDeps, true);
  };

  const installedUrls = new Set(s.servers.map((x) => x.url));
  const serverFor = (entry: ConnectorCatalogEntry) => s.servers.find((x) => x.url === entry.url);

  const toggle = (id: string) => {
    const target = state.servers.find((x) => x.id === id);
    if (target?.enabled) stopIfRunning(target);
    persist(state.servers.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x)));
  };

  const enable = (id: string) => {
    persist(state.servers.map((x) => (x.id === id ? { ...x, enabled: true } : x)));
  };

  /** How long a local (stdio) server may go unused before it stops; 0 keeps it running. Applies
   *  at once to a server that's running. */
  const setIdleStop = (id: string, minutes: number) => {
    const next = state.servers.map((x) => (x.id === id ? { ...x, idleStopMinutes: minutes || undefined } : x));
    persist(next);
    const changed = next.find((x) => x.id === id);
    if (isTauri && changed) void applyMcpIdleStop(changed);
  };

  const remove = removeConnector;

  const addServer = (server: McpServer) => {
    persist([...state.servers, server]);
    set({ customPrefill: undefined });
  };

  const openCustom = (prefill: CustomPrefill) => set({ customPrefill: prefill });
  const closeCustom = () => set({ customPrefill: undefined });
  const clearError = () => set({ error: null });

  const connect = connectCatalogEntry;


  return {
    servers: s.servers,
    configServers,
    statuses,
    opening: s.opening,
    error: s.error,
    customPrefill: s.customPrefill,
    installedUrls,
    serverFor,
    toggle,
    enable,
    setIdleStop,
    remove,
    retry,
    connect,
    addServer,
    openCustom,
    closeCustom,
    clearError,
  };
}

export type Connectors = ReturnType<typeof useConnectors>;
