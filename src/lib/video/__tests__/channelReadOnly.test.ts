import { beforeEach, describe, expect, it, vi } from "vitest";

// The real reading (`channelYouTube`) against Rust's commands: what reads the channel must never
// ask with the sign-in that can upload. That the reading token can only look is Rust's part
// (src-tauri/src/connectors/youtube_tests.rs).

vi.mock("@/lib/oauthPage", () => ({ connectorCallbackPage: vi.fn(async () => ({})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock("@/lib/workspace", () => ({ loadWorkspace: () => "/w" }));

const rust = vi.hoisted(() => ({ asked: [] as { cmd: string; args: Record<string, unknown> }[], youtube: { revision: 0, data: null as unknown }, problem: null as { on: string; code: string } | null }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    if (cmd === "video_channel_read") return structuredClone({ memory: { revision: 0, data: null }, youtube: rust.youtube });
    if (cmd === "video_channel_write") return (rust.youtube = { revision: rust.youtube.revision + 1, data: args.data }).revision;
    if (cmd === "video_channel_forget_youtube") return void (rust.youtube = { revision: 0, data: null });
    if (cmd === "youtube_connected") return true;
    rust.asked.push({ cmd, args });
    if (rust.problem?.on === cmd) throw { code: rust.problem.code, message: "why" };
    if (cmd === "youtube_channel") return { id: "UC1", title: "Paper Tales", thumbnail: null };
    if (cmd !== "youtube_read") throw new Error(`unexpected command ${cmd}`);
    const body = args.report === "videos" ? { items: [{ id: "abcdefghijk", snippet: { channelId: "UC1", publishedAt: "2027-01-04T18:00:00Z" }, statistics: {}, status: { privacyStatus: "public" } }] } : { columnHeaders: [], rows: [] };
    return { status: 200, body };
  }),
}));

import { newCard } from "@/lib/video/channelMemory";
import { refreshYouTube } from "@/lib/video/channelYouTube";

const refresh = () => refreshYouTube("/w", [{ ...newCard(), id: "v1", videoId: "abcdefghijk" }], Date.parse("2027-03-01T00:00:00Z"));

beforeEach(() => {
  Object.assign(rust, { asked: [], youtube: { revision: 0, data: null }, problem: null });
});

describe("reading the channel", () => {
  it("goes only through the commands that can't change anything", async () => {
    expect((await refresh()).problem).toBeNull();
    // The channel, the totals, four windows and the curve.
    expect(rust.asked.map((a) => a.cmd)).toEqual(["youtube_channel", ...Array(6).fill("youtube_read")]);
    expect(rust.asked[0].args).toEqual({ reading: true });
    expect(rust.asked.slice(1).map((a) => a.args.report)).toEqual(["videos", ...Array(5).fill("analytics")]);
  });

  it("stops, without asking another way, when there is no token that only looks", async () => {
    for (const [code, problem] of [["google", "other"], ["missingScope", "noPermission"], ["other", "offline"]]) {
      rust.asked = [];
      rust.problem = { on: "youtube_channel", code };
      expect((await refresh()).problem?.problem).toBe(problem);
      expect(rust.asked).toHaveLength(1);
    }
  });

  it("deletes what it had when Google took the permission back, also halfway", async () => {
    for (const on of ["youtube_channel", "youtube_read"]) {
      rust.youtube = { revision: 1, data: { channelId: "UC1", videos: [] } };
      rust.problem = { on, code: "signInExpired" };
      expect(await refresh()).toMatchObject({ data: null, problem: { problem: "notConnected" } });
      expect(rust.youtube.data).toBeNull();
    }
  });
});
