import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { closeOAuthPort } from "@/lib/auth";
import { invoke } from "@/lib/ipc";
import { connectorCallbackPage } from "@/lib/oauthPage";
import { deleteSecret, getSecret, setSecret } from "@/lib/secureStore";
import { forgetYouTubeData } from "./channelApi";

// The user's own Google project ("Personal" user type), signed in through their browser. Nyxs
// ships no Google credentials: YouTube's terms forbid embedding them in open source, and each
// user's project only reaches that user's channel. The client and the tokens live in the keychain.

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const CHANNELS_URL = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";

export type YouTubePermissionId = "upload" | "channel" | "results";

interface YouTubePermission {
  id: YouTubePermissionId;
  scope: string;
  /** Without it there is nothing to connect for. The user may leave the others unticked. */
  required: boolean;
  /** Only looks: it can't upload or change anything. */
  readOnly: boolean;
}

/** What Google asks the user for, all at once. The connect dialog has a line for each. */
export const YOUTUBE_PERMISSIONS: readonly YouTubePermission[] = [
  { id: "upload", scope: "https://www.googleapis.com/auth/youtube.upload", required: true, readOnly: false },
  // To show which channel a video goes to, as YouTube's policies require.
  { id: "channel", scope: "https://www.googleapis.com/auth/youtube.readonly", required: true, readOnly: true },
  // Reports ask for this one and the channel's.
  { id: "results", scope: "https://www.googleapis.com/auth/yt-analytics.readonly", required: false, readOnly: true },
];

const scopesOf = (list: readonly YouTubePermission[]) => list.map((p) => p.scope);
const REQUIRED_SCOPES = scopesOf(YOUTUBE_PERMISSIONS.filter((p) => p.required));
const READ_SCOPES = scopesOf(YOUTUBE_PERMISSIONS.filter((p) => p.readOnly));
const scopeList = (value: unknown) => String(value ?? "").split(" ").filter(Boolean);

const ACCOUNT = "youtube-publish";
const EARLY_MS = 60_000;

export interface YouTubeClient {
  clientId: string;
  clientSecret: string;
}

interface Stored extends YouTubeClient {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  /** What the user granted. */
  scopes?: string[];
}

export interface YouTubeChannel {
  id: string;
  title: string;
  thumbnail: string | null;
}

export type YouTubeAuthCode = "notConnected" | "signInExpired" | "missingScope" | "noRefreshToken" | "noChannel" | "badClient" | "webClient" | "notSaved" | "cancelled" | "google";

export class YouTubeAuthError extends Error {
  readonly code: YouTubeAuthCode;
  constructor(code: YouTubeAuthCode, message: string) {
    super(message);
    this.name = "YouTubeAuthError";
    this.code = code;
  }
}

/** Reads the file Google gives for a "Desktop app" client. */
export function parseClientFile(text: string): YouTubeClient {
  let json: { installed?: Record<string, unknown>; web?: unknown } | null;
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new YouTubeAuthError("badClient", "That isn't the JSON file Google gives for an OAuth client.");
  }
  if (json?.web) throw new YouTubeAuthError("webClient", "That client is of type Web: create one of type Desktop app.");
  return checkClient({ clientId: String(json?.installed?.client_id ?? ""), clientSecret: String(json?.installed?.client_secret ?? "") });
}

export function checkClient(client: YouTubeClient): YouTubeClient {
  const clientId = client.clientId.trim();
  const clientSecret = client.clientSecret.trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId) || !clientSecret) {
    throw new YouTubeAuthError("badClient", "The client ID ends in .apps.googleusercontent.com, and it needs its client secret.");
  }
  return { clientId, clientSecret };
}

async function load(): Promise<Stored | null> {
  const raw = await getSecret(ACCOUNT);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Stored;
    return typeof s.refreshToken === "string" && typeof s.clientId === "string" ? s : null;
  } catch {
    return null;
  }
}

/** The keychain's writes don't report failures: what it holds is read back. */
async function store(s: Stored): Promise<void> {
  await setSecret(ACCOUNT, JSON.stringify(s));
  if ((await load())?.refreshToken !== s.refreshToken) throw new YouTubeAuthError("notSaved", "The sign-in couldn't be saved in the keychain.");
}

const http = (url: string, init?: RequestInit) => (tauriFetch as unknown as typeof fetch)(url, init);

async function tokenRequest(fields: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await http(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(fields).toString(),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (json.error === "invalid_grant") throw new YouTubeAuthError("signInExpired", "Google no longer accepts this sign-in. Connect YouTube again.");
    throw new YouTubeAuthError("google", `Google answered ${res.status}${json.error ? `: ${String(json.error_description ?? json.error)}` : ""}`);
  }
  return json;
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n: number) => base64url(crypto.getRandomValues(new Uint8Array(n)));

export const isYouTubeConnected = async () => !!(await load());

/** Signs in through the user's own browser (Google refuses sign-ins inside an app's window). */
export async function connectYouTube(input: YouTubeClient, signal?: AbortSignal): Promise<YouTubeChannel> {
  const client = checkClient(input);
  const port = await invoke<number>("oauth_reserve");
  let waiting = false;
  const cancel = () => void invoke("oauth_cancel", { port }).catch(() => undefined);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const redirect = `http://127.0.0.1:${port}/callback`;
    const verifier = random(32);
    const state = random(16);
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const params = new URLSearchParams({
      client_id: client.clientId,
      redirect_uri: redirect,
      response_type: "code",
      scope: scopesOf(YOUTUBE_PERMISSIONS).join(" "),
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      access_type: "offline",
      prompt: "consent",
    });
    const page = await connectorCallbackPage("YouTube", { color: "#FF0033" });
    if (signal?.aborted) throw new Error("aborted");
    await invoke("agent_open_external", { url: `${AUTH_URL}?${params.toString()}` });
    waiting = true;
    const back = new URLSearchParams(await invoke<string>("oauth_wait", { port, timeoutMs: 300_000, state, page }));
    const code = back.get("code");
    if (back.get("state") !== state || !code) throw new YouTubeAuthError("google", back.get("error_description") ?? back.get("error") ?? "Google didn't confirm the sign-in.");
    const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier, client_id: client.clientId, client_secret: client.clientSecret });
    // Google lets the user untick a permission.
    const scopes = scopeList(t.scope);
    if (!REQUIRED_SCOPES.every((s) => scopes.includes(s))) throw new YouTubeAuthError("missingScope", "Uploading and seeing the channel are needed: connect again and leave both ticked.");
    if (typeof t.refresh_token !== "string" || typeof t.access_token !== "string") throw new YouTubeAuthError("noRefreshToken", "Google gave no lasting permission. Connect again.");
    const channel = await fetchChannel(t.access_token);
    await store({ ...client, accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + Number(t.expires_in ?? 0) * 1000, scopes });
    readToken = null;
    return channel;
  } catch (e) {
    if (!waiting && !signal?.aborted) await closeOAuthPort(port);
    throw signal?.aborted ? new YouTubeAuthError("cancelled", "The sign-in was cancelled.") : e;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

let renewing: Promise<string> | null = null;

/** An access token with a while left. */
export async function youtubeAccessToken(): Promise<string> {
  const saved = await load();
  if (!saved) throw new YouTubeAuthError("notConnected", "YouTube isn't connected.");
  if (saved.expiresAt - EARLY_MS > Date.now()) return saved.accessToken;
  renewing ??= (async () => {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: saved.refreshToken, client_id: saved.clientId, client_secret: saved.clientSecret });
    if (typeof t.access_token !== "string") throw new YouTubeAuthError("google", "Google gave no access token.");
    // Disconnected or connected again meanwhile: what is there now stays.
    if ((await load())?.refreshToken !== saved.refreshToken) throw new YouTubeAuthError("notConnected", "YouTube was disconnected.");
    await store({ ...saved, accessToken: t.access_token, expiresAt: Date.now() + Number(t.expires_in ?? 0) * 1000 });
    return t.access_token;
  })().finally(() => (renewing = null));
  return renewing;
}

/** Whether the user let Nyxs read the channel's results (they may leave it unticked). */
export async function canReadYouTubeResults(): Promise<boolean> {
  const granted = (await load())?.scopes ?? [];
  return READ_SCOPES.every((s) => granted.includes(s));
}

/** Kept in memory only, with the sign-in it came from. */
let readToken: { token: string; expiresAt: number; from: string } | null = null;

/**
 * An access token that can only look: Google is asked for the read-only permissions alone, and one
 * that could do anything else is refused. Whatever reads the channel uses this, never the other.
 */
export async function youtubeReadToken(): Promise<string> {
  const saved = await load();
  if (!saved) throw new YouTubeAuthError("notConnected", "YouTube isn't connected.");
  if (readToken?.from === saved.refreshToken && readToken.expiresAt - EARLY_MS > Date.now()) return readToken.token;
  const wanted = READ_SCOPES.filter((s) => saved.scopes?.includes(s));
  if (!wanted.length) throw new YouTubeAuthError("missingScope", "The user didn't let Nyxs read the channel. Connect YouTube again.");
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: saved.refreshToken, client_id: saved.clientId, client_secret: saved.clientSecret, scope: wanted.join(" ") });
  const got = scopeList(t.scope);
  if (typeof t.access_token !== "string" || !got.length || !got.every((s) => READ_SCOPES.includes(s))) throw new YouTubeAuthError("google", "Google gave no read-only access.");
  readToken = { token: t.access_token, expiresAt: Date.now() + Number(t.expires_in ?? 0) * 1000, from: saved.refreshToken };
  return t.access_token;
}

async function fetchChannel(accessToken: string): Promise<YouTubeChannel> {
  const res = await http(CHANNELS_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  const json = (await res.json().catch(() => ({}))) as {
    items?: { id: string; snippet?: { title?: string; thumbnails?: { default?: { url?: string } } } }[];
    error?: { message?: string };
  };
  if (res.status === 401) throw new YouTubeAuthError("signInExpired", "Google no longer accepts this sign-in. Connect YouTube again.");
  if (!res.ok) throw new YouTubeAuthError("google", json.error?.message ?? `YouTube answered ${res.status}`);
  const c = json.items?.[0];
  if (!c) throw new YouTubeAuthError("noChannel", "This Google account has no YouTube channel.");
  return { id: c.id, title: c.snippet?.title ?? c.id, thumbnail: c.snippet?.thumbnails?.default?.url ?? null };
}

/** The channel videos would go to. Asked each time, so it isn't kept. */
export const youtubeChannel = async (token?: string) => fetchChannel(token ?? (await youtubeAccessToken()));

export interface Disconnected {
  /** False when Google couldn't be told: the user can take the access back in their account. */
  told: boolean;
  /** False when what was read from YouTube couldn't all be deleted. */
  forgotten: boolean;
}

/** Forgets the sign-in here, deletes what was read with it and takes the access back at Google. */
export async function disconnectYouTube(): Promise<Disconnected> {
  const saved = await load();
  readToken = null;
  await deleteSecret(ACCOUNT);
  const forgotten = await forgetYouTubeData();
  if (!saved) return { told: true, forgotten };
  const res = await http(REVOKE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: saved.refreshToken }).toString(),
  }).catch(() => null);
  return { told: !!res?.ok, forgotten };
}
