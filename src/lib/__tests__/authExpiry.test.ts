import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const httpFetch = vi.fn();
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: httpFetch }));
const invoke = vi.fn();
vi.mock("@/lib/ipc", () => ({ invoke }));

const SESSION = "auth:session";
const secrets = new Map<string, string>();
/** The keychain refusing to answer for a moment: `getSecret` says null, as in the app. */
let keychainDown = false;
vi.mock("@/lib/secureStore", () => ({
  getSecret: vi.fn(async (k: string) => (keychainDown ? null : (secrets.get(k) ?? null))),
  setSecret: vi.fn(async (k: string, v: string) => void secrets.set(k, v)),
  deleteSecret: vi.fn(async (k: string) => void secrets.delete(k)),
}));

const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "");
/** An unsigned session as the server makes them: the app only decodes it. */
const token = (o: { uid?: number; jti?: string; age?: number; life?: number } = {}) => {
  const iat = now() - (o.age ?? 0);
  return `x.${b64({ uid: o.uid ?? 7, email: `u${o.uid ?? 7}@example.com`, jti: o.jti ?? "s1", iat, exp: iat + (o.life ?? 30 * DAY) })}.y`;
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const sentTo = (path: string) => httpFetch.mock.calls.filter(([url]) => String(url).endsWith(path));
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

async function load() {
  vi.resetModules();
  const auth = await import("@/lib/auth");
  const { accountKey } = await import("@/lib/accountScope");
  return { ...auth, accountKey };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-13T12:00:00Z"), toFake: ["Date"] });
  secrets.clear();
  keychainDown = false;
  httpFetch.mockReset();
  httpFetch.mockImplementation(async () => json({ error: "not_found" }, 404));
  invoke.mockReset();
});
afterEach(() => void vi.useRealTimers());

const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

describe("the account while Nyxs is open", () => {
  it("stays the same when the session expires", async () => {
    secrets.set(SESSION, token());
    const a = await load();
    await a.getToken();
    expect(a.accountKey("k")).toBe("k::7");

    later(31 * DAY);
    expect(await a.getToken()).toBeNull();
    expect(a.getCurrentUserId()).toBe("7");
    expect(a.accountKey("k")).toBe("k::7");
    expect(a.isSessionEnded()).toBe(true);
    expect(a.getAuthSnapshot()).toBeNull();
    expect(await a.getSession()).toMatchObject({ id: 7, email: "u7@example.com" });
  });

  it("stays the same when the session is revoked, and its token is dropped", async () => {
    secrets.set(SESSION, token());
    const a = await load();
    await a.getToken();
    httpFetch.mockImplementation(async () => json({ error: "session_revoked" }, 401));
    await a.checkSession();
    expect(a.isSessionEnded()).toBe(true);
    expect(await a.getToken()).toBeNull();
    expect(a.accountKey("k")).toBe("k::7");
    expect(secrets.has(SESSION)).toBe(false);
  });

  it("stays the same until the page reloads after signing out", async () => {
    secrets.set(SESSION, token());
    const a = await load();
    await a.getToken();
    await a.signOut();
    expect(await a.getToken()).toBeNull();
    expect(a.accountKey("k")).toBe("k::7");
    // Asked for: there's nothing to warn about.
    expect(a.isSessionEnded()).toBe(false);
  });

  it("keeps its session when the keychain doesn't answer, or another window changes account", async () => {
    const own = token();
    secrets.set(SESSION, own);
    const a = await load();
    await a.getToken();
    keychainDown = true;
    expect(await a.getToken()).toBe(own);
    keychainDown = false;
    secrets.set(SESSION, token({ uid: 9, jti: "other" }));
    expect(await a.getToken()).toBe(own);
    expect(a.accountKey("k")).toBe("k::7");
  });

  it("doesn't end over a 401 that isn't the Nyxs server's", async () => {
    secrets.set(SESSION, token());
    const a = await load();
    httpFetch.mockImplementation(async () => new Response("<h1>Wi-Fi login</h1>", { status: 401 }));
    expect(await a.getSession()).toMatchObject({ id: 7 });
    expect(a.isSessionEnded()).toBe(false);
    expect(secrets.has(SESSION)).toBe(true);
  });

  it("is none when Nyxs starts with an expired session", async () => {
    secrets.set(SESSION, token({ age: 40 * DAY }));
    const a = await load();
    expect(await a.getSession()).toBeNull();
    expect(a.getCurrentUserId()).toBeNull();
    expect(a.isSessionEnded()).toBe(false);
  });
});

describe("renewing the session", () => {
  const renews = () => sentTo("/auth/renew");

  it("happens once for many requests at a time, and the new one is used and kept", async () => {
    const old = token({ age: 2 * DAY });
    const fresh = token();
    secrets.set(SESSION, old);
    httpFetch.mockImplementation(async () => json({ token: fresh }));
    const a = await load();
    expect(await Promise.all([a.getToken(), a.getToken(), a.getToken()])).toEqual([old, old, old]);
    await flush();
    expect(renews()).toHaveLength(1);
    expect(renews()[0][1]).toMatchObject({ method: "POST", headers: { Authorization: `Bearer ${old}` } });
    expect(secrets.get(SESSION)).toBe(fresh);
    expect(await a.getToken()).toBe(fresh);
    await flush();
    expect(renews()).toHaveLength(1);
  });

  it("isn't asked for while the session is recent", async () => {
    secrets.set(SESSION, token({ age: DAY / 2 }));
    const a = await load();
    await a.getToken();
    await flush();
    expect(renews()).toHaveLength(0);
  });

  it("failing without a connection keeps the session, and is tried again later", async () => {
    const old = token({ age: 2 * DAY });
    secrets.set(SESSION, old);
    httpFetch.mockRejectedValue(new Error("offline"));
    const a = await load();
    expect(await a.getToken()).toBe(old);
    await flush();
    expect(await a.getToken()).toBe(old);
    await flush();
    expect(renews()).toHaveLength(1);
    expect(a.isSessionEnded()).toBe(false);
    later(6 * 60);
    await a.getToken();
    await flush();
    expect(renews()).toHaveLength(2);
  });

  it("is left for later with a server that can't renew yet", async () => {
    const old = token({ age: 2 * DAY });
    secrets.set(SESSION, old);
    const a = await load();
    await a.getToken();
    await flush();
    later(6 * 60);
    expect(await a.getToken()).toBe(old);
    await flush();
    expect(renews()).toHaveLength(1);
    expect(a.isSessionEnded()).toBe(false);
  });

  it("refused because it was revoked ends the session", async () => {
    secrets.set(SESSION, token({ age: 2 * DAY }));
    httpFetch.mockImplementation(async () => json({ error: "session_revoked" }, 401));
    const a = await load();
    await a.getToken();
    await flush();
    expect(a.isSessionEnded()).toBe(true);
    expect(secrets.has(SESSION)).toBe(false);
    expect(a.accountKey("k")).toBe("k::7");
  });

  it("doesn't bring back a session signed out meanwhile", async () => {
    secrets.set(SESSION, token({ age: 2 * DAY }));
    let answer!: (r: Response) => void;
    httpFetch.mockImplementation(() => new Promise((r) => (answer = r)));
    const a = await load();
    await a.getToken();
    await a.signOut();
    answer(json({ token: token() }));
    await flush();
    expect(secrets.has(SESSION)).toBe(false);
    expect(await a.getToken()).toBeNull();
  });

  it("doesn't take another account's token", async () => {
    const old = token({ age: 2 * DAY });
    secrets.set(SESSION, old);
    httpFetch.mockImplementation(async () => json({ token: token({ uid: 9 }) }));
    const a = await load();
    await a.getToken();
    await flush();
    expect(secrets.get(SESSION)).toBe(old);
    expect(await a.getToken()).toBe(old);
  });
});

describe("signing in again", () => {
  const signsInAs = (session: string) => {
    invoke.mockImplementation(async (cmd: string) => (cmd === "oauth_reserve" ? 4321 : cmd === "oauth_wait" ? "code=one-time" : ""));
    httpFetch.mockImplementation(async (url: string) => (url.endsWith("/auth/token") ? json({ token: session }) : json({ id: 7, email: "u7@example.com" })));
  };
  const ended = async () => {
    secrets.set(SESSION, token());
    const a = await load();
    await a.getToken();
    later(31 * DAY);
    await a.getToken();
    expect(a.isSessionEnded()).toBe(true);
    return a;
  };

  it("with the same account goes on where it was", async () => {
    const a = await ended();
    const fresh = token({ jti: "s2" });
    signsInAs(fresh);
    expect(await a.signInAgain()).toEqual({ status: "in" });
    expect(a.isSessionEnded()).toBe(false);
    expect(await a.getToken()).toBe(fresh);
  });

  it("with another account changes nothing until the user says so", async () => {
    const a = await ended();
    const other = token({ uid: 9, jti: "s9" });
    signsInAs(other);
    const result = await a.signInAgain();
    expect(result).toMatchObject({ status: "other", email: "u9@example.com" });
    expect(secrets.get(SESSION)).not.toBe(other);
    expect(a.isSessionEnded()).toBe(true);
    if (result.status === "other") await result.switchAccount();
    expect(secrets.get(SESSION)).toBe(other);
    // The page still works for its account: the reload is what changes it.
    expect(a.accountKey("k")).toBe("k::7");
  });
});

describe("the account known at start, without the server", () => {
  it("is the saved session's while it lasts, and none once it expired", async () => {
    secrets.set(SESSION, token());
    const a = await load();
    expect(a.knownSignedInUser()).toBeNull();
    await a.getToken();
    expect(a.knownSignedInUser()).toMatchObject({ id: 7, email: "u7@example.com" });
    later(31 * DAY);
    await a.getToken();
    expect(a.knownSignedInUser()).toBeNull();
  });

  it("asks /api/me with a time limit, so a server that never answers can't hold the app", async () => {
    secrets.set(SESSION, token());
    const a = await load();
    await a.getSession();
    const [, init] = sentTo("/api/me")[0];
    expect((init as RequestInit).signal).toBeInstanceOf(AbortSignal);
  });
});
