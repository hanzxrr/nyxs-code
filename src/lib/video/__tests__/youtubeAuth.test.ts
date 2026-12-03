import { beforeEach, describe, expect, it, vi } from "vitest";

const keychain = vi.hoisted(() => ({ map: new Map<string, string>(), broken: false }));
vi.mock("@/lib/secureStore", () => ({
  getSecret: vi.fn(async (k: string) => keychain.map.get(k) ?? null),
  setSecret: vi.fn(async (k: string, v: string) => void (keychain.broken || keychain.map.set(k, v))),
  deleteSecret: vi.fn(async (k: string) => void keychain.map.delete(k)),
}));
const google = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: google }));
const browser = vi.hoisted(() => ({ opened: [] as string[], answer: (_url: URL): string => "" }));
const forget = vi.hoisted(() => ({ calls: 0, fails: false }));
vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: { url?: string }) => {
    if (cmd === "oauth_reserve") return 4321;
    if (cmd === "agent_open_external") return void browser.opened.push(String(args.url));
    if (cmd === "video_channel_forget_youtube") {
      forget.calls++;
      if (forget.fails) throw new Error("locked");
      return undefined;
    }
    if (cmd === "oauth_wait") return browser.answer(new URL(browser.opened.at(-1) ?? "http://x"));
    return undefined;
  }),
}));
vi.mock("@/lib/auth", () => ({ closeOAuthPort: vi.fn(async () => undefined) }));
vi.mock("@/lib/oauthPage", () => ({ connectorCallbackPage: vi.fn(async () => ({})) }));

import { canReadYouTubeResults, connectYouTube, disconnectYouTube, isYouTubeConnected, parseClientFile, YOUTUBE_PERMISSIONS, youtubeAccessToken, youtubeChannel, youtubeReadToken } from "@/lib/video/youtubeAuth";

const CLIENT = { clientId: "123-abc.apps.googleusercontent.com", clientSecret: "shh" };
const UPLOAD = "https://www.googleapis.com/auth/youtube.upload";
const READ = "https://www.googleapis.com/auth/youtube.readonly";
const RESULTS = "https://www.googleapis.com/auth/yt-analytics.readonly";
const SCOPES = `${UPLOAD} ${READ} ${RESULTS}`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const agree = (url: URL) => `code=c0de&state=${url.searchParams.get("state")}`;

/** A Google that gives tokens and one channel. */
function fakeGoogle(token: Record<string, unknown> = {}, items: unknown[] = [{ id: "UC1", snippet: { title: "Ink Facts" } }]) {
  google.mockImplementation(async (url: string) => {
    if (url.includes("/token")) return json({ access_token: "a1", refresh_token: "r1", expires_in: 3600, scope: SCOPES, ...token });
    if (url.includes("/channels")) return json({ items });
    return json({});
  });
}

const bodyOf = (call: unknown[]) => new URLSearchParams(String((call[1] as RequestInit | undefined)?.body ?? ""));

beforeEach(() => {
  keychain.map.clear();
  keychain.broken = false;
  browser.opened = [];
  browser.answer = agree;
  google.mockReset();
  Object.assign(forget, { calls: 0, fails: false });
});

describe("connecting YouTube", () => {
  it("signs in through the browser and keeps everything in the keychain", async () => {
    fakeGoogle();
    expect(await connectYouTube(CLIENT)).toMatchObject({ id: "UC1", title: "Ink Facts" });
    const url = new URL(browser.opened[0]);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toBe(SCOPES);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:4321/callback");
    expect(url.toString()).not.toContain("shh");
    expect(bodyOf(google.mock.calls[0]).get("code_verifier")).toBeTruthy();
    expect(await isYouTubeConnected()).toBe(true);
    expect([...keychain.map.keys()]).toEqual(["youtube-publish"]);
  });

  it("asks for everything once, and works without the results if the user unticks them", async () => {
    expect(YOUTUBE_PERMISSIONS.filter((p) => p.readOnly).every((p) => p.scope.endsWith(".readonly"))).toBe(true);
    expect(YOUTUBE_PERMISSIONS.filter((p) => p.required).map((p) => p.id)).toEqual(["upload", "channel"]);
    fakeGoogle({ scope: `${READ} ${UPLOAD}` });
    await connectYouTube(CLIENT);
    expect(new URL(browser.opened[0]).searchParams.get("scope")).toBe(SCOPES);
    expect(await canReadYouTubeResults()).toBe(false);
    expect(await youtubeAccessToken()).toBe("a1");
    fakeGoogle();
    await connectYouTube(CLIENT);
    expect(await canReadYouTubeResults()).toBe(true);
  });

  it("keeps nothing when something is missing", async () => {
    fakeGoogle({ scope: "https://www.googleapis.com/auth/youtube.upload" });
    await expect(connectYouTube(CLIENT)).rejects.toMatchObject({ code: "missingScope" });
    fakeGoogle({ refresh_token: undefined });
    await expect(connectYouTube(CLIENT)).rejects.toMatchObject({ code: "noRefreshToken" });
    fakeGoogle({}, []);
    await expect(connectYouTube(CLIENT)).rejects.toMatchObject({ code: "noChannel" });
    fakeGoogle();
    browser.answer = () => "code=c0de&state=other";
    await expect(connectYouTube(CLIENT)).rejects.toMatchObject({ code: "google" });
    expect(keychain.map.size).toBe(0);
    browser.answer = agree;
    keychain.broken = true;
    await expect(connectYouTube(CLIENT)).rejects.toMatchObject({ code: "notSaved" });
  });

  it("reads Google's file for a desktop client and no other", () => {
    expect(parseClientFile(JSON.stringify({ installed: { client_id: CLIENT.clientId, client_secret: "shh" } }))).toEqual(CLIENT);
    expect(() => parseClientFile(JSON.stringify({ web: { client_id: "x" } }))).toThrow(/Desktop app/);
    expect(() => parseClientFile("hello")).toThrow(/JSON/);
    expect(() => parseClientFile(JSON.stringify({ installed: { client_id: "x", client_secret: "y" } }))).toThrow(/googleusercontent/);
  });
});

describe("the sign-in afterwards", () => {
  const saved = (expiresAt: number) => keychain.map.set("youtube-publish", JSON.stringify({ ...CLIENT, accessToken: "old", refreshToken: "r1", expiresAt, scopes: SCOPES.split(" ") }));

  it("renews the token once when it's about to lapse", async () => {
    saved(Date.now() + 10_000);
    fakeGoogle({ access_token: "new", refresh_token: undefined });
    expect(await Promise.all([youtubeAccessToken(), youtubeAccessToken()])).toEqual(["new", "new"]);
    expect(google).toHaveBeenCalledTimes(1);
    expect(keychain.map.get("youtube-publish")).toContain('"refreshToken":"r1"');
    expect(await youtubeAccessToken()).toBe("new");
    expect(google).toHaveBeenCalledTimes(1);
  });

  it("says so when Google took the permission back or there is none", async () => {
    await expect(youtubeAccessToken()).rejects.toMatchObject({ code: "notConnected" });
    saved(0);
    google.mockResolvedValue(json({ error: "invalid_grant" }, 400));
    await expect(youtubeAccessToken()).rejects.toMatchObject({ code: "signInExpired" });
  });

  it("asks for the channel each time", async () => {
    saved(Date.now() + 3_600_000);
    fakeGoogle();
    expect((await youtubeChannel()).title).toBe("Ink Facts");
    expect(google.mock.calls[0][1]).toMatchObject({ headers: { Authorization: "Bearer old" } });
  });

  it("forgets it here and takes it back at Google", async () => {
    saved(0);
    fakeGoogle();
    expect(await disconnectYouTube()).toEqual({ told: true, forgotten: true });
    expect(forget.calls).toBe(1);
    expect(String(google.mock.calls[0][0])).toContain("oauth2.googleapis.com/revoke");
    expect(bodyOf(google.mock.calls[0]).get("token")).toBe("r1");
    expect(await isYouTubeConnected()).toBe(false);
    saved(0);
    google.mockRejectedValue(new Error("offline"));
    forget.fails = true;
    expect(await disconnectYouTube()).toEqual({ told: false, forgotten: false });
    expect(await isYouTubeConnected()).toBe(false);
  });

  it("isn't brought back by a renewal that ends after disconnecting", async () => {
    saved(0);
    let answer: (r: Response) => void = () => {};
    google.mockImplementation((url: string) => (url.includes("/token") ? new Promise<Response>((r) => (answer = r)) : Promise.resolve(json({}))));
    const renewal = youtubeAccessToken();
    await vi.waitFor(() => expect(google).toHaveBeenCalledTimes(1));
    await disconnectYouTube();
    answer(json({ access_token: "late", expires_in: 3600 }));
    await expect(renewal).rejects.toMatchObject({ code: "notConnected" });
    expect(await isYouTubeConnected()).toBe(false);
  });
});

describe("the token that only reads", () => {
  const saved = (scopes: string[]) => keychain.map.set("youtube-publish", JSON.stringify({ ...CLIENT, accessToken: "full", refreshToken: `r-${scopes.length}-${Math.random()}`, expiresAt: Date.now() + 3_600_000, scopes }));

  it("asks Google for the read-only permissions alone, and is never stored", async () => {
    saved([UPLOAD, READ, RESULTS]);
    google.mockResolvedValue(json({ access_token: "ro", expires_in: 3600, scope: `${READ} ${RESULTS}` }));
    expect(await youtubeReadToken()).toBe("ro");
    expect(bodyOf(google.mock.calls[0]).get("scope")).toBe(`${READ} ${RESULTS}`);
    expect(await youtubeReadToken()).toBe("ro");
    expect(google).toHaveBeenCalledTimes(1);
    expect([...keychain.map.values()].join()).not.toContain('"ro"');
    expect(await youtubeAccessToken()).toBe("full");
  });

  it("is refused if it could upload, or if Google doesn't say", async () => {
    for (const scope of [SCOPES, "https://www.googleapis.com/auth/youtube", undefined]) {
      saved([UPLOAD, READ, RESULTS]);
      google.mockResolvedValue(json({ access_token: "wide", expires_in: 3600, scope }));
      await expect(youtubeReadToken()).rejects.toMatchObject({ code: "google" });
    }
  });

  it("asks only for what was granted, and goes with the sign-in", async () => {
    saved([UPLOAD, READ]);
    google.mockResolvedValue(json({ access_token: "ro2", expires_in: 3600, scope: READ }));
    expect(await youtubeReadToken()).toBe("ro2");
    expect(bodyOf(google.mock.calls[0]).get("scope")).toBe(READ);
    await disconnectYouTube();
    await expect(youtubeReadToken()).rejects.toMatchObject({ code: "notConnected" });
  });
});
