import { Constants, Innertube, Log, Platform } from "youtubei.js/web";
import { BotGuardClient } from "bgutils-js/botguard";
import { WebPoMinter } from "bgutils-js/webpo";
import type { WebPoSignalOutput } from "bgutils-js/shared-types";
import { SabrStream } from "googlevideo/sabr-stream";
import { buildSabrFormat, EnabledTrackTypes } from "googlevideo/utils";
import type { FormatStream } from "googlevideo/shared-types";
import { largeCover, searchResults, upNextTracks, type FoundSong } from "./parse";
import { ENGINE_GLOBAL, type EngineApi, type EngineErrorCode, type EngineSearch, type EngineState, type EngineTrack } from "./protocol";

// Nyxs' own YouTube Music player. It is bundled on its own (the `?page-script` import in
// youtubeEngine/source.ts) and runs in the hidden webview, on a plain file of music.youtube.com
// (ENGINE_PAGE): a real browser at YouTube Music's own address, so its API, its player script and
// its media servers answer as they do to the site, and BotGuard, YouTube's check that a real
// browser is asking, passes for what it is. The site's app never loads there, so there are no
// ads and no account: songs are found through the API, their audio comes through SABR (the
// protocol YouTube's player streams with) and plays in an <audio> of the page.
//
// What breaks it is YouTube changing its protocol. The three libraries (youtubei.js, bgutils-js,
// googlevideo) follow those changes, so a broken engine is usually mended by updating them.

const ORIGIN = "https://music.youtube.com";
/** The key YouTube's web player asks BotGuard's integrity service with. */
const REQUEST_KEY = "O43z0dpjhgX20SCx4KAo";
const WAA_API_KEY = "AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw";
/** A session is remade after this: its integrity token lasts 12 h, and the player script changes. */
const SESSION_MAX_AGE_MS = 4 * 3600_000;
const MAX_RESULTS = 8;
/** Past this, "previous" goes back to the start of the song instead of the song before. */
const RESTART_AFTER_SECS = 3;
/** Audio downloaded ahead of what the player has taken. A song fits whole; a long mix waits. */
const AHEAD_BYTES = 24 * 1024 * 1024;
/** A download that breaks off (a long pause lets YouTube's stream go stale) picks up where it was
 *  this many times. */
const MAX_RESUMES = 5;
/** Songs fetched ahead for "next", besides the one playing. */
const KEEP_AHEAD = 2;
/** How far back "previous" goes. */
const MAX_HISTORY = 50;
/** Results tried in turn by `playQuery` when one can't be played (a live stream, a blocked video). */
const QUERY_TRIES = 3;
/** Songs of the queue tried in turn by "next" when one can't be played, before it gives up. */
const NEXT_TRIES = 5;
const WEB_REMIX_ID = Number(Constants.CLIENT_NAME_IDS.WEB_REMIX);

Log.setLevel(Log.Level.NONE);
// youtubei.js runs the deciphering functions it cuts out of YouTube's player script. This page has
// no content security policy, so they can run as they are.
Platform.shim.eval = async (data) => new Function(data.output)();

class EngineError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode) {
    super(code);
    this.code = code;
  }
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const once = (target: EventTarget, type: string) => new Promise<void>((r) => target.addEventListener(type, () => r(), { once: true }));
const aborted = () => new DOMException("Aborted", "AbortError");

// --- Session: the API client and the proof-of-origin tokens its media requests need ----------

interface Session {
  yt: Innertube;
  minter: WebPoMinter;
  /** The version YouTube Music's own page reports now; media requests carry it. */
  clientVersion: string;
}

let sessionPromise: Promise<Session> | null = null;
let sessionCreatedAt = 0;

/** youtubei.js calls www.youtube.com, another origin from this page; YouTube Music answers the
 *  same paths. */
const siteFetch: typeof fetch = (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const local = url.replace(/^https:\/\/www\.youtube\.com\//, `${ORIGIN}/`);
  if (typeof input === "string" || input instanceof URL) return fetch(local, init);
  return fetch(new Request(local, input), init);
};

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src.startsWith("//") ? `https:${src}` : src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("BotGuard didn't load"));
    (document.head ?? document.documentElement).appendChild(script);
  });
}

/** Runs BotGuard as YouTube's player does and keeps what mints a token for each song. */
async function createMinter(yt: Innertube): Promise<WebPoMinter> {
  const challenge = (await yt.getAttestationChallenge("ENGAGEMENT_TYPE_UNBOUND")).bg_challenge;
  const interpreter = challenge?.interpreter_url?.private_do_not_access_or_else_trusted_resource_url_wrapped_value;
  if (!challenge || !interpreter) throw new Error("No BotGuard challenge");
  await loadScript(interpreter);
  const botguard = await BotGuardClient.create({ program: challenge.program, globalName: challenge.global_name, globalObject: window });
  const signals: WebPoSignalOutput = [];
  const snapshot = await botguard.snapshot({ webPoSignalOutput: signals });
  const res = await fetch(`${ORIGIN}/api/jnn/v1/GenerateIT`, {
    method: "POST",
    headers: { "content-type": "application/json+protobuf", "x-goog-api-key": WAA_API_KEY, "x-user-agent": "grpc-web-javascript/0.1" },
    body: JSON.stringify([REQUEST_KEY, snapshot]),
  });
  if (!res.ok) throw new Error(`Integrity token: ${res.status}`);
  const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] = (await res.json()) as [string, number, number, string];
  return WebPoMinter.create({ integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken }, signals);
}

async function createSession(): Promise<Session> {
  // The site's home names the player script and the client version it runs today.
  const home = await (await fetch(`${ORIGIN}/`)).text();
  const playerId = /\/s\/player\/([\w-]+)\//.exec(home)?.[1];
  const clientVersion = /"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(home)?.[1] ?? Constants.CLIENTS.YTMUSIC.VERSION;
  const [lang, region] = (navigator.language || "en-US").split("-");
  const yt = await Innertube.create({ fetch: siteFetch, retrieve_player: true, player_id: playerId, lang, location: region });
  const minter = await createMinter(yt);
  return { yt, minter, clientVersion };
}

function session(fresh = false): Promise<Session> {
  if (!fresh && sessionPromise && Date.now() - sessionCreatedAt < SESSION_MAX_AGE_MS) return sessionPromise;
  const made = createSession();
  sessionPromise = made;
  sessionCreatedAt = Date.now();
  // A failed start is tried again on the next call, not kept.
  made.catch(() => { if (sessionPromise === made) sessionPromise = null; });
  return made;
}

// --- Audio: a song's audio stream, through SABR ----------------------------------------------

interface RawPlayer {
  playabilityStatus?: { status?: string };
  streamingData?: { serverAbrStreamingUrl?: string; adaptiveFormats?: FormatStream[] };
  playerConfig?: { mediaCommonConfig?: { mediaUstreamerRequestConfig?: { videoPlaybackUstreamerConfig?: string } } };
  videoDetails?: { title?: string; author?: string; lengthSeconds?: string; isLive?: boolean; thumbnail?: { thumbnails?: { url?: string }[] } };
}

interface OpenedStream {
  stream: SabrStream;
  reader: ReadableStreamDefaultReader<ArrayBufferView>;
  /** As MediaSource takes it: 'audio/webm; codecs="opus"'. */
  mime: string;
  durationSecs: number;
  /** What the player says about the song, for one that came without a search. */
  details: EngineTrack;
}

/** Asks for a song and starts its audio at `startTimeMs`. */
async function openStream(id: string, startTimeMs: number): Promise<OpenedStream> {
  const s = await session();
  const poToken = await s.minter.mintAsWebsafeString(id);
  const res = await s.yt.actions.execute("/player", {
    videoId: id,
    racyCheckOk: true,
    contentCheckOk: true,
    playbackContext: { contentPlaybackContext: { vis: 0, splay: false, lactMilliseconds: "-1", signatureTimestamp: s.yt.session.player?.signature_timestamp } },
    serviceIntegrityDimensions: { poToken },
    client: "YTMUSIC",
  });
  const player = res.data as RawPlayer;
  if (player.playabilityStatus?.status !== "OK" || player.videoDetails?.isLive) throw new EngineError("unplayable");
  const streaming = player.streamingData;
  const ustreamer = player.playerConfig?.mediaCommonConfig?.mediaUstreamerRequestConfig?.videoPlaybackUstreamerConfig;
  if (!streaming?.serverAbrStreamingUrl || !streaming.adaptiveFormats?.length || !ustreamer || !s.yt.session.player) throw new EngineError("unplayable");

  const stream = new SabrStream({
    videoId: id,
    formats: streaming.adaptiveFormats.map(buildSabrFormat),
    serverAbrStreamingUrl: await s.yt.session.player.decipher(streaming.serverAbrStreamingUrl),
    videoPlaybackUstreamerConfig: ustreamer,
    poToken,
    fetchFunction: fetch.bind(window),
    clientInfo: { clientName: WEB_REMIX_ID, clientVersion: s.clientVersion },
    callbacks: { onMintPoToken: () => s.minter.mint(id) },
  });
  const { audioStream, selectedFormats } = stream.start({
    enabledTrackTypes: EnabledTrackTypes.AUDIO_ONLY,
    // Opus, unless this webview's MediaSource can't take it.
    audioPreferences: { preferredAudioCodec: MediaSource.isTypeSupported('audio/webm; codecs="opus"') ? "opus" : "aac" },
    startTimeMs,
    isPostLiveDvr: false,
  });
  const format = selectedFormats.audioFormat;
  const d = player.videoDetails;
  const thumbs = d?.thumbnail?.thumbnails ?? [];
  return {
    stream,
    reader: audioStream.getReader(),
    mime: format.mimeType ?? 'audio/webm; codecs="opus"',
    durationSecs: (format.approxDurationMs || 0) / 1000 || Number(d?.lengthSeconds) || 0,
    details: {
      id,
      title: d?.title ?? "",
      artist: d?.author?.replace(/ - Topic$/, "") || null,
      cover: largeCover(thumbs[thumbs.length - 1]?.url),
      duration: Number(d?.lengthSeconds) || 0,
    },
  };
}

/** In a download, where a new stream starts: the player resets its parser there, as the old
 *  stream may have stopped halfway through a piece. */
const RESTART = "restart";
type Piece = Uint8Array | typeof RESTART;

/** A song's audio on its way, read ahead up to AHEAD_BYTES. When YouTube's stream breaks off it
 *  opens a new one from where the player's audio ends. */
class Download {
  readonly id: string;
  readonly mime: string;
  readonly durationSecs: number;
  readonly details: EngineTrack;
  /** Where to pick up after a break, in ms; the player sets it once it plays this. Not the
   *  stream's own end: SABR fetches well past what has been read. */
  resumeAt: (() => number) | null = null;
  private opened: OpenedStream;
  private queue: Piece[] = [];
  private queued = 0;
  private finished = false;
  private failure: unknown = null;
  private cancelled = false;
  private wakeTaker: (() => void) | null = null;
  private wakeReader: (() => void) | null = null;

  constructor(id: string, opened: OpenedStream) {
    this.id = id;
    this.opened = opened;
    this.mime = opened.mime;
    this.durationSecs = opened.durationSecs;
    this.details = opened.details;
    void this.read();
  }

  private wake() {
    this.wakeTaker?.();
    this.wakeTaker = null;
  }

  private async read() {
    let resumes = 0;
    for (;;) {
      try {
        while (!this.cancelled) {
          while (this.queued >= AHEAD_BYTES && !this.cancelled) await new Promise<void>((r) => { this.wakeReader = r; });
          if (this.cancelled) break;
          const { done, value } = await this.opened.reader.read();
          if (done) {
            this.finished = true;
            break;
          }
          const chunk = new Uint8Array(value.buffer as ArrayBuffer, value.byteOffset, value.byteLength);
          this.queue.push(chunk);
          this.queued += chunk.byteLength;
          this.wake();
        }
        break;
      } catch (e) {
        if (this.cancelled) break;
        if (++resumes > MAX_RESUMES) {
          this.failure = e;
          break;
        }
        try {
          this.opened = await openStream(this.id, Math.max(0, Math.floor(this.resumeAt?.() ?? 0)));
        } catch (again) {
          this.failure = again;
          break;
        }
        // What was read past the player's end comes again in the new stream.
        this.queue = [RESTART];
        this.queued = 0;
        this.wake();
      }
    }
    this.wake();
  }

  /** The next piece of audio, null at the end. */
  async take(): Promise<Piece | null> {
    for (;;) {
      if (this.cancelled) throw aborted();
      const chunk = this.queue.shift();
      if (chunk) {
        if (chunk !== RESTART) this.queued -= chunk.byteLength;
        this.wakeReader?.();
        this.wakeReader = null;
        return chunk;
      }
      if (this.failure) throw this.failure;
      if (this.finished) return null;
      await new Promise<void>((r) => { this.wakeTaker = r; });
    }
  }

  cancel() {
    if (this.cancelled) return;
    this.cancelled = true;
    void this.opened.stream.abort().catch(() => {});
    this.wakeReader?.();
    this.wake();
  }
}

/** Songs fetched ahead for "next", by id. The player takes one out when it plays it. */
const ahead = new Map<string, Promise<Download>>();

/** Opens a song's audio. A session that fails is remade once and tried again: its tokens may
 *  have gone stale. */
async function openDownload(id: string): Promise<Download> {
  try {
    return new Download(id, await openStream(id, 0));
  } catch (e) {
    if (e instanceof EngineError) throw e;
    await session(true);
    return new Download(id, await openStream(id, 0));
  }
}

function fetchAhead(id: string) {
  if (ahead.has(id) || id === current?.id) return;
  const made = openDownload(id);
  ahead.set(id, made);
  made.catch(() => { if (ahead.get(id) === made) ahead.delete(id); });
  for (const [old, download] of ahead) {
    if (ahead.size <= KEEP_AHEAD) break;
    ahead.delete(old);
    void download.then((d) => d.cancel(), () => {});
  }
}

function takeDownload(id: string): Promise<Download> {
  const ready = ahead.get(id);
  if (!ready) return openDownload(id);
  ahead.delete(id);
  return ready;
}

// --- The player: the song, what came before and what comes after ---------------------------

const audio = new Audio();
let current: EngineTrack | null = null;
let history: EngineTrack[] = [];
let upcoming: EngineTrack[] = [];
/** The song `upcoming` was fetched for; it is fetched again for a song chosen by hand. */
let upcomingFor: string | null = null;
let attached: { download: Download; url: string } | null = null;
let loadedId: string | null = null;
let starting = false;
let startSeq = 0;
let start: EngineState["start"] = { seq: 0, done: true, error: null };
/** Each song put in the player gets a new one; work for an older song stops when it sees it. */
let playToken = 0;
let search: EngineSearch | null = null;
const found = new Map<string, EngineTrack>();

function describeToSystem(track: EngineTrack) {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist ?? "",
    artwork: track.cover ? [{ src: track.cover }] : [],
  });
}

function detach() {
  if (!attached) return;
  attached.download.cancel();
  URL.revokeObjectURL(attached.url);
  attached = null;
  loadedId = null;
}

/** Appends a piece of audio. A full buffer (a long mix) lets go of what has played and waits
 *  for the song to move on. */
async function append(buffer: SourceBuffer, chunk: Uint8Array, token: number) {
  for (;;) {
    if (token !== playToken) throw aborted();
    try {
      buffer.appendBuffer(chunk as Uint8Array<ArrayBuffer>);
      await once(buffer, "updateend");
      return;
    } catch (e) {
      if ((e as DOMException).name !== "QuotaExceededError") throw e;
      const played = audio.currentTime - 10;
      if (buffer.buffered.length && buffer.buffered.start(0) < played) {
        buffer.remove(0, played);
        await once(buffer, "updateend");
      } else {
        await delay(1000);
      }
    }
  }
}

/** Plays a download through MediaSource, so a song sounds as soon as its first piece is in.
 *  Resolves once it does; the rest keeps coming in the background. */
async function attach(download: Download, token: number): Promise<void> {
  detach();
  const media = new MediaSource();
  const url = URL.createObjectURL(media);
  attached = { download, url };
  audio.src = url;
  await once(media, "sourceopen");
  if (token !== playToken) throw aborted();
  const buffer = media.addSourceBuffer(download.mime);
  if (download.durationSecs) media.duration = download.durationSecs;
  // A couple of seconds of overlap: appending audio the buffer already has just replaces it.
  download.resumeAt = () => (buffer.buffered.length ? buffer.buffered.end(buffer.buffered.length - 1) * 1000 - 2000 : 0);
  loadedId = download.id;
  await new Promise<void>((resolve, reject) => {
    let first = true;
    void (async () => {
      try {
        for (;;) {
          const chunk = await download.take();
          if (!chunk) break;
          if (chunk === RESTART) {
            if (!buffer.updating) buffer.abort();
            continue;
          }
          await append(buffer, chunk, token);
          if (first) {
            first = false;
            // Not awaited: playing waits for more audio than this first piece.
            audio.play().then(resolve, reject);
          }
        }
        if (first) throw new EngineError("not_started");
      } catch (e) {
        if (first) reject(e);
      }
      // Whatever came in plays to its end, and "ended" moves on to the next song.
      if (token === playToken && media.readyState === "open" && !buffer.updating) media.endOfStream();
    })();
  });
}

/** The songs YouTube Music would play after this one, as its own player does. */
async function lineUp(id: string): Promise<void> {
  if (upcomingFor === id) return;
  upcomingFor = id;
  try {
    const s = await session();
    const res = await s.yt.actions.execute("/next", { videoId: id, playlistId: `RDAMVM${id}`, isAudioOnly: true, client: "YTMUSIC" });
    if (upcomingFor !== id) return;
    upcoming = notPlayedYet(upNextTracks(res.data, id));
    // The next song is ready by the time this one ends.
    if (upcoming[0]) fetchAhead(upcoming[0].id);
  } catch {
    if (upcomingFor === id) upcomingFor = null;
  }
}

/** A song's radio lists the songs it came from near the top: those already played are left out,
 *  or "next" would go back and forth between two of them. */
function notPlayedYet(tracks: EngineTrack[]): EngineTrack[] {
  const played = new Set(history.map((t) => t.id));
  const fresh = tracks.filter((t) => !played.has(t.id));
  return fresh.length ? fresh : tracks;
}

/** Puts a song in the player and starts it. A newer call wins: an older one still on its way
 *  leaves the player alone. The queue stays as it is: it is lined up only for a song chosen by
 *  hand, so moving through it doesn't replace it with each song's own radio. */
async function startTrack(track: EngineTrack): Promise<void> {
  const token = ++playToken;
  current = track;
  starting = true;
  audio.pause();
  try {
    const download = await takeDownload(track.id);
    if (token !== playToken) {
      download.cancel();
      return;
    }
    const d = download.details;
    current = { ...d, title: track.title || d.title, artist: track.artist ?? d.artist, cover: track.cover ?? d.cover, duration: track.duration || d.duration };
    describeToSystem(current);
    await attach(download, token);
  } finally {
    if (token === playToken) starting = false;
  }
}

/** Runs a `play`-like command and leaves how it ended where `state().start` reads it. */
function tracked(seq: number, work: () => Promise<void>) {
  startSeq = seq;
  start = { seq, done: false, error: null };
  work().then(
    () => { if (startSeq === seq) start = { seq, done: true, error: null }; },
    (e: unknown) => {
      if (startSeq !== seq) return;
      start = { seq, done: true, error: e instanceof EngineError ? e.code : "not_started" };
    },
  );
}

async function findSongs(query: string): Promise<FoundSong[]> {
  try {
    const s = await session();
    const res = await s.yt.actions.execute("/search", { query, client: "YTMUSIC" });
    const songs = searchResults(res.data, MAX_RESULTS);
    // Only the last search's songs can be chosen from its list.
    found.clear();
    for (const song of songs) found.set(song.track.id, song.track);
    return songs;
  } catch {
    throw new EngineError("search_failed");
  }
}

function remember(track: EngineTrack) {
  history.push(track);
  if (history.length > MAX_HISTORY) history = history.slice(-MAX_HISTORY);
}

async function playChosen(track: EngineTrack) {
  if (current && current.id !== track.id) remember(current);
  upcoming = [];
  upcomingFor = null;
  await startTrack(track);
  void lineUp(track.id);
}

async function next(): Promise<void> {
  if (!current) return;
  if (!upcoming.length) {
    upcomingFor = null;
    await lineUp(current.id);
  }
  if (!upcoming.length) return;
  remember(current);
  // A song that can't be played here (blocked, or its stream won't open) is skipped: stopping on
  // it would leave the player silent and, with no song loaded, gone from the title bar.
  for (let tries = 0; tries < NEXT_TRIES; tries++) {
    const following = upcoming.shift();
    if (!following) return;
    const token = playToken + 1;
    try {
      await startTrack(following);
      if (upcoming[0]) fetchAhead(upcoming[0].id);
      return;
    } catch (e) {
      // A newer command took over: it isn't this song's failure.
      if (token !== playToken) throw e;
    }
  }
}

async function previous(): Promise<void> {
  const before = history.at(-1);
  if (audio.currentTime > RESTART_AFTER_SECS || !before) {
    if (!current) return;
    // A long mix lets go of its start as it plays: it is opened again from there.
    if (audio.buffered.length && audio.buffered.start(0) > 1) await startTrack(current);
    else audio.currentTime = 0;
    return;
  }
  history.pop();
  if (current) upcoming.unshift(current);
  await startTrack(before);
}

audio.addEventListener("ended", () => void next().catch(() => {}));
if ("mediaSession" in navigator) {
  navigator.mediaSession.setActionHandler?.("nexttrack", () => void next().catch(() => {}));
  navigator.mediaSession.setActionHandler?.("previoustrack", () => void previous().catch(() => {}));
}

const api: EngineApi = {
  version: "",
  state: () => ({
    track: current,
    loaded: !!current && loadedId === current.id,
    playing: !audio.paused && !audio.ended,
    starting,
    position: audio.currentTime,
    duration: Number.isFinite(audio.duration) ? audio.duration : current?.duration ?? 0,
    volume: audio.volume,
    muted: audio.muted,
    start,
  }),
  search(seq, query) {
    search = { seq, done: false, failed: false, results: [] };
    findSongs(query).then(
      (songs) => { if (search?.seq === seq) search = { seq, done: true, failed: false, results: songs.map((s) => s.result) }; },
      () => { if (search?.seq === seq) search = { seq, done: true, failed: true, results: [] }; },
    );
    return true;
  },
  searchState: () => search,
  play(seq, id, meta) {
    tracked(seq, () => playChosen(meta ?? found.get(id) ?? { id, title: "", artist: null, cover: null, duration: 0 }));
    return true;
  },
  playQuery(seq, query) {
    tracked(seq, async () => {
      const songs = await findSongs(query);
      if (!songs.length) throw new EngineError("no_results");
      for (let i = 0; ; i++) {
        try {
          await playChosen(songs[i].track);
          return;
        } catch (e) {
          if (!(e instanceof EngineError && e.code === "unplayable") || i + 1 >= Math.min(songs.length, QUERY_TRIES) || startSeq !== seq) throw e;
        }
      }
    });
    return true;
  },
  pause() {
    audio.pause();
    return true;
  },
  resume() {
    if (attached) void audio.play().catch(() => {});
    return true;
  },
  next() {
    void next().catch(() => {});
    return true;
  },
  previous() {
    void previous().catch(() => {});
    return true;
  },
  setVolume(volume) {
    audio.volume = Math.min(1, Math.max(0, Number(volume) || 0));
    return true;
  },
  setMuted(muted) {
    audio.muted = !!muted;
    return true;
  },
  dispose() {
    playToken += 1;
    audio.pause();
    detach();
    audio.removeAttribute("src");
    for (const download of ahead.values()) void download.then((d) => d.cancel(), () => {});
    ahead.clear();
    history = [];
    upcoming = [];
    return true;
  },
};

(window as unknown as Record<string, EngineApi>)[ENGINE_GLOBAL] = api;
