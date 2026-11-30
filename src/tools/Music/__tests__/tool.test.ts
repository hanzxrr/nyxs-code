// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  opened: [] as string[],
  page: null as ((script: string) => string) | null,
}));

vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: { url?: string; script?: string }) => {
    if (cmd === "preview_open") {
      if (args.url) fake.opened.push(args.url);
      return undefined;
    }
    if (cmd === "music_page_run") return fake.page?.(args.script ?? "") ?? "null";
    return null;
  }),
}));
vi.mock("@/lib/music/youtubeEngine/source", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/youtubeEngine/source")>()),
  loadEngineSource: async () => "window.__nyxsYt = window.__fakeYt;",
}));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (p: string) => `asset://${p}` }));
vi.mock("@/lib/desktopOs", () => ({ desktopOs: () => "windows" }));
vi.stubGlobal("Audio", class extends EventTarget {
  src = "";
  paused = true;
  volume = 1;
  async play() { this.paused = false; this.dispatchEvent(new Event("play")); }
  pause() { this.paused = true; this.dispatchEvent(new Event("pause")); }
  removeAttribute() {}
});

const { runMusic } = await import("../tool");
const { handleMusicMcp } = await import("@/lib/musicMcp");
const { __musicForTests: store, connectYouTube, findLocalTrack, nowPlaying } = await import("@/lib/music/player");
const { closeYoutubeHost } = await import("@/lib/music/youtubeMusic");
const { FakeEngine, hiddenPage } = await import("@/lib/music/__tests__/fakeEngine");

const track = (title: string, artist: string | null = null) => ({ path: `C:/m/${title}.mp3`, title, artist, album: null, duration: 100 });
let engine: InstanceType<typeof FakeEngine>;

beforeEach(async () => {
  store.reset();
  localStorage.clear();
  await closeYoutubeHost();
  fake.opened = [];
  engine = new FakeEngine();
  engine.song = { id: "abc_123", title: "Nosotros", artist: "Anuel AA", cover: null, duration: 200 };
  fake.page = hiddenPage(engine);
});

describe("Music tool", () => {
  it("won't use YouTube Music once the user disconnects it", async () => {
    store.patch({ youtubeConnected: false });
    const out = await runMusic({ action: "play", query: "Nosotros", service: "youtube_music" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("Settings > Music");
    expect(fake.opened).toEqual([]);
  });

  it("searches YouTube Music and answers with what is really playing", async () => {
    await connectYouTube();
    const out = await runMusic({ action: "play", query: "Anuel AA Nosotros" });
    expect(out).toEqual({ ok: true, text: 'Playing "Nosotros" by Anuel AA on YouTube Music.' });
    expect(engine.calls).toContain("playQuery:Anuel AA Nosotros");
    expect(nowPlaying(store.get())?.source).toBe("youtube");
  });

  it("says why YouTube Music couldn't play it", async () => {
    await connectYouTube();
    engine.failWith = "unplayable";
    const out = await runMusic({ action: "play", query: "un directo" });
    expect(out).toEqual({ ok: false, text: "YouTube Music can't play that song here." });
  });

  it("plays on YouTube Music with nothing set up, since it needs no account", async () => {
    const out = await runMusic({ action: "play", query: "Anuel AA Nosotros" });
    expect(out).toEqual({ ok: true, text: 'Playing "Nosotros" by Anuel AA on YouTube Music.' });
  });

  it("falls back to the music folder when no service is connected", async () => {
    store.patch({ youtubeConnected: false, folder: "C:/m", tracks: [track("Canción Única", "Ñandú")] });
    const out = await runMusic({ action: "play", query: "cancion nandu" });
    expect(out).toEqual({ ok: true, text: 'Playing "Canción Única" by Ñandú from the music folder.' });
  });

  it("says what to do when there is nowhere to play from", async () => {
    store.patch({ youtubeConnected: false });
    const out = await runMusic({ action: "play", query: "algo" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("Settings > Music");
  });

  it("needs what to search for", async () => {
    expect((await runMusic({ action: "play" })).ok).toBe(false);
  });

  it("sets one volume for its sources, also in the open page", async () => {
    await connectYouTube();
    const out = await runMusic({ action: "set_volume", volume: 35 });
    expect(out.ok).toBe(true);
    expect(store.get().volume).toBe(0.35);
    await vi.waitFor(() => expect(engine.calls).toContain("setVolume:0.35"));
  });

  it("mutes and unmutes", async () => {
    await connectYouTube();
    expect((await runMusic({ action: "mute" })).ok).toBe(true);
    expect(store.get().muted).toBe(true);
    await vi.waitFor(() => expect(engine.calls).toContain("setMuted:true"));
    expect((await runMusic({ action: "status" })).text).toContain("(muted)");
    await runMusic({ action: "unmute" });
    expect(store.get().muted).toBe(false);
    await vi.waitFor(() => expect(engine.calls).toContain("setMuted:false"));
  });

  it("reports what is playing and what is connected", async () => {
    expect((await runMusic({ action: "status" })).text).toContain("YouTube Music connected");
    store.patch({ youtubeConnected: false });
    const out = await runMusic({ action: "status" });
    expect(out.text).toContain("Nothing is playing.");
    expect(out.text).toContain("YouTube Music not connected");
  });

  it("refuses to pause when nothing plays", async () => {
    expect((await runMusic({ action: "pause" })).ok).toBe(false);
  });

  it("matches local songs by all the words, ignoring accents and case", () => {
    const tracks = [track("Otra"), track("Noche en calma", "Sesiones")];
    expect(findLocalTrack(tracks, "CALMA sesiones")).toBe(1);
    expect(findLocalTrack(tracks, "calma otra")).toBe(-1);
    expect(findLocalTrack(tracks, "  ")).toBe(-1);
  });

  it("is offered to CLI agents over MCP", async () => {
    const list = await handleMusicMcp({ id: 1, method: "tools/list" });
    const tools = (list.result as { tools: { name: string }[] }).tools;
    expect(tools.map((t) => t.name)).toEqual(["music"]);
    const call = await handleMusicMcp({ id: 2, method: "tools/call", params: { name: "music", arguments: { action: "status" } } });
    expect((call.result as { isError?: boolean }).isError).toBeUndefined();
    const bad = await handleMusicMcp({ id: 3, method: "tools/call", params: { name: "music", arguments: { action: "dance" } } });
    expect((bad.result as { isError?: boolean }).isError).toBe(true);
  });
});
