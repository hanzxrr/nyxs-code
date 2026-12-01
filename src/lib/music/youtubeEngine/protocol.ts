// What the app and the YouTube Music engine (page.ts) say to each other. The engine runs in the
// hidden webview and the app reaches it only through scripts that return JSON at once
// (`music_page_run`), so anything that takes time starts with a number and is read back later.

/** The page the engine runs on: a plain file of YouTube Music's own address, so its API, its
 *  player script and its media servers all answer as they do to the site, without the site's app
 *  (or its ads) ever loading. */
export const ENGINE_PAGE = "https://music.youtube.com/robots.txt";

/** The global the engine installs itself on. */
export const ENGINE_GLOBAL = "__nyxsYt";

/** A song or video found in a search. */
export interface YoutubeResult {
  id: string;
  title: string;
  /** As the site words it: "Canción • Myke Towers". */
  subtitle: string;
  cover: string | null;
}

/** A song the engine knows enough about to show before it plays. */
export interface EngineTrack {
  id: string;
  title: string;
  artist: string | null;
  cover: string | null;
  /** Seconds, 0 when unknown. */
  duration: number;
}

export type EngineErrorCode = "no_results" | "not_started" | "search_failed" | "unplayable";

export interface EngineState {
  track: EngineTrack | null;
  /** Its audio is in the player, so it plays the moment it is told to. */
  loaded: boolean;
  playing: boolean;
  /** A song is on its way: found, its audio still downloading. */
  starting: boolean;
  /** The song couldn't start: it stays shown, paused, and `resume` tries it again. */
  failed: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  /** The last `play`/`playQuery` asked for, and how it ended. */
  start: { seq: number; done: boolean; error: EngineErrorCode | null };
}

export interface EngineSearch {
  seq: number;
  done: boolean;
  failed: boolean;
  results: YoutubeResult[];
}

/** What the engine puts on `window.__nyxsYt`. Every call returns at once. */
export interface EngineApi {
  version: string;
  state(): EngineState;
  search(seq: number, query: string): true;
  searchState(): EngineSearch | null;
  /** What went wrong or was mended since the last call, oldest first, for the app's log. No song
   *  titles or ids: event kinds, error names and positions. */
  log(): string[];
  /** Plays a song, from `at` seconds when given; `paused` leaves it ready there, silent. */
  play(seq: number, id: string, meta: EngineTrack | null, at?: number, paused?: boolean): true;
  playQuery(seq: number, query: string): true;
  pause(): true;
  resume(): true;
  next(): true;
  previous(): true;
  setVolume(volume: number): true;
  setMuted(muted: boolean): true;
  /** Stops the audio and lets go of everything, before a newer engine takes the page. */
  dispose(): true;
}
