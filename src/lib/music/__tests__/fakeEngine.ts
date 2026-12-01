import type { EngineApi, EngineErrorCode, EngineSearch, EngineState, EngineTrack, YoutubeResult } from "../youtubeEngine/protocol";

/** What the mocked `loadEngineSource` returns: "loading" it puts the fake engine in the page. */
export const FAKE_ENGINE_SOURCE = "window.__nyxsYt = window.__fakeYt;";

/** The YouTube Music engine as the app sees it from outside: every call answers at once, and
 *  what it was asked is in `calls`. */
export class FakeEngine implements EngineApi {
  version = "";
  track: EngineTrack | null = null;
  loaded = false;
  playing = false;
  starting = false;
  failed = false;
  position = 0;
  duration = 0;
  volume = 1;
  muted = false;
  start: EngineState["start"] = { seq: 0, done: true, error: null };
  /** What searches find, and the song a play starts (the first result when null). */
  results: YoutubeResult[] = [];
  song: EngineTrack | null = null;
  /** The next search or play fails with this. */
  failWith: EngineErrorCode | null = null;
  calls: string[] = [];
  private found: EngineSearch | null = null;

  state(): EngineState {
    const { track, loaded, playing, starting, failed, position, duration, volume, muted, start } = this;
    return { track, loaded, playing, starting, failed, position, duration, volume, muted, start };
  }

  search(seq: number, query: string): true {
    this.calls.push(`search:${query}`);
    const failed = this.failWith === "search_failed";
    this.found = { seq, done: true, failed, results: failed ? [] : this.results };
    return true;
  }

  searchState() {
    return this.found;
  }

  /** Events `log()` hands over once, as the engine does. */
  events: string[] = [];

  log(): string[] {
    return this.events.splice(0);
  }

  private begin(seq: number, id: string | null) {
    const error = this.failWith;
    this.start = { seq, done: true, error };
    if (error) return;
    const first = this.results[0];
    this.track = this.song ?? { id: id ?? first?.id ?? "x", title: first?.title ?? "Canción", artist: null, cover: first?.cover ?? null, duration: 200 };
    this.loaded = true;
    this.playing = true;
  }

  play(seq: number, id: string, _meta: EngineTrack | null = null, at?: number, paused?: boolean): true {
    this.calls.push(at ? `play:${id}@${at}${paused ? ":paused" : ""}` : `play:${id}`);
    this.begin(seq, id);
    if (at) this.position = at;
    if (paused) this.playing = false;
    return true;
  }

  playQuery(seq: number, query: string): true {
    this.calls.push(`playQuery:${query}`);
    this.begin(seq, null);
    return true;
  }

  pause(): true {
    this.calls.push("pause");
    this.playing = false;
    return true;
  }

  resume(): true {
    this.calls.push("resume");
    this.playing = true;
    return true;
  }

  next(): true {
    this.calls.push("next");
    return true;
  }

  previous(): true {
    this.calls.push("previous");
    return true;
  }

  setVolume(volume: number): true {
    this.calls.push(`setVolume:${volume}`);
    this.volume = volume;
    return true;
  }

  setMuted(muted: boolean): true {
    this.calls.push(`setMuted:${muted}`);
    this.muted = muted;
    return true;
  }

  dispose(): true {
    this.calls.push("dispose");
    return true;
  }
}

/** Answers `music_page_run` as the hidden page would: the engine is in it only once the app has
 *  put it there. */
export function hiddenPage(engine: FakeEngine): (script: string) => string {
  const w = window as unknown as Record<string, unknown>;
  delete w.__nyxsYt;
  w.__fakeYt = engine;
  return (script) => {
    if (script.includes("document.readyState")) {
      const loaded = w.__nyxsYt as FakeEngine | undefined;
      return JSON.stringify({ version: loaded ? loaded.version : "" });
    }
    return JSON.stringify((0, eval)(script) ?? null);
  };
}
