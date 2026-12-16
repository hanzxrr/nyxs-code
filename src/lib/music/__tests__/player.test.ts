// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  invoke: vi.fn(async (_cmd: string, _args?: unknown): Promise<unknown> => null),
}));
vi.mock("@/lib/ipc", () => ({ invoke: (cmd: string, args?: unknown) => fake.invoke(cmd, args) }));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (p: string) => `asset://${p}` }));
vi.mock("@/lib/desktopOs", () => ({ desktopOs: () => "windows" }));
vi.mock("@/lib/music/youtubeEngine/source", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/youtubeEngine/source")>()),
  loadEngineSource: async () => "window.__nyxsYt = window.__fakeYt;",
}));

/** An `<audio>` jsdom can't play: it only records what it is told and fires what a browser would. */
class FakeAudio extends EventTarget {
  static last: FakeAudio;
  src = "";
  paused = true;
  currentTime = 0;
  volume = 1;
  preload = "";
  duration = Number.NaN;
  failNext = false;
  constructor() {
    super();
    FakeAudio.last = this;
  }
  async play() {
    if (this.failNext) throw Object.assign(new Error("no"), { name: "NotSupportedError" });
    this.paused = false;
    this.dispatchEvent(new Event("play"));
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }
}
vi.stubGlobal("Audio", FakeAudio);

const { accountKey } = await import("@/lib/accountScope");
const { __musicForTests: store, chooseFolder, connectYouTube, disconnectYouTube, ensureLibrary, formatTime, next, nowPlaying, playTrack, playYouTubeResult, previous, setMuted, setSystemEnabled, setVolume, toggle, toggleMuted, useMusicPolling } = await import("../player");
const { renderHook } = await import("@testing-library/react");
const { closeYoutubeHost } = await import("../youtubeMusic");
const { FakeEngine, hiddenPage } = await import("./fakeEngine");
type System = NonNullable<ReturnType<typeof store.get>["system"]>;

const track = (n: number) => ({ path: `C:/m/${n}.mp3`, title: `Canción ${n}`, artist: "Artista", album: null, duration: 100 });
const TRACKS = [track(1), track(2), track(3)];
const youtube: System = { appId: "msedgewebview2.exe", inApp: true, title: "Tema de YouTube", artist: "Banda", album: null, playing: true, position: 10, duration: 200, canToggle: true, canNext: true, canPrevious: true };
const spotify: System = { ...youtube, appId: "Spotify.exe", inApp: false, title: "Tema de Spotify" };

const commands = () => fake.invoke.mock.calls.map((c) => c[0]);

beforeEach(async () => {
  store.reset();
  localStorage.clear();
  sessionStorage.clear();
  fake.invoke.mockReset().mockResolvedValue(null);
  // The engine is put in a page once per module: each case starts with no page.
  await closeYoutubeHost();
});

describe("what the player shows", () => {
  it("shows nothing with no music, so the title bar stays as it is", () => {
    expect(nowPlaying(store.get())).toBeNull();
  });

  it("prefers what is sounding, then the song loaded here", () => {
    store.patch({ tracks: TRACKS, index: 0, systemEnabled: true, system: spotify });
    expect(nowPlaying(store.get())?.title).toBe("Tema de Spotify");

    store.patch({ localPlaying: true });
    expect(nowPlaying(store.get())?.title).toBe("Canción 1");

    store.patch({ localPlaying: false, system: { ...spotify, playing: false } });
    expect(nowPlaying(store.get())?.title).toBe("Canción 1");
  });

  it("doesn't take the player's own audio for another source", () => {
    store.patch({ tracks: TRACKS, index: 0, systemEnabled: true, system: { ...youtube, title: "Canción 1" } });
    expect(nowPlaying(store.get())?.source).toBe("local");
  });

  it("shows YouTube Music in the built-in browser without naming an app", () => {
    store.patch({ systemEnabled: true, system: youtube });
    expect(nowPlaying(store.get())).toMatchObject({ source: "system", title: "Tema de YouTube", appId: null });
  });

  it("names the other app a song plays in", () => {
    store.patch({ systemEnabled: true, system: spotify });
    expect(nowPlaying(store.get())?.appId).toBe("Spotify.exe");
  });

  it("formats times", () => {
    expect(formatTime(84)).toBe("1:24");
    expect(formatTime(3725)).toBe("1:02:05");
    expect(formatTime(Number.NaN)).toBe("0:00");
  });
});

describe("the songs of a folder", () => {
  it("asks permission for the one song, then plays it", async () => {
    store.patch({ tracks: TRACKS });
    await playTrack(1);
    expect(fake.invoke).toHaveBeenCalledWith("music_allow_track", { path: "C:/m/2.mp3" });
    expect(FakeAudio.last.src).toBe("asset://C:/m/2.mp3");
    expect(store.get()).toMatchObject({ index: 1, localPlaying: true, playFailed: false });
  });

  it("goes on to the next song, and stops after the last", async () => {
    store.patch({ tracks: TRACKS });
    await playTrack(1);
    FakeAudio.last.dispatchEvent(new Event("ended"));
    await vi.waitFor(() => expect(store.get().index).toBe(2));
    await vi.waitFor(() => expect(FakeAudio.last.src).toBe("asset://C:/m/3.mp3"));

    FakeAudio.last.pause();
    FakeAudio.last.dispatchEvent(new Event("ended"));
    expect(store.get()).toMatchObject({ index: 2, localPlaying: false, localPosition: 0 });
  });

  it("restarts the song on previous once it has played a while", async () => {
    store.patch({ tracks: TRACKS });
    await playTrack(1);
    FakeAudio.last.currentTime = 30;
    store.patch({ localPosition: 30 });
    previous();
    expect(FakeAudio.last.currentTime).toBe(0);
    expect(store.get().index).toBe(1);

    store.patch({ localPosition: 1 });
    previous();
    await vi.waitFor(() => expect(store.get().index).toBe(0));
  });

  it("says so when a song can't play", async () => {
    store.patch({ tracks: TRACKS, index: 0 });
    toggle();
    await vi.waitFor(() => expect(FakeAudio.last).toBeTruthy());
    FakeAudio.last.failNext = true;
    await playTrack(2);
    expect(store.get()).toMatchObject({ localPlaying: false, playFailed: true });
  });

  it("stops the old song when a new folder replaces the list", async () => {
    store.patch({ tracks: TRACKS });
    await playTrack(0);
    fake.invoke.mockResolvedValue({ tracks: [track(9)], truncated: false });
    await chooseFolder("C:/otra");
    expect(store.get()).toMatchObject({ folder: "C:/otra", index: -1, localPlaying: false, scanning: false });
    expect(store.get().tracks[0].title).toBe("Canción 9");
    expect(FakeAudio.last.src).toBe("");
  });

  it("reports a folder it can't read", async () => {
    fake.invoke.mockRejectedValue(new Error("no"));
    await chooseFolder("C:/rota");
    expect(store.get()).toMatchObject({ scanning: false, scanFailed: true, tracks: [] });
  });
});

describe("other apps' music", () => {
  it("sends the buttons to the app that is playing", async () => {
    store.patch({ systemEnabled: true, system: spotify });
    toggle();
    next();
    previous();
    const actions = fake.invoke.mock.calls.filter((c) => c[0] === "music_system_control").map((c) => c[1]);
    expect(actions).toEqual([{ action: "toggle" }, { action: "next" }, { action: "previous" }]);
  });

  it("keeps showing the song through the gap before the next, then lets go", async () => {
    let report: System | null = spotify;
    fake.invoke.mockImplementation(async (cmd: string) => (cmd === "music_system_state" ? report : null));
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      setSystemEnabled(true);
      await vi.waitFor(() => expect(store.get().system?.title).toBe("Tema de Spotify"));

      report = null;
      now.mockReturnValue(1_002_000);
      await store.pollSystem();
      expect(nowPlaying(store.get())?.title).toBe("Tema de Spotify");

      report = { ...spotify, title: "La siguiente" };
      await store.pollSystem();
      expect(nowPlaying(store.get())?.title).toBe("La siguiente");

      // The app was closed: nothing comes after the gap.
      report = null;
      now.mockReturnValue(1_010_000);
      await store.pollSystem();
      expect(nowPlaying(store.get())).toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  it("reads nothing from other apps until it's turned on", async () => {
    await store.pollSystem();
    expect(commands()).not.toContain("music_system_state");
  });

  it("forgets what it read when it's turned off", async () => {
    fake.invoke.mockImplementation(async (cmd: string) => (cmd === "music_system_state" ? spotify : null));
    setSystemEnabled(true);
    await vi.waitFor(() => expect(store.get().system?.title).toBe("Tema de Spotify"));
    setSystemEnabled(false);
    expect(store.get().system).toBeNull();
    expect(nowPlaying(store.get())).toBeNull();
  });

});

describe("YouTube Music", () => {
  const song = { id: "n1", title: "Nosotros", artist: "Anuel AA", cover: "https://img/x.jpg", duration: 240 };
  let engine: InstanceType<typeof FakeEngine>;

  /** The hidden page with the engine playing `song` at the player's volume, unless told otherwise. */
  function answerPage(fields: Partial<InstanceType<typeof FakeEngine>> = {}) {
    engine = Object.assign(new FakeEngine(), { track: song, loaded: true, playing: true, position: 92, duration: 240, volume: 0.8 }, fields);
    const run = hiddenPage(engine);
    fake.invoke.mockImplementation(async (cmd: string, args?: unknown) => (cmd === "music_page_run" ? run((args as { script: string }).script) : null));
  }

  it("opens its page out of the window, never in the visible browser", async () => {
    answerPage();
    await connectYouTube();
    const open = fake.invoke.mock.calls.find((c) => c[0] === "preview_open")?.[1] as { x: number; y: number; hidden: boolean };
    expect(open.x).toBeLessThan(0);
    expect(open.y).toBeLessThan(0);
    expect(open.hidden).toBe(false);
  });

  it("shows the song with its picture, and the volume can be changed", async () => {
    answerPage();
    await connectYouTube();
    expect(nowPlaying(store.get())).toMatchObject({ source: "youtube", title: "Nosotros", position: 92, adjustable: true });
    expect(store.get().cover).toBe("https://img/x.jpg");
  });

  it("doesn't count its own session in Windows as another app", async () => {
    answerPage();
    await connectYouTube();
    store.patch({ systemEnabled: true, system: { ...youtube, title: "Nosotros" } });
    expect(nowPlaying(store.get())?.source).toBe("youtube");
  });

  it("corrects an engine whose volume drifted from the player's", async () => {
    answerPage({ volume: 1 });
    await connectYouTube();
    await vi.waitFor(() => expect(engine.calls).toContain("setVolume:0.8"));
  });

  it("sets the volume before a song starts, so it never sounds at another", async () => {
    answerPage({ track: null, loaded: false, playing: false, volume: 1 });
    setVolume(0.4);
    await playYouTubeResult("n1");
    const calls = engine.calls;
    expect(calls.indexOf("setVolume:0.4")).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("setVolume:0.4")).toBeLessThan(calls.indexOf("play:n1"));
    expect(calls.indexOf("setMuted:false")).toBeLessThan(calls.indexOf("play:n1"));
  });

  it("doesn't fight the user while they move the volume", async () => {
    answerPage({ volume: 0.8 });
    await connectYouTube();
    setVolume(0.3);
    await vi.waitFor(() => expect(engine.calls).toContain("setVolume:0.3"));
    // A read that still carries the old volume arrives right after the change.
    engine.volume = 0.8;
    engine.calls = [];
    await store.pollYoutube();
    expect(engine.calls.some((c) => c.startsWith("setVolume"))).toBe(false);
    expect(store.get().volume).toBe(0.3);
  });

  it("sends only the latest volume while one is on its way", async () => {
    answerPage();
    await connectYouTube();
    let release = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const sent: string[] = [];
    const run = hiddenPage(engine);
    (window as unknown as Record<string, unknown>).__nyxsYt = engine;
    fake.invoke.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd !== "music_page_run") return null;
      const { script } = args as { script: string };
      const level = /setVolume\(([\d.]+)\)/.exec(script)?.[1];
      if (level) {
        sent.push(level);
        await gate;
      }
      return run(script);
    });
    setVolume(0.1);
    setVolume(0.2);
    setVolume(0.3);
    release();
    await vi.waitFor(() => expect(sent.at(-1)).toBe("0.3"));
    expect(sent).not.toContain("0.2");
  });

  it("mutes every source, and moving the volume takes the mute off", async () => {
    answerPage();
    await connectYouTube();
    toggleMuted();
    expect(store.get().muted).toBe(true);
    await vi.waitFor(() => expect(engine.calls).toContain("setMuted:true"));
    setVolume(0.4);
    expect(store.get().muted).toBe(false);
    await vi.waitFor(() => expect(engine.calls).toContain("setMuted:false"));
  });

  it("unmuting something at zero brings some sound back", () => {
    setVolume(0);
    setMuted(true);
    setMuted(false);
    expect(store.get()).toMatchObject({ muted: false, volume: 0.5 });
  });

  it("closes its page and forgets the song when disconnected", async () => {
    answerPage();
    await connectYouTube();
    disconnectYouTube();
    expect(commands()).toContain("preview_close");
    expect(nowPlaying(store.get())).toBeNull();
    expect(store.get().youtubeConnected).toBe(false);
  });

  it("doesn't vanish while the engine moves on to the next song", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(2_000_000);
    try {
      answerPage();
      await connectYouTube();

      Object.assign(engine, { track: null, loaded: false, playing: false });
      now.mockReturnValue(2_002_000);
      await store.pollYoutube();
      expect(nowPlaying(store.get())?.title).toBe("Nosotros");

      Object.assign(engine, { track: { ...song, id: "n2", title: "La siguiente" }, loaded: true, playing: true });
      await store.pollYoutube();
      expect(nowPlaying(store.get())?.title).toBe("La siguiente");
    } finally {
      now.mockRestore();
    }
  });

  it("keeps the last song while the next one takes longer than the gap to open", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(3_000_000);
    try {
      answerPage();
      await connectYouTube();

      Object.assign(engine, { track: { ...song, id: "n2", title: "La siguiente" }, loaded: false, starting: true, playing: false });
      now.mockReturnValue(3_060_000);
      await store.pollYoutube();
      expect(nowPlaying(store.get())?.title).toBe("Nosotros");

      Object.assign(engine, { loaded: true, starting: false, playing: true });
      await store.pollYoutube();
      expect(nowPlaying(store.get())?.title).toBe("La siguiente");
    } finally {
      now.mockRestore();
    }
  });

  it("keeps showing a song that couldn't start, paused, and play tries it again", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(4_000_000);
    try {
      answerPage();
      await connectYouTube();

      Object.assign(engine, { track: { ...song, id: "n2", title: "La siguiente" }, loaded: false, starting: false, failed: true, playing: false });
      now.mockReturnValue(4_060_000);
      await store.pollYoutube();
      expect(nowPlaying(store.get())).toMatchObject({ title: "La siguiente", playing: false });

      toggle();
      await vi.waitFor(() => expect(engine.calls).toContain("resume"));
    } finally {
      now.mockRestore();
    }
  });

  it("reads its page every second only while a song sounds", async () => {
    answerPage({ playing: false });
    await connectYouTube();
    const reads = () => fake.invoke.mock.calls.filter((c) => c[0] === "music_page_run" && String((c[1] as { script: string }).script).includes("state()")).length;
    vi.useFakeTimers();
    const hook = renderHook(() => useMusicPolling(false, true));
    try {
      fake.invoke.mockClear();
      // Paused: one read every ten seconds (and the one a reload takes up), not sixty.
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reads()).toBeLessThan(10);

      toggle();
      await vi.advanceTimersByTimeAsync(1_000);
      fake.invoke.mockClear();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reads()).toBeGreaterThanOrEqual(9);
    } finally {
      hook.unmount();
      vi.useRealTimers();
    }
  });

  it("closes its page after a long pause, and play opens it with the song where it was", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(5_000_000);
    try {
      answerPage({ playing: false, position: 61 });
      await connectYouTube();
      fake.invoke.mockClear();
      await store.pollYoutube();
      expect(commands()).not.toContain("preview_close");

      now.mockReturnValue(5_000_000 + 10 * 60_000);
      await store.pollYoutube();
      expect(commands()).toContain("preview_close");
      // The bar keeps the song, paused.
      expect(nowPlaying(store.get())).toMatchObject({ source: "youtube", title: "Nosotros", playing: false });

      fake.invoke.mockClear();
      engine.calls = [];
      toggle();
      await vi.waitFor(() => expect(engine.calls).toContain("resume"));
      expect(commands()).toContain("preview_open");
      const calls = engine.calls;
      expect(calls.indexOf(`play:${song.id}@61:paused`)).toBeGreaterThanOrEqual(0);
      expect(calls.indexOf(`play:${song.id}@61:paused`)).toBeLessThan(calls.indexOf("resume"));
    } finally {
      now.mockRestore();
    }
  });

  it("puts back the song the page lost, where it was, instead of freezing and then vanishing", async () => {
    answerPage();
    await connectYouTube();
    Object.assign(engine, { position: 91, playing: true, song });
    await store.pollYoutube();

    // The page reloads: the engine and its song are gone.
    delete (window as unknown as Record<string, unknown>).__nyxsYt;
    for (let i = 0; i < 3; i++) await store.pollYoutube();
    await vi.waitFor(() => expect(engine.calls).toContain(`play:${song.id}@91`));
    expect(nowPlaying(store.get())?.title).toBe("Nosotros");
  });

  it("shows the song again after the app's page reloads, without starting it over", async () => {
    answerPage();
    await connectYouTube();
    store.reset();
    engine.calls = [];
    fake.invoke.mockClear();

    await store.resumeAfterReload();
    expect(nowPlaying(store.get())).toMatchObject({ source: "youtube", title: "Nosotros", position: 92, playing: true });
    // Opening it again is what keeps the backend from closing it.
    expect(commands()).toContain("preview_open");
    expect(engine.calls.some((c) => c.startsWith("play"))).toBe(false);
  });

  it("opens no page after a reload when it wasn't in use or was disconnected", async () => {
    answerPage();
    await store.resumeAfterReload();
    expect(commands()).not.toContain("preview_open");

    await connectYouTube();
    disconnectYouTube();
    store.reset();
    fake.invoke.mockClear();
    await store.resumeAfterReload();
    expect(commands()).not.toContain("preview_open");
  });

  it("passes what the engine noted to the app's log, once each", async () => {
    answerPage();
    await connectYouTube();
    engine.events = ["song didn't start: TypeError: Failed to fetch", "session renewed"];
    const logged = () => fake.invoke.mock.calls.filter(([cmd, args]) => cmd === "nyxs_log_frontend" && (args as { level: string }).level === "warn").map(([, args]) => args);

    await store.pollYoutube();
    await vi.waitFor(() => expect(logged()).toHaveLength(2));
    expect(logged()).toEqual([
      { level: "warn", message: "[music] song didn't start: TypeError: Failed to fetch" },
      { level: "warn", message: "[music] session renewed" },
    ]);

    await store.pollYoutube();
    await new Promise((r) => setTimeout(r, 20));
    expect(logged()).toHaveLength(2);
  });

  const warnings = () => fake.invoke.mock.calls
    .filter(([cmd, args]) => cmd === "nyxs_log_frontend" && (args as { level: string }).level === "warn")
    .map(([, args]) => (args as { message: string }).message);

  it("logs once why its page stopped answering, and when it answers again", async () => {
    answerPage();
    await connectYouTube();
    const answering = fake.invoke.getMockImplementation()!;
    fake.invoke.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "music_page_run") throw "The music page isn't open.";
      return answering(cmd, args);
    });
    for (let i = 0; i < 5; i++) await store.pollYoutube();
    expect(warnings().filter((m) => m.includes("didn't answer"))).toEqual(["[music] its page didn't answer 3 reads in a row: The music page isn't open."]);

    fake.invoke.mockImplementation(answering);
    await store.pollYoutube();
    await vi.waitFor(() => expect(fake.invoke.mock.calls.some(([, a]) => (a as { message?: string })?.message?.includes("answers again"))).toBe(true));
  });

  it("logs when the bar loses the song, with what the page said", async () => {
    answerPage();
    await connectYouTube();
    store.patch({ youtube: null });
    expect(warnings()).toContain("[music] the bar shows nothing (was youtube); YouTube page open true: nothing read");
  });

  it("logs a song that didn't start, by its reason, never its title", async () => {
    answerPage({ track: null, loaded: false, playing: false, failWith: "unplayable" });
    await expect(playYouTubeResult("n1")).rejects.toThrow();
    expect(warnings()).toContain("[music] the song didn't start: unplayable");
    expect(warnings().join(" ")).not.toContain("n1");
  });

  it("other apps' volume can't be changed", () => {
    store.patch({ systemEnabled: true, system: spotify });
    expect(nowPlaying(store.get())?.adjustable).toBe(false);
  });
});

describe("a folder's song when the app's page reloads", () => {
  async function reloadWhile(playing: boolean) {
    fake.invoke.mockImplementation(async (cmd: string) => (cmd === "music_scan_folder" ? { tracks: TRACKS, truncated: false } : null));
    await chooseFolder("C:/m");
    await playTrack(1);
    FakeAudio.last.currentTime = 42;
    FakeAudio.last.dispatchEvent(new Event("timeupdate"));
    if (!playing) toggle();
    window.dispatchEvent(new Event("pagehide"));
    store.reset();
    await store.resumeAfterReload();
  }

  it("goes on where it was", async () => {
    await reloadWhile(true);
    expect(nowPlaying(store.get())).toMatchObject({ source: "local", title: "Canción 2", position: 42, playing: true });
    expect(FakeAudio.last.currentTime).toBe(42);
  });

  it("stays paused if it was paused", async () => {
    await reloadWhile(false);
    expect(nowPlaying(store.get())).toMatchObject({ title: "Canción 2", position: 42, playing: false });
    expect(FakeAudio.last.paused).toBe(true);
  });
});

describe("the cover", () => {
  it("is read when the song changes, not on every tick", async () => {
    fake.invoke.mockImplementation(async (cmd: string) => (cmd === "music_track_cover" ? "data:image/png;base64,AA==" : null));
    store.patch({ tracks: TRACKS });
    await playTrack(0);
    await vi.waitFor(() => expect(store.get().cover).toBe("data:image/png;base64,AA=="));
    store.patch({ localPosition: 5 });
    store.patch({ localPosition: 6 });
    expect(commands().filter((c) => c === "music_track_cover")).toHaveLength(1);
  });
});

describe("YouTube Music on by default", () => {
  const saved = (prefs: object) => localStorage.setItem(accountKey("nyxs.music"), JSON.stringify(prefs));

  it("is on for someone who never touched it, without opening its page", async () => {
    await ensureLibrary();
    expect(store.get().youtubeConnected).toBe(true);
    expect(commands()).not.toContain("preview_open");
  });

  it("is on too for someone who never connected it back when it took an account", async () => {
    saved({ volume: 0.5, youtubeConnected: false });
    await ensureLibrary();
    expect(store.get().youtubeConnected).toBe(true);
    expect(store.get().volume).toBe(0.5);
  });

  it("stays off after the user disconnects it", async () => {
    disconnectYouTube();
    store.reset();
    await ensureLibrary();
    expect(store.get().youtubeConnected).toBe(false);
  });
});
