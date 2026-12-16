import { useEffect, useSyncExternalStore } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { accountKey } from "@/lib/accountScope";
import { desktopOs } from "@/lib/desktopOs";
import { invoke } from "@/lib/ipc";
import { loadReloadState, saveReloadState } from "@/lib/reloadState";
import {
  closeYoutubeHost,
  readYoutube,
  youtubeHostOpen,
  youtubeNext,
  youtubePause,
  youtubePlay,
  youtubePlaySong,
  youtubePrevious,
  youtubeResume,
  youtubeSearch,
  youtubeSetMuted,
  youtubeSetVolume,
  readYoutubeLog,
  lastPageError,
  youtubeEngineLost,
  youtubeRestore,
  YoutubeMusicError,
  type YoutubePlayback,
  type YoutubeResult,
} from "./youtubeMusic";
import type { EngineTrack } from "./youtubeEngine/protocol";

// One player for the whole window, outside React: the music has to keep going while panels open
// and close and chats change. Three sources feed it: songs from a folder, played by an <audio>
// here; YouTube Music, played by Nyxs' own engine in a webview out of sight (youtubeMusic.ts),
// with no account and no ads; and on Windows whatever other apps report to the system, which the
// app reads and controls but doesn't play itself.

export interface MusicTrack {
  path: string;
  title: string;
  artist: string | null;
  album: string | null;
  duration: number;
}

export interface SystemPlayback {
  appId: string;
  /** It plays inside Nyxs: the built-in browser, or the `<audio>` of this very player. */
  inApp: boolean;
  title: string;
  artist: string | null;
  album: string | null;
  playing: boolean;
  position: number;
  duration: number;
  canToggle: boolean;
  canNext: boolean;
  canPrevious: boolean;
}

export interface MusicState {
  folder: string | null;
  tracks: MusicTrack[];
  truncated: boolean;
  scanning: boolean;
  scanFailed: boolean;
  /** The song loaded in the `<audio>`, or -1. */
  index: number;
  localPlaying: boolean;
  localPosition: number;
  localDuration: number;
  playFailed: boolean;
  volume: number;
  muted: boolean;
  systemEnabled: boolean;
  system: SystemPlayback | null;
  /** The user connected YouTube Music in Settings. */
  youtubeConnected: boolean;
  /** Its page, while it is open. */
  youtube: YoutubePlayback | null;
  cover: string | null;
}

/** What the title bar shows, whichever source it comes from. */
export interface NowPlaying {
  source: "local" | "youtube" | "system";
  key: string;
  /** A picture the source already has an address for; the others are read when the song changes. */
  cover: string | null;
  /** Nyxs sets the volume and position of its own sources; Windows doesn't let it do so for another app. */
  adjustable: boolean;
  title: string;
  artist: string | null;
  /** The other app it plays in, when it isn't Nyxs. */
  appId: string | null;
  playing: boolean;
  position: number;
  duration: number;
  canToggle: boolean;
  canNext: boolean;
  canPrevious: boolean;
}

const PREFS_KEY = "nyxs.music";
const SYSTEM_POLL_MS = 1500;
/** The page is read every second while a song sounds and the window shows it (the bar moves with
 *  it); paused or out of sight, a read now and then is enough to catch what changed by itself. */
const YOUTUBE_POLL_MS = 1000;
const YOUTUBE_RESTING_POLL_MS = 10_000;
/** Paused this long, the hidden page (a whole WebView2 renderer) closes. The bar keeps the song,
 *  and play opens the page again with it where it was. */
const YOUTUBE_PARK_AFTER_MS = 10 * 60_000;
/** Between two songs a source reports nothing for a moment: the player keeps showing the last
 *  one that long, so skipping a song doesn't make it vanish and come back. */
const SONG_GAP_MS = 6000;
/** After the user moves the volume, a read of the page may still carry the old one. */
const VOLUME_SETTLE_MS = 1500;
/** Unmuting something left at zero would still be silent. */
const UNMUTE_VOLUME = 0.5;
/** Past this, "previous" goes back to the start of the song instead of the song before. */
const RESTART_AFTER_SECS = 3;
/** What a reload of the app's page must find again: that the hidden page was open (it goes on
 *  playing by itself), and the song of the folder, whose `<audio>` goes away with the page. */
const HOST_RELOAD_KEY = "music.youtube";
const LOCAL_RELOAD_KEY = "music.local";
interface LocalReload { path: string; position: number; playing: boolean }

/** Reads of the hidden page that find no engine before checking whether it lost it. */
const LOST_AFTER_MISSES = 3;

const INITIAL: MusicState = {
  folder: null,
  tracks: [],
  truncated: false,
  scanning: false,
  scanFailed: false,
  index: -1,
  localPlaying: false,
  localPosition: 0,
  localDuration: 0,
  playFailed: false,
  volume: 0.8,
  muted: false,
  systemEnabled: false,
  system: null,
  // On for everyone: it needs no account, and its hidden page only opens at the first search.
  youtubeConnected: true,
  youtube: null,
  cover: null,
};

/** Reading another app's music only happens on Windows, where it reports to the system. */
export function systemMusicSupported(): boolean {
  return desktopOs() === "windows";
}

/** "1:24", or "1:02:05" for something long. */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** The player's own `<audio>` and its YouTube Music page also report to Windows: those are not
 *  another source. */
function otherSource(s: MusicState): SystemPlayback | null {
  const system = s.systemEnabled ? s.system : null;
  if (!system) return null;
  if (!system.inApp) return system;
  return system.title === s.tracks[s.index]?.title || system.title === s.youtube?.title ? null : system;
}

/** The source to show: what is sounding, and if nothing is, what is loaded here. */
export function nowPlaying(s: MusicState): NowPlaying | null {
  const local = s.tracks[s.index];
  // One that couldn't start stays shown, paused: play tries it again, next skips it.
  const youtube = (s.youtube?.loaded || s.youtube?.failed) && s.youtube.title ? s.youtube : null;
  const system = otherSource(s);
  const youtubeFirst = youtube?.playing && !s.localPlaying;
  if (youtube && (youtubeFirst || (!local && !system?.playing))) {
    return {
      source: "youtube",
      key: `youtube:${youtube.title}|${youtube.artist ?? ""}`,
      cover: youtube.cover,
      adjustable: true,
      title: youtube.title ?? "",
      artist: youtube.artist,
      appId: null,
      playing: youtube.playing,
      position: youtube.position,
      duration: youtube.duration,
      canToggle: true,
      canNext: true,
      canPrevious: true,
    };
  }
  if (local && (s.localPlaying || !system?.playing)) {
    return {
      source: "local",
      key: `local:${local.path}`,
      cover: null,
      adjustable: true,
      title: local.title,
      artist: local.artist,
      appId: null,
      playing: s.localPlaying,
      position: s.localPosition,
      duration: s.localDuration || local.duration,
      canToggle: true,
      canNext: s.index < s.tracks.length - 1,
      canPrevious: true,
    };
  }
  if (!system) return null;
  return {
    source: "system",
    key: `system:${system.appId}|${system.title}|${system.artist ?? ""}`,
    cover: null,
    adjustable: false,
    title: system.title,
    artist: system.artist,
    appId: system.inApp ? null : system.appId,
    playing: system.playing,
    position: system.position,
    duration: system.duration,
    canToggle: system.canToggle,
    canNext: system.canNext,
    canPrevious: system.canPrevious,
  };
}

let state: MusicState = INITIAL;
const listeners = new Set<() => void>();
let audio: HTMLAudioElement | null = null;
let prefsLoaded = false;
let hostOpen = false;
let systemSeenAt = 0;
let youtubeSeenAt = 0;
/** Reads in a row that found no engine answering, and a restore on its way. */
let youtubeMisses = 0;
let restoringYoutube = false;
/** Since when the page has been silent, or 0 while it plays. */
let youtubeQuietSince = 0;
/** The song the page held when it closed for being paused a while, to put back when it opens. */
let parkedYoutube: { track: EngineTrack; at: number } | null = null;
let volumeSending = false;
let volumeChangedAt = 0;
let playSeq = 0;
let coverKey: string | null = null;
let coverSeq = 0;
let reloadResumed = false;
/** The source the bar showed last, to log when it changes or goes away. */
let shownSource: NowPlaying["source"] | null = null;

/** The bar changed source, or went away: the log says so, with what the YouTube page reported
 *  then, as "the player closed" is this line. */
function noteShown(source: NowPlaying["source"] | null) {
  if (source === shownSource) return;
  const was = shownSource;
  shownSource = source;
  const y = state.youtube;
  const page = y
    ? `loaded ${y.loaded}, starting ${y.starting}, failed ${y.failed}, playing ${y.playing}, at ${Math.round(y.position)} s, titled ${!!y.title}`
    : "nothing read";
  logMusic(`the bar shows ${source ?? "nothing"} (was ${was ?? "nothing"}); YouTube page open ${hostOpen}: ${page}`, source ? "info" : "warn");
}

function refreshCover() {
  const now = nowPlaying(state);
  noteShown(now?.source ?? null);
  const key = now?.key ?? null;
  if (key === coverKey) return;
  coverKey = key;
  const seq = ++coverSeq;
  patch({ cover: now?.cover ?? null });
  if (!now || now.cover) return;
  // The site names its picture a moment after the song starts: the next read brings it.
  if (now.source === "youtube") return;
  const local = now.source === "local" ? state.tracks[state.index] : null;
  const asked = local ? invoke<string | null>("music_track_cover", { path: local.path }) : invoke<string | null>("music_system_cover");
  void asked.then(
    (cover) => { if (seq === coverSeq) patch({ cover }); },
    () => {},
  );
}

function patch(p: Partial<MusicState>) {
  state = { ...state, ...p };
  for (const l of listeners) l();
  refreshCover();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

function savePrefs() {
  const { folder, volume, muted, systemEnabled, youtubeConnected } = state;
  try {
    localStorage.setItem(accountKey(PREFS_KEY), JSON.stringify({ folder, volume, muted, systemEnabled, youtubeOff: !youtubeConnected }));
  } catch { /* storage full or denied: the choices just last this session */ }
}

function loadPrefs() {
  if (prefsLoaded) return;
  prefsLoaded = true;
  try {
    // `youtubeOff` is only true after "Disconnect". The older `youtubeConnected: false` meant
    // "never connected" too, back when it took an account, so it doesn't turn it off.
    const p = JSON.parse(localStorage.getItem(accountKey(PREFS_KEY)) ?? "null") as { folder?: unknown; volume?: unknown; muted?: unknown; systemEnabled?: unknown; youtubeOff?: unknown } | null;
    if (!p) return;
    patch({
      folder: typeof p.folder === "string" ? p.folder : null,
      volume: typeof p.volume === "number" && p.volume >= 0 && p.volume <= 1 ? p.volume : INITIAL.volume,
      muted: p.muted === true,
      systemEnabled: p.systemEnabled === true && systemMusicSupported(),
      youtubeConnected: p.youtubeOff !== true,
    });
  } catch { /* unreadable: starts with the defaults, and the next change rewrites it */ }
}

/** Windows' media keys and flyout show this song, and the title tells its session from the rest. */
function describeToSystem(track: MusicTrack) {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist ?? "", album: track.album ?? "" });
}

function player(): HTMLAudioElement {
  if (audio) return audio;
  const a = new Audio();
  a.preload = "metadata";
  a.volume = state.volume;
  a.muted = state.muted;
  a.addEventListener("play", () => patch({ localPlaying: true }));
  a.addEventListener("pause", () => patch({ localPlaying: false }));
  a.addEventListener("timeupdate", () => patch({ localPosition: a.currentTime }));
  a.addEventListener("durationchange", () => { if (Number.isFinite(a.duration)) patch({ localDuration: a.duration }); });
  a.addEventListener("error", () => {
    logMusic(`a song of the folder stopped: media error ${a.error?.code ?? "unknown"}`);
    patch({ localPlaying: false, playFailed: true });
  });
  a.addEventListener("ended", () => {
    if (state.index < state.tracks.length - 1) void playTrack(state.index + 1);
    else patch({ localPlaying: false, localPosition: 0 });
  });
  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler?.("previoustrack", () => void previous());
    navigator.mediaSession.setActionHandler?.("nexttrack", () => void next());
  }
  window.addEventListener("pagehide", saveLocalForReload);
  audio = a;
  return a;
}

function saveLocalForReload() {
  const path = state.tracks[state.index]?.path;
  saveReloadState(LOCAL_RELOAD_KEY, path ? ({ path, position: state.localPosition, playing: state.localPlaying } satisfies LocalReload) : null);
}

/** Starts a song of the list, or with `resume` leaves it where it was. Each new one cancels what
 *  an earlier call was still waiting for. */
export async function playTrack(index: number, resume?: { at: number; paused: boolean }): Promise<void> {
  const track = state.tracks[index];
  if (!track) return;
  const seq = ++playSeq;
  patch({ index, localPosition: resume?.at ?? 0, localDuration: track.duration, playFailed: false });
  if (state.youtube?.playing && !resume?.paused) void youtubePause();
  try {
    await invoke("music_allow_track", { path: track.path });
    if (seq !== playSeq) return;
    const a = player();
    a.src = convertFileSrc(track.path);
    if (resume) a.currentTime = resume.at;
    describeToSystem(track);
    if (!resume?.paused) await a.play();
  } catch (e) {
    // Another song or a pause came first: not a failure of this one.
    if (seq !== playSeq || (e as Error).name === "AbortError") return;
    logMusic(`a song of the folder didn't start: ${describeError(e)}`);
    patch({ localPlaying: false, playFailed: true });
  }
}

/** Whether an empty report from a source should be ignored, as the gap between two songs: it
 *  has been silent for less than SONG_GAP_MS since it last named one. */
function inSongGap(lastSeen: number, had: boolean): boolean {
  return had && Date.now() - lastSeen < SONG_GAP_MS;
}

/** Reads the system's state now, for the moment after a command as well as on the timer. */
async function pollSystem() {
  if (!state.systemEnabled || document.visibilityState === "hidden") return;
  const system = await invoke<SystemPlayback | null>("music_system_state").catch(() => null);
  if (!state.systemEnabled) return;
  if (system) systemSeenAt = Date.now();
  else if (inSongGap(systemSeenAt, !!state.system)) return;
  if (JSON.stringify(system) !== JSON.stringify(state.system)) patch({ system });
}

function controlSystem(action: "toggle" | "next" | "previous") {
  void invoke("music_system_control", { action })
    .catch(() => {})
    .then(() => setTimeout(() => void pollSystem(), 300));
}

/** Reads the hidden page. A song the site moved on to by itself shows up here. */
async function pollYoutube() {
  if (!state.youtubeConnected || !hostOpen) return;
  const youtube = await readYoutube();
  if (!state.youtubeConnected) return;
  if (!youtube) {
    if (++youtubeMisses === LOST_AFTER_MISSES) logMusic(`its page didn't answer ${LOST_AFTER_MISSES} reads in a row: ${lastPageError() ?? "no reason given"}`);
    void noticeLostEngine();
    return;
  }
  if (youtubeMisses >= LOST_AFTER_MISSES) logMusic(`its page answers again, after ${youtubeMisses} reads without`, "info");
  youtubeMisses = 0;
  void forwardYoutubeLog();
  if (youtube.playing || youtube.starting) youtubeQuietSince = 0;
  else if (!youtubeQuietSince) youtubeQuietSince = Date.now();
  else if (Date.now() - youtubeQuietSince >= YOUTUBE_PARK_AFTER_MS) return parkYoutube(youtube);
  if ((youtube.loaded || youtube.failed) && youtube.title) youtubeSeenAt = Date.now();
  // Opening the next song can take longer than the gap (a new session after hours of music):
  // the last one stays shown until it sounds.
  else if ((youtube.starting && state.youtube?.title) || inSongGap(youtubeSeenAt, !!state.youtube?.title)) return;
  // An engine put back in the page starts at full volume. Not while the user is moving it:
  // this read may be older than their last change, and "correcting" it makes the sound jump.
  const settled = !volumeSending && Date.now() - volumeChangedAt > VOLUME_SETTLE_MS;
  if (youtube.loaded && settled) {
    if (Math.abs(youtube.volume - state.volume) > 0.015) void pushYoutubeVolume();
    if (youtube.muted !== state.muted) void youtubeSetMuted(state.muted);
  }
  if (JSON.stringify(youtube) !== JSON.stringify(state.youtube)) patch({ youtube });
}

/** Closes the page left paused, keeping its song in the bar; `openHost` puts it back. */
function parkYoutube(youtube: YoutubePlayback) {
  const { id, title } = youtube;
  parkedYoutube = id && title ? { track: { id, title, artist: youtube.artist, cover: youtube.cover, duration: youtube.duration }, at: youtube.position } : null;
  hostOpen = false;
  youtubeQuietSince = 0;
  // A reload would open the page again with nothing in it: it stays closed until play.
  saveReloadState(HOST_RELOAD_KEY, null);
  logMusic(`paused for ${YOUTUBE_PARK_AFTER_MS / 60_000} min: its page closes until play`, "info");
  if (JSON.stringify(youtube) !== JSON.stringify(state.youtube)) patch({ youtube });
  void closeYoutubeHost().catch(() => {});
}

let youtubeTimer: ReturnType<typeof setTimeout> | undefined;
let youtubePolling = false;
let youtubeTimerFast = false;

/** Someone can see the bar move: a song sounds (or opens) and the window isn't hidden. */
function youtubeWatched(): boolean {
  return hostOpen && !document.hidden && !!(state.youtube?.playing || state.youtube?.starting);
}

function scheduleYoutubePoll() {
  clearTimeout(youtubeTimer);
  if (!youtubePolling) return;
  youtubeTimerFast = youtubeWatched();
  youtubeTimer = setTimeout(() => void pollYoutube().finally(scheduleYoutubePoll), youtubeTimerFast ? YOUTUBE_POLL_MS : YOUTUBE_RESTING_POLL_MS);
}

/** A song started or the window came back: the slow read would leave the bar still too long. */
function hurryYoutubePoll() {
  if (youtubePolling && !youtubeTimerFast && youtubeWatched()) scheduleYoutubePoll();
}

/** A line of the player's in Nyxs.log. Never a song's title or id: logs get shared. */
function logMusic(message: string, level: "info" | "warn" = "warn") {
  void invoke("nyxs_log_frontend", { level, message: `[music] ${message}` }).catch(() => {});
}

function describeError(e: unknown): string {
  if (e instanceof YoutubeMusicError) return e.code;
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

/** The engine swallows its errors to keep the music going: what went wrong or was mended goes to
 *  Nyxs.log, so "the music stopped" can be traced on the user's machine. */
async function forwardYoutubeLog() {
  for (const entry of await readYoutubeLog()) logMusic(entry);
}

/** The page stopped answering for the engine while a song was on. If it lost the engine (the page
 *  reloaded), the engine goes back in with that song where it was, playing or paused as it was:
 *  otherwise the bar stays frozen, and the next click finds an empty engine and closes it. */
async function noticeLostEngine() {
  const was = state.youtube;
  if (!was?.id || !was.title || restoringYoutube || youtubeMisses < LOST_AFTER_MISSES) return;
  restoringYoutube = true;
  try {
    if (!(await youtubeEngineLost())) return;
    logMusic(`the page lost the engine: putting the song back at ${Math.round(was.position)} s`);
    youtubeMisses = 0;
    youtubeSeenAt = Date.now();
    const track = { id: was.id, title: was.title, artist: was.artist, cover: was.cover, duration: was.duration };
    await youtubeRestore(track, was.position, !was.playing);
    // The engine put back starts at full volume.
    await youtubeSetMuted(state.muted);
    await pushYoutubeVolume();
  } finally {
    restoringYoutube = false;
  }
}

function afterYoutube(what: string, command: () => Promise<unknown>) {
  logMusic(`${what} asked`, "info");
  void (async () => {
    // Closed after a long pause: it opens again with its song first.
    if (!hostOpen) await openHost();
    await command();
  })()
    .catch(() => {})
    .then(() => setTimeout(() => void pollYoutube().then(hurryYoutubePoll), 300));
}

export function toggle(): void {
  const now = nowPlaying(state);
  if (now?.source === "system") controlSystem("toggle");
  else if (now?.source === "youtube") afterYoutube(now.playing ? "pause" : "resume", now.playing ? youtubePause : youtubeResume);
  else if (now?.source === "local") {
    const a = player();
    if (!a.src) void playTrack(state.index);
    else if (a.paused) void a.play().catch(() => patch({ playFailed: true }));
    else a.pause();
  }
}

export function next(): void {
  const now = nowPlaying(state);
  if (now?.source === "system") controlSystem("next");
  else if (now?.source === "youtube") afterYoutube("next", youtubeNext);
  else if (now?.canNext) void playTrack(state.index + 1);
}

export function previous(): void {
  const now = nowPlaying(state);
  if (now?.source === "system") controlSystem("previous");
  else if (now?.source === "youtube") afterYoutube("previous", youtubePrevious);
  else if (now?.source === "local") {
    if (state.localPosition > RESTART_AFTER_SECS || state.index === 0) player().currentTime = 0;
    else void playTrack(state.index - 1);
  }
}

/** A slider being dragged fires faster than the page answers: one call at a time, always with
 *  the latest value, so an older one can't land last and move the sound back. */
async function pushYoutubeVolume() {
  if (volumeSending) return;
  volumeSending = true;
  try {
    let sent: number;
    do {
      sent = state.volume;
      await youtubeSetVolume(sent);
    } while (sent !== state.volume && hostOpen);
  } finally {
    volumeSending = false;
  }
}

/** One volume for Nyxs' sources, so changing from one to the other doesn't jump. Moving it up
 *  also takes the mute off, as in any player. */
export function setVolume(volume: number): void {
  volumeChangedAt = Date.now();
  if (audio) audio.volume = volume;
  const unmute = state.muted && volume > 0;
  patch(unmute ? { volume, muted: false } : { volume });
  if (unmute) applyMuted();
  if (hostOpen) void pushYoutubeVolume();
  savePrefs();
}

function applyMuted() {
  if (audio) audio.muted = state.muted;
  if (hostOpen) void youtubeSetMuted(state.muted);
}

export function setMuted(muted: boolean): void {
  volumeChangedAt = Date.now();
  patch(!muted && state.volume === 0 ? { muted, volume: UNMUTE_VOLUME } : { muted });
  if (audio) audio.volume = state.volume;
  if (hostOpen && !muted) void pushYoutubeVolume();
  applyMuted();
  savePrefs();
}

export function toggleMuted(): void {
  setMuted(!state.muted);
}

export function setSystemEnabled(on: boolean): void {
  patch(on ? { systemEnabled: true } : { systemEnabled: false, system: null });
  savePrefs();
  if (on) void pollSystem();
}

async function openHost() {
  if (hostOpen) return;
  const started = Date.now();
  try {
    await youtubeHostOpen();
  } catch (e) {
    logMusic(`its page didn't open: ${describeError(e)}`);
    throw e;
  }
  hostOpen = true;
  logMusic(`its page is open (${Date.now() - started} ms)`, "info");
  saveReloadState(HOST_RELOAD_KEY, true);
  const parked = parkedYoutube;
  if (!parked) return;
  // The song it closed with goes back in, paused where it was, at the player's volume.
  parkedYoutube = null;
  youtubeSeenAt = Date.now();
  await youtubeSetMuted(state.muted);
  await pushYoutubeVolume();
  await youtubeRestore(parked.track, parked.at, true);
}

/** After a reload of the app's page (F5, Ctrl+R), takes the music up where it was. The hidden
 *  page never stopped, but the backend closes it unless it is opened again soon. */
async function resumeAfterReload(): Promise<void> {
  if (reloadResumed) return;
  reloadResumed = true;
  loadPrefs();
  const local = loadReloadState<LocalReload>(LOCAL_RELOAD_KEY);
  saveReloadState(LOCAL_RELOAD_KEY, null);
  if (state.youtubeConnected && loadReloadState<boolean>(HOST_RELOAD_KEY)) {
    logMusic("the app's page reloaded with YouTube Music's page open: taking it back", "info");
    await openHost().then(pollYoutube).catch(() => {});
  }
  if (!local) return;
  await ensureLibrary();
  const index = state.tracks.findIndex((t) => t.path === local.path);
  // The user may have chosen another song while the folder was read.
  if (index < 0) logMusic("the app's page reloaded, and the folder's song is no longer in it");
  if (index < 0 || state.index >= 0) return;
  const paused = !local.playing || state.youtube?.playing === true;
  logMusic(`the app's page reloaded: the folder's song goes on at ${Math.round(local.position)} s${paused ? ", paused" : ""}`, "info");
  await playTrack(index, { at: local.position, paused });
}

/** From Settings: from now on YouTube Music is a source. Its hidden page opens now, so the first
 *  search doesn't wait for the engine to load. */
export async function connectYouTube(): Promise<void> {
  patch({ youtubeConnected: true });
  savePrefs();
  await openHost().catch(() => {});
  await pollYoutube();
}

export function disconnectYouTube(): void {
  const wasOpen = hostOpen;
  hostOpen = false;
  parkedYoutube = null;
  if (wasOpen) logMusic("turned off in Settings: its page closes", "info");
  saveReloadState(HOST_RELOAD_KEY, null);
  patch({ youtubeConnected: false, youtube: null });
  savePrefs();
  if (wasOpen) void closeYoutubeHost().catch(() => {});
}

/** The player's volume goes to the engine before a song starts, so it never sounds at another. */
async function beforeYoutubeStarts() {
  playSeq += 1;
  audio?.pause();
  await openHost();
  await youtubeSetMuted(state.muted);
  await pushYoutubeVolume();
}

/** Searches YouTube Music and plays the first song found; rejects with what went wrong. */
export function playOnYouTube(query: string): Promise<YoutubePlayback> {
  return startOnYouTube("a song by search", () => youtubePlay(query));
}

async function startOnYouTube(how: string, start: () => Promise<YoutubePlayback>): Promise<YoutubePlayback> {
  logMusic(`${how} asked`, "info");
  // A new song replaces the one a closed page was keeping.
  parkedYoutube = null;
  try {
    await beforeYoutubeStarts();
    const youtube = await start();
    youtubeSeenAt = Date.now();
    patch({ youtube });
    hurryYoutubePoll();
    logMusic("the song plays", "info");
    return youtube;
  } catch (e) {
    logMusic(`the song didn't start: ${describeError(e)}`);
    throw e;
  }
}

/** Opens the hidden page ahead of a search, so the first one doesn't wait for the engine. */
export function prepareYouTube(): void {
  if (state.youtubeConnected) void openHost().catch(() => {});
}

/** The matches for what the user is typing, leaving the song that is playing alone. */
export async function searchYouTube(query: string): Promise<YoutubeResult[]> {
  await openHost();
  return youtubeSearch(query);
}

/** Plays one of the results of `searchYouTube`. */
export function playYouTubeResult(id: string): Promise<YoutubePlayback> {
  return startOnYouTube("a song from the list", () => youtubePlaySong(id));
}

/** The songs of the folder that fit a search, as indexes in the list: all its words in the title,
 *  artist or album, accents and case aside. */
export function matchLocalTracks(tracks: MusicTrack[], query: string, limit = Infinity): number[] {
  const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  const found: number[] = [];
  if (!words.length) return found;
  for (let i = 0; i < tracks.length && found.length < limit; i++) {
    const t = tracks[i];
    const text = fold(`${t.title} ${t.artist ?? ""} ${t.album ?? ""}`);
    if (words.every((w) => text.includes(w))) found.push(i);
  }
  return found;
}

export function findLocalTrack(tracks: MusicTrack[], query: string): number {
  return matchLocalTracks(tracks, query, 1)[0] ?? -1;
}

/** Stops whatever Nyxs is playing or controlling, for the tool. */
export function pause(): void {
  const now = nowPlaying(state);
  if (now?.playing) toggle();
}

/** Goes on with whatever is paused, for the tool. */
export function resume(): void {
  const now = nowPlaying(state);
  if (now && !now.playing) toggle();
}

export const getMusicState = (): MusicState => state;

/** Waits for the folder of the last session, so the tool can search it right after a start. */
export async function ensureLibrary(): Promise<void> {
  loadPrefs();
  if (state.folder && !state.tracks.length && !state.scanning && !state.scanFailed) await scan(state.folder);
}

async function scan(folder: string) {
  patch({ folder, scanning: true, scanFailed: false });
  try {
    const found = await invoke<{ tracks: MusicTrack[]; truncated: boolean }>("music_scan_folder", { path: folder });
    if (state.folder === folder) patch({ tracks: found.tracks, truncated: found.truncated, scanning: false });
  } catch {
    if (state.folder === folder) patch({ tracks: [], truncated: false, scanning: false, scanFailed: true });
  }
}

/** A new folder replaces the list, so the song from the old one stops. */
export async function chooseFolder(folder: string): Promise<void> {
  playSeq += 1;
  audio?.pause();
  audio?.removeAttribute("src");
  patch({ index: -1, localPlaying: false, localPosition: 0, localDuration: 0, playFailed: false });
  await scan(folder);
  savePrefs();
}

/** The folder of the last session is read again when the panel first needs it. */
export function restoreFolder(): void {
  if (state.folder && !state.tracks.length && !state.scanning && !state.scanFailed) void scan(state.folder);
}

export function useMusic(): MusicState {
  useEffect(loadPrefs, []);
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Follows the sources Nyxs doesn't hear about by itself, while they're on. Mounted once, by the
 *  title bar's player. */
export function useMusicPolling(systemEnabled: boolean, youtubeConnected: boolean): void {
  useEffect(() => void resumeAfterReload(), []);
  useEffect(() => {
    if (!systemEnabled) return;
    void pollSystem();
    const id = setInterval(() => void pollSystem(), SYSTEM_POLL_MS);
    return () => clearInterval(id);
  }, [systemEnabled]);
  useEffect(() => {
    if (!youtubeConnected) return;
    youtubePolling = true;
    scheduleYoutubePoll();
    document.addEventListener("visibilitychange", hurryYoutubePoll);
    return () => {
      youtubePolling = false;
      clearTimeout(youtubeTimer);
      document.removeEventListener("visibilitychange", hurryYoutubePoll);
    };
  }, [youtubeConnected]);
}

/** Test hook: the state, and a clean slate between cases. */
export const __musicForTests = {
  get: () => state,
  patch,
  pollSystem,
  pollYoutube,
  resumeAfterReload,
  reset: () => {
    state = INITIAL;
    audio = null;
    prefsLoaded = false;
    hostOpen = false;
    systemSeenAt = 0;
    youtubeSeenAt = 0;
    youtubeMisses = 0;
    restoringYoutube = false;
    youtubeQuietSince = 0;
    parkedYoutube = null;
    volumeSending = false;
    volumeChangedAt = 0;
    playSeq = 0;
    coverKey = null;
    coverSeq = 0;
    reloadResumed = false;
    shownSource = null;
  },
};
