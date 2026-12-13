import { invoke } from "@/lib/ipc";
import { ENGINE_GLOBAL, ENGINE_PAGE, type EngineErrorCode, type EngineSearch, type EngineState, type EngineTrack, type YoutubeResult } from "./youtubeEngine/protocol";
import { fingerprint, loadEngineSource } from "./youtubeEngine/source";

export type { YoutubeResult };

// YouTube Music without its site: Nyxs' own engine (youtubeEngine/page.ts) finds the songs and
// plays their audio, with no account and no ads. It runs in a native webview placed off the
// window (never seen, but visible to the page, which would otherwise hold its audio back as a
// background tab), on a page of YouTube Music's own address. Scripts reach it there and return at
// once, so whatever takes time starts with a number and is polled for.

/** MUSIC_TAB in src-tauri/src/music/mod.rs. */
const TAB = "music-youtube";
/** Cookies of its own, apart from the built-in browser's: nobody signs in there. */
const PROFILE = "youtube-music";
const OFF_WINDOW = { x: -4000, y: -4000, width: 1280, height: 800 };
const POLL_MS = 100;
const PAGE_READY_WAIT_MS = 15_000;
/** The first search also starts the engine's session (a couple of seconds). */
const SEARCH_WAIT_MS = 20_000;
const START_WAIT_MS = 30_000;

export interface YoutubePlayback {
  /** The song's video id, to open it again if the page loses the engine. */
  id: string | null;
  title: string | null;
  artist: string | null;
  cover: string | null;
  /** A song is loaded in the page. */
  loaded: boolean;
  /** The engine is opening a song: it isn't loaded yet, but one is on its way. */
  starting: boolean;
  /** The song couldn't start: shown paused, and play tries it again. */
  failed: boolean;
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
}

export class YoutubeMusicError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode) {
    super(
      code === "no_results"
        ? "YouTube Music found nothing for that search."
        : code === "search_failed"
          ? "Couldn't search YouTube Music."
          : code === "unplayable"
            ? "YouTube Music can't play that song here."
            : "The song didn't start playing in YouTube Music.",
    );
    this.code = code;
  }
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs `script` in the page and gives its value. The page hands it back as JSON text: macOS's
 * WebKit turns a result into JSON itself and fails on a value JSON has no room for (NaN, an
 * undefined entry), which closed the app; JSON.stringify writes those as null on every system.
 */
export function asJsonText(script: string): string {
  return `(() => { try { return JSON.stringify((${script}) ?? null); } catch (e) { return "null"; } })()`;
}

async function run<T>(script: string): Promise<T | null> {
  const raw = await invoke<string>("music_page_run", { script: asJsonText(script) });
  // A page still loading can answer nothing.
  try {
    const outer: unknown = JSON.parse(raw);
    return (typeof outer === "string" ? JSON.parse(outer) : outer) as T;
  } catch {
    return null;
  }
}

/** A call on the engine, or null while it isn't in the page. */
export function engineCall(expression: string): string {
  return `(() => { const e = window.${ENGINE_GLOBAL}; return e ? e.${expression} : null; })()`;
}

/** The page has loaded, and which engine (if any) it holds. */
export const PAGE_READY_SCRIPT = `(() => location.href === ${JSON.stringify(ENGINE_PAGE)} && document.readyState === "complete"
  ? { version: window.${ENGINE_GLOBAL} ? window.${ENGINE_GLOBAL}.version : "" }
  : null)()`;

/** Puts the engine in the page, letting go of an older one first. */
export function injectScript(source: string, version: string): string {
  return `(() => {
  try { window.${ENGINE_GLOBAL} && window.${ENGINE_GLOBAL}.dispose(); } catch {}
  ${source}
  ;window.${ENGINE_GLOBAL}.version = ${JSON.stringify(version)};
  return true;
})()`;
}

async function waitFor<T>(read: () => Promise<T | null>, ms: number): Promise<T | null> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await read().catch(() => null);
    if (value) return value;
    if (Date.now() >= until) return null;
    await delay(POLL_MS);
  }
}

let engineReady: Promise<void> | null = null;

async function loadEngine(): Promise<void> {
  const source = await loadEngineSource();
  const version = fingerprint(source);
  const page = await waitFor(() => run<{ version: string }>(PAGE_READY_SCRIPT), PAGE_READY_WAIT_MS);
  if (!page) throw new YoutubeMusicError("not_started");
  if (page.version === version) return;
  const ok = await run<boolean>(injectScript(source, version));
  if (!ok) throw new YoutubeMusicError("not_started");
}

/** The engine in the page, put there once. A page that lost it (reloaded) gets it again. */
function ensureEngine(): Promise<void> {
  if (!engineReady) {
    const made = loadEngine();
    engineReady = made;
    made.catch(() => { if (engineReady === made) engineReady = null; });
  }
  return engineReady;
}

/** Calls the engine, putting it in the page first when it isn't there. */
async function call<T>(expression: string): Promise<T | null> {
  await ensureEngine();
  const answer = await run<T>(engineCall(expression));
  if (answer !== null) return answer;
  engineReady = null;
  await ensureEngine();
  return run<T>(engineCall(expression));
}

function openAt(url: string): Promise<void> {
  // Without the keyboard: taking it would close the title bar's search while the user types.
  return invoke("preview_open", { tab: TAB, url, ...OFF_WINDOW, profile: PROFILE, hidden: false, nav: 0, focus: false });
}

export async function youtubeHostOpen(): Promise<void> {
  await openAt(ENGINE_PAGE);
  await ensureEngine();
}

export async function closeYoutubeHost(): Promise<void> {
  engineReady = null;
  await invoke("preview_close", { tab: TAB });
}

export function toPlayback(state: EngineState): YoutubePlayback {
  return {
    id: state.track?.id ?? null,
    title: state.track?.title || null,
    artist: state.track?.artist ?? null,
    cover: state.track?.cover ?? null,
    loaded: state.loaded,
    starting: state.starting,
    failed: state.failed === true,
    playing: state.playing,
    position: state.position,
    duration: state.duration,
    volume: state.volume,
    muted: state.muted,
  };
}

let pageError: string | null = null;

/** Why the last read of the page found nothing, for the log. */
export const lastPageError = (): string | null => pageError;

/** What the engine is playing. Only reads: a missing engine is put back by the next command. */
export async function readYoutube(): Promise<YoutubePlayback | null> {
  try {
    const state = await run<EngineState>(engineCall("state()"));
    if (state) return toPlayback(state);
    pageError = "the page answered without the engine";
  } catch (e) {
    pageError = e instanceof Error ? e.message : String(e);
  }
  return null;
}

/** The engine's events since the last read (`log()`), for the app's log. An engine left in the
 *  page by an older build has none. */
export async function readYoutubeLog(): Promise<string[]> {
  const entries = await run<unknown>(engineCall("log?.() ?? []")).catch(() => null);
  return Array.isArray(entries) ? entries.filter((e): e is string => typeof e === "string") : [];
}

/** The page answers but holds no engine: it reloaded (or its process was replaced) and the song
 *  that was on went with it. */
export async function youtubeEngineLost(): Promise<boolean> {
  const page = await run<{ version: string }>(PAGE_READY_SCRIPT).catch(() => null);
  return !!page && !page.version;
}

/** Puts the engine back in the page and opens `track` at `at` seconds, playing or ready paused. */
export async function youtubeRestore(track: EngineTrack, at: number, paused: boolean): Promise<void> {
  engineReady = null;
  const seq = ++playSeq;
  const position = Math.max(0, Number(at) || 0);
  await call(`play(${seq}, ${JSON.stringify(track.id)}, ${JSON.stringify(track)}, ${position}, ${paused === true})`).catch(() => null);
}

const command = (expression: string): Promise<unknown> => call(expression).catch(() => null);

export const youtubeResume = (): Promise<unknown> => command("resume()");
export const youtubePause = (): Promise<unknown> => command("pause()");
export const youtubeNext = (): Promise<unknown> => command("next()");
export const youtubePrevious = (): Promise<unknown> => command("previous()");
export const youtubeSetVolume = (volume: number): Promise<unknown> => command(`setVolume(${Math.min(1, Math.max(0, Number(volume) || 0))})`);
export const youtubeSetMuted = (muted: boolean): Promise<unknown> => command(`setMuted(${muted === true})`);

let searchSeq = 0;
let playSeq = 0;

/** The songs YouTube Music finds, without touching what is playing. A newer search makes this
 *  one resolve empty: its answer no longer matters. */
export async function youtubeSearch(query: string): Promise<YoutubeResult[]> {
  const id = ++searchSeq;
  const started = await call<boolean>(`search(${id}, ${JSON.stringify(query)})`).catch(() => null);
  if (!started) throw new YoutubeMusicError("search_failed");
  const until = Date.now() + SEARCH_WAIT_MS;
  while (Date.now() < until) {
    if (id !== searchSeq) return [];
    const found = await run<EngineSearch>(engineCall("searchState()")).catch(() => null);
    if (found?.seq === id && found.done) {
      if (found.failed) throw new YoutubeMusicError("search_failed");
      return found.results;
    }
    await delay(POLL_MS);
  }
  throw new YoutubeMusicError("search_failed");
}

/** Waits for a `play` or `playQuery` to end: resolves once the song sounds. */
async function started(id: number, expression: string): Promise<YoutubePlayback> {
  const asked = await call<boolean>(expression).catch(() => null);
  if (!asked) throw new YoutubeMusicError("not_started");
  const until = Date.now() + START_WAIT_MS;
  while (Date.now() < until) {
    const state = await run<EngineState>(engineCall("state()")).catch(() => null);
    if (state && state.start.seq !== id) throw new YoutubeMusicError("not_started");
    if (state?.start.done) {
      if (state.start.error) throw new YoutubeMusicError(state.start.error);
      return toPlayback(state);
    }
    await delay(POLL_MS);
  }
  throw new YoutubeMusicError("not_started");
}

/** Plays a song found by `youtubeSearch`. */
export function youtubePlaySong(songId: string): Promise<YoutubePlayback> {
  const id = ++playSeq;
  return started(id, `play(${id}, ${JSON.stringify(songId)}, null)`);
}

/** Searches and plays the first song found that can be played. Resolves once it is sounding. */
export function youtubePlay(query: string): Promise<YoutubePlayback> {
  const id = ++playSeq;
  return started(id, `playQuery(${id}, ${JSON.stringify(query)})`);
}
