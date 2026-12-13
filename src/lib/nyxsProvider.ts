import { useEffect, type Dispatch, type SetStateAction } from "react";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { AUTH_BASE, checkSession, getToken, isSessionEnded } from "./auth";
import { LocalizedError } from "./localizedError";
import { markModelsRead } from "./modelsFreshness";
import type { ModelInfo } from "./models";
import type { Settings } from "./settings";

// The Nyxs provider: a model the Nyxs server offers only to the accounts given access to it. There
// is nothing to connect: the provider appears when the account has access and goes when it's taken
// away. Which model is behind it is the server's business and changes over time.

/** What stands for the key in the settings: the session itself signs each request. */
export const NYXS_CONNECTED = "account";
/** The same id whichever model is active, so a chat on it stays on it after a swap. */
export const NYXS_MODEL_ID = "nyxs:active";
/** Never the settings' base URL: the session token only goes to the Nyxs server. */
export const NYXS_BASE_URL = `${AUTH_BASE}/api/nyxs`;

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const httpFetch: typeof fetch = isTauri ? (tauriFetch as unknown as typeof fetch) : (...args) => fetch(...args);

export class NyxsAccessError extends LocalizedError {
  constructor() {
    super("nyxsNoAccess", {}, "This account doesn't have access to the Nyxs model.");
    this.name = "NyxsAccessError";
  }
}

/** The session ended, which says nothing about the account's access: its model and the user's
 *  switch stay as they are. */
export class NyxsSessionEndedError extends LocalizedError {
  constructor() {
    super("sessionEnded", {}, "The Nyxs session has ended. The user has to sign in to Nyxs again.");
    this.name = "NyxsSessionEndedError";
  }
}

/** `base` signed with the current session, read on every request since it can be renewed. */
export function withNyxsSession(base: typeof fetch): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const token = await getToken();
    if (!token) throw new NyxsSessionEndedError();
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${token}`);
    const res = await base(input, { ...init, headers });
    if (res.status === 403) throw new NyxsAccessError();
    if (res.status === 401) {
      await checkSession();
      if (isSessionEnded()) throw new NyxsSessionEndedError();
    }
    return res;
  }) as typeof fetch;
}

/** The model active now. Throws `NyxsAccessError` when the account has no access. */
export async function fetchNyxsModel(): Promise<ModelInfo> {
  const res = await withNyxsSession(httpFetch)(`${NYXS_BASE_URL}/models`);
  // A server from before this provider doesn't have the route.
  if (res.status === 404) throw new NyxsAccessError();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const model = ((await res.json()) as { data?: { id?: string; context_length?: number | null }[] }).data?.[0];
  if (!model?.id) throw new Error("The Nyxs server listed no model");
  return {
    id: NYXS_MODEL_ID,
    apiModel: model.id,
    name: model.id,
    description: "Nyxs",
    provider: "nyxs",
    contextWindow: model.context_length ?? undefined,
  };
}

/** The settings with the provider as the account has it: its active model, or nothing without access.
 *  It comes turned on the first time; after that, the user's switch stays as they left it. */
export function withNyxs(prev: Settings, model: ModelInfo | null): Settings {
  const cfg = prev.nyxs;
  const connected = !!cfg?.apiKey;
  if (!model) return connected || cfg?.models?.length ? { ...prev, nyxs: { apiKey: "" } } : prev;
  const now = cfg?.models?.[0];
  if (connected && now?.apiModel === model.apiModel && now.contextWindow === model.contextWindow) return prev;
  return {
    ...prev,
    nyxs: { ...cfg, apiKey: NYXS_CONNECTED, models: [model], enabled: connected ? (cfg.enabled ?? []) : [model.id] },
  };
}

const RECHECK_MS = 5 * 60 * 1000;

/** Keeps the Nyxs model in step with the account's access and the active model: read when the app
 *  opens and when the user comes back to it. A server that doesn't answer changes nothing. */
export function useNyxsModel(setSettings: Dispatch<SetStateAction<Settings>>): void {
  useEffect(() => {
    let alive = true;
    let readAt = 0;
    const check = async () => {
      if (Date.now() - readAt < RECHECK_MS) return;
      readAt = Date.now();
      try {
        const model = await fetchNyxsModel();
        if (!alive) return;
        markModelsRead("nyxs");
        setSettings((prev) => withNyxs(prev, model));
      } catch (err) {
        // Not a "no": asked again as soon as the user comes back.
        if (!(err instanceof NyxsAccessError)) readAt = 0;
        else if (alive) setSettings((prev) => withNyxs(prev, null));
      }
    };
    const onFocus = () => void check();
    void check();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [setSettings]);
}
