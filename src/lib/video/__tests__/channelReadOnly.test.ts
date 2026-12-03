import { beforeEach, describe, expect, it, vi } from "vitest";

// The real sign-in (`youtubeAuth`) and the real reading (`channelYouTube`) against a fake Google:
// what reads the channel must never carry the token that can upload.

const UPLOAD = "https://www.googleapis.com/auth/youtube.upload";
const READ = "https://www.googleapis.com/auth/youtube.readonly";
const RESULTS = "https://www.googleapis.com/auth/yt-analytics.readonly";

const keychain = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/secureStore", () => ({
  getSecret: vi.fn(async (k: string) => keychain.get(k) ?? null),
  setSecret: vi.fn(async (k: string, v: string) => void keychain.set(k, v)),
  deleteSecret: vi.fn(async (k: string) => void keychain.delete(k)),
}));
vi.mock("@/lib/auth", () => ({ closeOAuthPort: vi.fn(async () => undefined) }));
vi.mock("@/lib/oauthPage", () => ({ connectorCallbackPage: vi.fn(async () => ({})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock("@/lib/workspace", () => ({ loadWorkspace: () => "/w" }));

const store = vi.hoisted(() => ({ youtube: { revision: 0, data: null as unknown } }));
vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: { data?: unknown }) => {
    if (cmd === "video_channel_read") return structuredClone({ memory: { revision: 0, data: null }, youtube: store.youtube });
    if (cmd === "video_channel_write") return (store.youtube = { revision: store.youtube.revision + 1, data: args.data }).revision;
    if (cmd === "video_channel_forget_youtube") return void (store.youtube = { revision: 0, data: null });
    throw new Error(`unexpected command ${cmd}`);
  }),
}));

const google = vi.hoisted(() => ({ asked: [] as { url: URL; method: string; bearer: string | null }[], scopeFor: (wanted: string): string | undefined => wanted }));
vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: vi.fn(async (address: string, init: RequestInit = {}) => {
    const url = new URL(address);
    google.asked.push({ url, method: init.method ?? "GET", bearer: new Headers(init.headers).get("Authorization") });
    const json = (body: unknown) => new Response(JSON.stringify(body));
    if (url.pathname === "/token") {
      const wanted = new URLSearchParams(String(init.body)).get("scope");
      return json({ access_token: wanted ? "only-looks" : "can-upload", expires_in: 3600, scope: wanted ? google.scopeFor(wanted) : `${UPLOAD} ${READ} ${RESULTS}` });
    }
    if (url.pathname.endsWith("/channels")) return json({ items: [{ id: "UC1", snippet: { title: "Paper Tales" } }] });
    if (url.pathname.endsWith("/videos")) return json({ items: [{ id: "abcdefghijk", snippet: { channelId: "UC1", publishedAt: "2027-01-04T18:00:00Z" }, statistics: {}, status: { privacyStatus: "public" } }] });
    return json({ columnHeaders: [], rows: [] });
  }),
}));

import { newCard } from "@/lib/video/channelMemory";
import { refreshYouTube } from "@/lib/video/channelYouTube";
import { youtubeAccessToken } from "@/lib/video/youtubeAuth";

let seq = 0;
const signedIn = (scopes: string[]) =>
  keychain.set("youtube-publish", JSON.stringify({ clientId: "1-a.apps.googleusercontent.com", clientSecret: "s", accessToken: "can-upload", refreshToken: `r${++seq}`, expiresAt: Date.now() + 3_600_000, scopes }));
const refresh = () => refreshYouTube("/w", [{ ...newCard(), id: "v1", videoId: "abcdefghijk" }], Date.parse("2027-03-01T00:00:00Z"));

beforeEach(() => {
  keychain.clear();
  store.youtube = { revision: 0, data: null };
  google.asked = [];
  google.scopeFor = (wanted) => wanted;
});

describe("reading the channel", () => {
  it("carries only the token that looks, and only GETs", async () => {
    signedIn([UPLOAD, READ, RESULTS]);
    expect((await refresh()).problem).toBeNull();
    const calls = google.asked.filter((a) => a.url.pathname !== "/token");
    // The channel, the totals, four windows and the curve.
    expect(calls).toHaveLength(7);
    expect(new Set(calls.map((c) => c.bearer))).toEqual(new Set(["Bearer only-looks"]));
    expect(new Set(calls.map((c) => c.method))).toEqual(new Set(["GET"]));
    // And the other one is still there for the publish dialog.
    expect(await youtubeAccessToken()).toBe("can-upload");
  });

  it("doesn't ask YouTube anything when Google gives a token that could do more, or doesn't say", async () => {
    for (const scope of [`${READ} ${UPLOAD}`, "https://www.googleapis.com/auth/youtube", undefined]) {
      signedIn([UPLOAD, READ, RESULTS]);
      google.asked = [];
      google.scopeFor = () => scope;
      expect((await refresh()).problem?.problem).toBe("other");
      expect(google.asked.map((a) => a.url.pathname)).toEqual(["/token"]);
    }
  });

  it("doesn't fall back to the full token when reading wasn't allowed", async () => {
    signedIn([UPLOAD]);
    expect((await refresh()).problem?.problem).toBe("noPermission");
    expect(google.asked).toEqual([]);
  });
});
