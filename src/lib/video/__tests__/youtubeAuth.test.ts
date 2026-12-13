import { beforeEach, describe, expect, it, vi } from "vitest";

// Signing in, the tokens and what each one may do are tested in Rust, against a fake Google
// (src-tauri/src/connectors/youtube_tests.rs). Here, what the interface asks and what it's told.

const tauri = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri }));
vi.mock("@/lib/oauthPage", () => ({ connectorCallbackPage: vi.fn(async () => ({ connectedTitle: "ok" })) }));

import { canReadYouTubeResults, connectYouTube, disconnectYouTube, isYouTubeConnected, parseClientFile, YOUTUBE_PERMISSIONS, YouTubeAuthError, youtubeChannel, youtubeRead, youtubeReadChannel, youtubeReady } from "@/lib/video/youtubeAuth";

const CLIENT = { clientId: "123-abc.apps.googleusercontent.com", clientSecret: "shh" };
const CHANNEL = { id: "UC1", title: "Ink Facts", thumbnail: null };
const calls = () => tauri.mock.calls.map(([cmd, args]) => [cmd, args]);

beforeEach(() => {
  tauri.mockReset();
});

describe("connecting YouTube", () => {
  it("hands Google's client to Rust and gets the channel back", async () => {
    tauri.mockResolvedValue(CHANNEL);
    expect(await connectYouTube(CLIENT)).toEqual(CHANNEL);
    expect(calls()).toEqual([["youtube_connect", { flow: expect.any(String), ...CLIENT, page: { connectedTitle: "ok" } }]]);
  });

  it("is called off with one cancel, and says so", async () => {
    const ctrl = new AbortController();
    tauri.mockImplementation(async (cmd: string) => {
      if (cmd !== "youtube_connect") return undefined;
      ctrl.abort();
      throw { code: "cancelled", message: "The sign-in was cancelled." };
    });
    await expect(connectYouTube(CLIENT, ctrl.signal)).rejects.toMatchObject({ code: "cancelled" });
    const [[, start], [cmd, cancel]] = calls();
    expect([cmd, cancel]).toEqual(["connector_sign_in_cancel", { flow: start.flow }]);
    tauri.mockClear();
    await expect(connectYouTube(CLIENT, ctrl.signal)).rejects.toMatchObject({ code: "cancelled" });
    expect(calls()).toEqual([]);
  });

  it("tells the sign-in's problems from any other", async () => {
    for (const code of ["missingScope", "noRefreshToken", "noChannel", "notSaved", "google"]) {
      tauri.mockRejectedValueOnce({ code, message: "why" });
      const e = await connectYouTube(CLIENT).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(YouTubeAuthError);
      expect(e).toMatchObject({ code, message: "why" });
    }
    tauri.mockRejectedValueOnce({ code: "oauthTimedOut", message: "late" });
    expect(await connectYouTube(CLIENT).catch((x: unknown) => x)).not.toBeInstanceOf(YouTubeAuthError);
  });

  it("only needs uploading and the channel", () => {
    expect(YOUTUBE_PERMISSIONS.filter((p) => p.required).map((p) => p.id)).toEqual(["upload", "channel"]);
    expect(YOUTUBE_PERMISSIONS.filter((p) => p.readOnly).map((p) => p.id)).toEqual(["channel", "results"]);
  });

  it("reads Google's file for a desktop client and no other", async () => {
    expect(parseClientFile(JSON.stringify({ installed: { client_id: CLIENT.clientId, client_secret: "shh" } }))).toEqual(CLIENT);
    expect(() => parseClientFile(JSON.stringify({ web: { client_id: "x" } }))).toThrow(/Desktop app/);
    expect(() => parseClientFile("hello")).toThrow(/JSON/);
    expect(() => parseClientFile(JSON.stringify({ installed: { client_id: "x", client_secret: "y" } }))).toThrow(/googleusercontent/);
    await expect(connectYouTube({ clientId: "x", clientSecret: "y" })).rejects.toMatchObject({ code: "badClient" });
    expect(calls()).toEqual([]);
  });
});

describe("the sign-in afterwards", () => {
  it("reads the channel and its numbers apart from what can upload", async () => {
    tauri.mockResolvedValue(CHANNEL);
    await youtubeChannel();
    await youtubeReadChannel();
    await youtubeReady();
    await youtubeRead("videos", { id: "a" });
    expect(calls()).toEqual([
      ["youtube_channel", { reading: false }],
      ["youtube_channel", { reading: true }],
      ["youtube_ready", undefined],
      ["youtube_read", { report: "videos", params: { id: "a" } }],
    ]);
  });

  it("counts as not connected when it can't be told", async () => {
    tauri.mockRejectedValue("locked");
    expect(await isYouTubeConnected()).toBe(false);
    expect(await canReadYouTubeResults()).toBe(false);
  });

  it("is forgotten whole in one command", async () => {
    tauri.mockResolvedValue({ told: false, forgotten: true });
    expect(await disconnectYouTube()).toEqual({ told: false, forgotten: true });
    expect(calls()).toEqual([["youtube_disconnect", undefined]]);
  });
});
