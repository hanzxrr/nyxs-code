import { invoke } from "@/lib/ipc";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { getSecret, setSecret, deleteSecret } from "./secureStore";
import { signInCallbackPage } from "./oauthPage";
import { getLanguage } from "./i18n";
import { LocalizedError } from "./localizedError";

/** The Nyxs backend. A build for the native end-to-end tests points it at their local scripted
 *  server instead (VITE_NYXS_API_BASE, set only by e2e-native/build.mjs). */
export const AUTH_BASE = import.meta.env.VITE_NYXS_API_BASE || "https://api.nyxs.dev";

const SESSION_ACCOUNT = "auth:session";

interface LiveSession {
  token: string;
  email: string;
  uid: string;
}

/** The account this page works for. Set by the first valid session and kept until the page
 *  reloads, whatever happens to the session: what's read and saved per account (accountScope.ts)
 *  must not move to "no account" because a token expired, was revoked or was signed out. */
let account: { uid: string; email: string } | null = null;
/** The session requests are signed with; null once it ended. */
let live: LiveSession | null = null;
/** What /api/me last said, so the account still has its name and picture without a session. */
let lastUser: AuthUser | null = null;
/** Sessions the server refused: a copy of one still in the keychain isn't tried again. */
const refused = new Set<string>();
let ended = false;
let signedOut = false;

/** The session that signs requests, or null when there's none: not signed in, or it ended. */
export function getAuthSnapshot(): { token: string; email: string; uid: string } | null {
  return live;
}

/** The account in use, also once its session has ended (see `account`). */
export function getCurrentUserId(): string | null {
  return account?.uid || null;
}

/** The account in use has no session any more: the user has to sign in again (SessionNotice). */
export function isSessionEnded(): boolean {
  return ended;
}

export interface AuthUser {
  id: number;
  email: string;
  name?: string;
  picture?: string;
  /** The profile picture chosen in the app (a pixel avatar id or a photo as a `data:` image);
   *  null when none is chosen, missing from a server that doesn't keep it yet. */
  avatar?: string | null;
  orgId?: string;
  createdAt?: string;
}

export interface AuthSession {
  id: string;
  device: string | null;
  location: string | null;
  createdAt: string;
  updatedAt: string;
  current: boolean;
}

function decodeJwt(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function isExpired(token: string): boolean {
  const exp = decodeJwt(token)?.exp;
  return typeof exp !== "number" || Date.now() / 1000 >= exp;
}

function userFromToken(token: string): AuthUser | null {
  const p = decodeJwt(token);
  if (!p || typeof p.uid === "undefined") return null;
  return { id: Number(p.uid), email: String(p.email ?? ""), orgId: p.org ? String(p.org) : undefined };
}

function sessionFrom(token: string | null): LiveSession | null {
  if (!token || isExpired(token) || refused.has(sessionId(token))) return null;
  const p = decodeJwt(token);
  const uid = p?.uid != null ? String(p.uid) : "";
  if (account && uid !== account.uid) return null;
  return { token, email: String(p?.email ?? ""), uid };
}

/** What names a session: renewing it changes the token, not this. */
function sessionId(token: string): string {
  const jti = decodeJwt(token)?.jti;
  return typeof jti === "string" ? jti : token;
}

const expiry = (s: LiveSession) => Number(decodeJwt(s.token)?.exp);

/** The session token for a request, or null without a session. It comes from the keychain, where
 *  another Nyxs window may have left a newer one. The copy in memory covers a keychain that
 *  doesn't answer and another window that signed out or changed account: this page goes on with
 *  its own while the server takes it. An old one is renewed behind. */
export async function getToken(): Promise<string | null> {
  const saved = await getSecret(SESSION_ACCOUNT);
  if (signedOut) return null;
  const stored = sessionFrom(saved);
  const kept = live && sessionFrom(live.token);
  live = stored && kept ? (expiry(kept) > expiry(stored) ? kept : stored) : (stored ?? kept);
  if (live?.uid) account = { uid: live.uid, email: live.email };
  setEnded(!live && account !== null);
  if (live) renewIfDue(live.token);
  return live?.token ?? null;
}

function setEnded(next: boolean): void {
  if (ended === next) return;
  ended = next;
  emitAuthChanged();
}

/** Writes of the saved session, one at a time: a renewal that answers while the user signs out
 *  must not save the session again after it was deleted. */
let writes: Promise<unknown> = Promise.resolve();
function queued<T>(write: () => Promise<T>): Promise<T> {
  const run = writes.then(write, write);
  writes = run.catch(() => undefined);
  return run;
}

const DAY_S = 86_400;
const RENEW_TIMEOUT_MS = 20_000;
/** After a renewal, or one that failed (no connection, an error in the server). */
const RENEW_RETRY_MS = 5 * 60_000;
/** A server from before renewals: it may be updated while Nyxs is open. */
const RENEW_MISSING_MS = 60 * 60_000;
let renewing = false;
let renewAfter = 0;

/** Due after a day of use rather than near the end, so the session lasts its whole length from
 *  the last day Nyxs was used. A short one, at half of it. */
function renewalDue(token: string): boolean {
  const { iat, exp } = decodeJwt(token) ?? {};
  if (typeof iat !== "number" || typeof exp !== "number") return false;
  return Date.now() / 1000 - iat >= Math.min(DAY_S, (exp - iat) / 2);
}

function renewIfDue(token: string): void {
  if (renewing || Date.now() < renewAfter || !renewalDue(token)) return;
  renewing = true;
  renewAfter = Date.now() + RENEW_RETRY_MS;
  void renew(token)
    .catch(() => undefined)
    .finally(() => {
      renewing = false;
    });
}

/** Asks the server for a newer token of the same session. Failing changes nothing: the current
 *  one is good until it expires. Only the server saying it was revoked ends it. */
async function renew(token: string): Promise<void> {
  const res = await (tauriFetch as unknown as typeof fetch)(`${AUTH_BASE}/auth/renew`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(RENEW_TIMEOUT_MS),
  });
  if (res.status === 404 || res.status === 405) renewAfter = Date.now() + RENEW_MISSING_MS;
  if (await isRefusal(res)) return endSession(token);
  if (!res.ok) return;
  const body = (await res.json().catch(() => null)) as { token?: unknown } | null;
  const next = typeof body?.token === "string" ? sessionFrom(body.token) : null;
  if (!next) return;
  await queued(async () => {
    if (signedOut) return;
    if (live?.token === token) live = next;
    // Another window may have signed out or renewed it meanwhile: its change stays.
    if ((await getSecret(SESSION_ACCOUNT)) === token) await setSecret(SESSION_ACCOUNT, next.token);
  });
}

const REFUSALS = new Set(["missing_token", "invalid_token", "no_session", "session_revoked"]);

/** The Nyxs server refusing the session itself. Any other 401 (a Wi-Fi's sign-in page, a proxy,
 *  a model's provider) says nothing about it. */
async function isRefusal(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  const body = (await res.clone().json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === "string" && REFUSALS.has(body.error);
}

async function endSession(token: string): Promise<void> {
  // A request that left before a renewal: the newer token's own requests will tell.
  if (live && live.token !== token && sessionId(live.token) === sessionId(token)) return;
  refused.add(sessionId(token));
  await queued(async () => {
    const saved = await getSecret(SESSION_ACCOUNT);
    if (saved && sessionId(saved) === sessionId(token)) await deleteSecret(SESSION_ACCOUNT);
  });
  // Another session may be there already (signed in again from another window).
  await getToken();
}

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getToken();
  if (!token) throw new Error("Unauthorized");
  const res = await (tauriFetch as unknown as typeof fetch)(`${AUTH_BASE}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    if (await isRefusal(res)) await endSession(token);
    throw new Error("Unauthorized");
  }
  return res;
}

/** A server that doesn't answer (a captive Wi-Fi, a dead connection) must not hold what waits on
 *  it: past this, what the token says stands. */
const ME_TIMEOUT_MS = 8_000;

/** Who's signed in, read from the server when it answers. Once the session has ended it's still
 *  the account in use; `isSessionEnded` tells them apart. Null when there's no account. */
export async function getSession(): Promise<AuthUser | null> {
  const token = await getToken();
  if (!token) return signedOut ? null : accountUser();
  try {
    const res = await (tauriFetch as unknown as typeof fetch)(`${AUTH_BASE}/api/me`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(ME_TIMEOUT_MS),
    });
    if (res.ok) return (lastUser = (await res.json()) as AuthUser);
    if (await isRefusal(res)) await endSession(token);
  } catch {
    /* no connection: what the token says */
  }
  return accountUser() ?? userFromToken(token);
}

function accountUser(): AuthUser | null {
  if (!account) return null;
  return lastUser && String(lastUser.id) === account.uid ? lastUser : { id: Number(account.uid), email: account.email };
}

/** Who's signed in as far as this page knows, without asking the server: the session read from
 *  the keychain at start (`getToken`). Null without a live session (none, signed out or ended),
 *  where only `getSession` can tell. */
export function knownSignedInUser(): AuthUser | null {
  if (!live || ended) return null;
  return accountUser() ?? userFromToken(live.token);
}

let checking: Promise<unknown> | null = null;
/** For a request the Nyxs server answered with 401: asks it whether the session is still good. */
export async function checkSession(): Promise<void> {
  checking ??= getSession().finally(() => {
    checking = null;
  });
  await checking;
}

export const AUTH_CHANGED_EVENT = "nyxs:auth-changed";
function emitAuthChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

export function userInitials(user: { name?: string; email: string }): string {
  const base = (user.name?.trim() || user.email.split("@")[0] || "").trim();
  const parts = base.split(/\s+/).filter(Boolean);
  const letters = parts.length >= 2 ? parts[0][0] + parts[1][0] : base.slice(0, 2);
  return letters.toUpperCase() || "?";
}

export async function getMe(): Promise<AuthUser> {
  const res = await authedFetch("/api/me");
  if (!res.ok) throw new Error(`me_failed_${res.status}`);
  return (lastUser = (await res.json()) as AuthUser);
}

/** Saves the chosen profile picture on the account (null goes back to the account's own). Null
 *  when the server doesn't keep avatars yet, so the caller keeps it on this computer only. */
export async function updateAvatar(avatar: string | null): Promise<AuthUser | null> {
  const res = await authedFetch("/api/me/avatar", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ avatar }),
  });
  if (res.status === 404 || res.status === 405) return null;
  if (!res.ok) throw new Error(`avatar_failed_${res.status}`);
  return (await res.json()) as AuthUser;
}

export async function updateName(name: string): Promise<AuthUser> {
  const res = await authedFetch("/api/me", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`update_failed_${res.status}`);
  const user = (lastUser = (await res.json()) as AuthUser);
  emitAuthChanged();
  return user;
}

export async function listSessions(): Promise<AuthSession[]> {
  const res = await authedFetch("/api/sessions");
  if (!res.ok) throw new Error(`sessions_failed_${res.status}`);
  // Settings › Account maps over this; an unexpected body (an object, null) must not crash it.
  const body: unknown = await res.json();
  return Array.isArray(body) ? (body as AuthSession[]) : [];
}

export async function finishSession(id: string): Promise<void> {
  await authedFetch(`/api/sessions/${id}/finish`, { method: "POST" });
}

export async function logoutAll(keepCurrent = false): Promise<void> {
  await authedFetch(`/api/sessions/logout-all${keepCurrent ? "?keepCurrent=1" : ""}`, { method: "POST" });
}

export async function deleteAccount(): Promise<void> {
  await authedFetch("/api/account", { method: "DELETE" });
}

/** Closes a reserved callback port whose wait won't come (a wait of 0 just closes it). */
export const closeOAuthPort = (port: number) => invoke("oauth_wait", { port, timeoutMs: 0 }).catch(() => {});

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** PKCE: the verifier stays in the app; only its SHA-256 goes out with the sign-in. */
async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** Trades the one-time code the browser brought back for the session. Only this app knows the
 *  verifier, so a code someone else got hold of (or sent to the port) is worth nothing. */
async function sessionForCode(code: string, verifier: string): Promise<string> {
  const res = await tauriFetch(`${AUTH_BASE}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, verifier }),
  });
  const body = (await res.json().catch(() => null)) as { token?: unknown } | null;
  if (!res.ok || typeof body?.token !== "string") throw new Error("auth_failed");
  return body.token;
}

/** Signs in through the system browser. The session never passes through it: the loopback gets
 *  a one-time code, and the tab is sent on to the server's own page for this sign-in. */
async function newSession(): Promise<string> {
  const port = await invoke<number>("oauth_reserve");
  const { verifier, challenge } = await pkcePair();
  try {
    const returnUrl = `http://127.0.0.1:${port}/callback`;
    const device = encodeURIComponent(appDeviceLabel());
    await invoke("agent_open_external", {
      url: `${AUTH_BASE}/auth/google?return=${encodeURIComponent(returnUrl)}&device=${device}&challenge=${challenge}&lang=${encodeURIComponent(getLanguage())}`,
    });
  } catch (e) {
    await closeOAuthPort(port);
    throw e;
  }

  const page = { ...signInCallbackPage(), doneUrl: `${AUTH_BASE}/auth/done/` };
  const query = await invoke<string>("oauth_wait", { port, timeoutMs: 300_000, page });
  const params = new URLSearchParams(query);
  if (params.get("error")) throw new Error(params.get("error") || "auth_failed");
  const code = params.get("code");
  if (!code) throw new LocalizedError("signInNoToken", {}, "The server sent no session code.");
  return sessionForCode(code, verifier);
}

const saveSession = (token: string) => queued(() => setSecret(SESSION_ACCOUNT, token));

/** The sign-in screen's. The app reloads after it. */
export async function signInWithGoogle(): Promise<AuthUser> {
  const token = await newSession();
  await saveSession(token);
  return (await getMe().catch(() => null)) ?? userFromToken(token) ?? { id: 0, email: "" };
}

/** `other`: the user picked another account in the browser. Nothing has changed; `switchAccount`
 *  saves its session, and the app must reload right after. */
export type SignInAgain = { status: "in" } | { status: "other"; email: string; switchAccount: () => Promise<void> };

/** Signs in again without leaving what's open, once the session of the account in use ended. */
export async function signInAgain(): Promise<SignInAgain> {
  const token = await newSession();
  const user = userFromToken(token);
  if (account && String(user?.id) !== account.uid) {
    return { status: "other", email: user?.email ?? "", switchAccount: () => saveSession(token) };
  }
  await saveSession(token);
  live = sessionFrom(token) ?? live;
  await getToken();
  return { status: "in" };
}

/** Signs out. The app must reload after it: until then the page still works for the account. */
export async function signOut(): Promise<void> {
  signedOut = true;
  live = null;
  setEnded(false);
  await queued(() => deleteSecret(SESSION_ACCOUNT));
}

function appDeviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Mac OS X|Macintosh/.test(ua)
      ? "macOS"
      : /Linux/.test(ua)
        ? "Linux"
        : "";
  return os ? `Nyxs Desktop (${os})` : "Nyxs Desktop";
}
