// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEngine, hiddenPage } from "./fakeEngine";

const fake = vi.hoisted(() => ({
  invoke: vi.fn(async (_cmd: string, _args?: unknown): Promise<unknown> => null),
}));
vi.mock("@/lib/ipc", () => ({ invoke: (cmd: string, args?: unknown) => fake.invoke(cmd, args) }));
vi.mock("@/lib/music/youtubeEngine/source", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/youtubeEngine/source")>()),
  loadEngineSource: async () => "window.__nyxsYt = window.__fakeYt;",
}));

const yt = await import("../youtubeMusic");
const { fingerprint } = await import("../youtubeEngine/source");
const { ENGINE_PAGE } = await import("../youtubeEngine/protocol");

let engine: FakeEngine;
let run: (script: string) => string;
const scripts = () => fake.invoke.mock.calls.filter((c) => c[0] === "music_page_run").map((c) => (c[1] as { script: string }).script);

beforeEach(async () => {
  fake.invoke.mockReset().mockResolvedValue(null);
  await yt.closeYoutubeHost();
  engine = new FakeEngine();
  run = hiddenPage(engine);
  fake.invoke.mockImplementation(async (cmd: string, args?: unknown) => (cmd === "music_page_run" ? run((args as { script: string }).script) : null));
});

describe("the hidden page", () => {
  it("opens YouTube Music's address off the window, with cookies of its own", async () => {
    await yt.youtubeHostOpen();
    const open = fake.invoke.mock.calls.find((c) => c[0] === "preview_open")?.[1] as { url: string; x: number; y: number; hidden: boolean; profile: string; focus: boolean };
    expect(open.url).toBe(ENGINE_PAGE);
    expect(open.x).toBeLessThan(0);
    expect(open.y).toBeLessThan(0);
    // Visible to the page, or it would hold its audio back as a background tab.
    expect(open.hidden).toBe(false);
    expect(open.profile).not.toBe("shared");
    // Taking the keyboard would close the title bar's search while the user types.
    expect(open.focus).toBe(false);
  });

  it("puts the engine in the page once", async () => {
    await yt.youtubeHostOpen();
    await yt.youtubePause();
    await yt.youtubeNext();
    expect(scripts().filter((s) => s.includes("__fakeYt"))).toHaveLength(1);
    expect(engine.version).toBe(fingerprint("window.__nyxsYt = window.__fakeYt;"));
    expect(engine.calls).toEqual(["pause", "next"]);
  });

  it("puts it back in a page that lost it", async () => {
    await yt.youtubeHostOpen();
    delete (window as unknown as Record<string, unknown>).__nyxsYt;
    await yt.youtubeResume();
    expect(scripts().filter((s) => s.includes("__fakeYt"))).toHaveLength(2);
    expect(engine.calls).toEqual(["resume"]);
  });

  it("only reads while the engine is missing", async () => {
    expect(await yt.readYoutube()).toBeNull();
    expect(scripts().some((s) => s.includes("__fakeYt"))).toBe(false);
  });

  it("lets go of an older engine before putting a new one in", () => {
    const script = yt.injectScript("NEW_ENGINE", "v2");
    expect(script.indexOf("dispose()")).toBeLessThan(script.indexOf("NEW_ENGINE"));
    expect(script).toContain('.version = "v2"');
  });

  it("reads what plays", async () => {
    engine.track = { id: "a1", title: "CARITA FELIZ", artist: "Myke Towers", cover: "https://img/a", duration: 194 };
    Object.assign(engine, { loaded: true, playing: true, position: 12, duration: 193.9, volume: 0.5 });
    await yt.youtubeHostOpen();
    expect(await yt.readYoutube()).toEqual({ id: "a1", title: "CARITA FELIZ", artist: "Myke Towers", cover: "https://img/a", loaded: true, starting: false, failed: false, playing: true, position: 12, duration: 193.9, volume: 0.5, muted: false });
  });

  it("tells a page that lost its engine from one still holding it", async () => {
    await yt.youtubeHostOpen();
    expect(await yt.youtubeEngineLost()).toBe(false);
    delete (window as unknown as Record<string, unknown>).__nyxsYt;
    expect(await yt.youtubeEngineLost()).toBe(true);
  });

  it("puts the engine back with the song it lost, where it was", async () => {
    await yt.youtubeHostOpen();
    delete (window as unknown as Record<string, unknown>).__nyxsYt;
    await yt.youtubeRestore({ id: "a1", title: "CARITA FELIZ", artist: null, cover: null, duration: 194 }, 81.5, true);
    expect(engine.calls).toContain("play:a1@81.5:paused");
  });
});

describe("searching and playing", () => {
  const SONGS = [{ id: "a1", title: "CARITA FELIZ", subtitle: "Canción • Myke Towers", cover: null }];

  it("answers with the songs found", async () => {
    engine.results = SONGS;
    expect(await yt.youtubeSearch('carita "feliz"')).toEqual(SONGS);
    expect(engine.calls).toEqual(['search:carita "feliz"']);
  });

  it("reports a search that failed", async () => {
    engine.failWith = "search_failed";
    await expect(yt.youtubeSearch("x")).rejects.toMatchObject({ code: "search_failed" });
  });

  it("resolves once the song sounds, with what really plays", async () => {
    engine.song = { id: "a1", title: "CARITA FELIZ", artist: "Myke Towers", cover: null, duration: 194 };
    const playing = await yt.youtubePlay("carita feliz");
    expect(playing).toMatchObject({ title: "CARITA FELIZ", artist: "Myke Towers", playing: true });
    expect(engine.calls).toEqual(["playQuery:carita feliz"]);
  });

  it("plays a chosen result", async () => {
    await yt.youtubePlaySong("b2");
    expect(engine.calls).toEqual(["play:b2"]);
  });

  it("says why a song didn't start", async () => {
    engine.failWith = "unplayable";
    const failure = yt.youtubePlaySong("live");
    await expect(failure).rejects.toBeInstanceOf(yt.YoutubeMusicError);
    await expect(failure).rejects.toMatchObject({ code: "unplayable" });
    engine.failWith = "no_results";
    await expect(yt.youtubePlay("zzz")).rejects.toMatchObject({ code: "no_results" });
  });

  it("gives up on a song another play took over", async () => {
    await yt.youtubeHostOpen();
    // Another play started in between: its number is the one the engine reports.
    fake.invoke.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd !== "music_page_run") return null;
      const answer = run((args as { script: string }).script);
      engine.start = { seq: 999, done: false, error: null };
      return answer;
    });
    await expect(yt.youtubePlaySong("a1")).rejects.toMatchObject({ code: "not_started" });
  });

  it("passes words to the engine as data, never as code", () => {
    expect(yt.engineCall(`search(1, ${JSON.stringify('"); alert(1); ("')})`)).toContain(String.raw`"\"); alert(1); (\""`);
  });
});

describe("the engine's fingerprint", () => {
  it("changes with the code", () => {
    expect(fingerprint("a")).toBe(fingerprint("a"));
    expect(fingerprint("a")).not.toBe(fingerprint("b"));
  });
});

describe("the page's answers", () => {
  it("come back as JSON text, with what JSON can't hold (NaN, undefined) as null", async () => {
    const { asJsonText } = await import("../youtubeMusic");
    expect((0, eval)(asJsonText("({ position: NaN, duration: 3, cover: undefined })"))).toBe('{"position":null,"duration":3}');
    expect((0, eval)(asJsonText("undefined"))).toBe("null");
    expect((0, eval)(asJsonText("(() => { throw new Error('x') })()"))).toBe("null");
  });
});
