import { invoke } from "@/lib/ipc";
import { takeReloadCause, watchReloadKeys } from "@/lib/reloadCause";

/** A frame that kept the interface from answering this long goes to the log. */
const BLOCK_MS = 200;
/** At most one such line this often: the rest are counted into the next one. */
const LOG_EVERY_MS = 10_000;
/** A freeze anyone notices: it gets its own line, with how busy the PC was. */
const SEVERE_MS = 1_000;
/** At most one of those this often, on a PC so busy that every frame is one. */
const SEVERE_EVERY_MS = 5_000;

interface LoafScript {
  invoker?: string;
  invokerType?: string;
  sourceURL?: string;
  sourceFunctionName?: string;
  sourceCharPosition?: number;
  duration: number;
  forcedStyleAndLayoutDuration?: number;
}

/** A `long-animation-frame` entry (Chromium's Long Animation Frames API), as far as it's read. */
export interface LongFrame {
  startTime: number;
  duration: number;
  blockingDuration?: number;
  /** When the frame began to be drawn, or 0 when it wasn't. */
  renderStart?: number;
  scripts?: LoafScript[];
}

/** How busy the PC was (`nyxs_load_now`): in percent, with the processes of Nyxs' own that used
 *  the most CPU. Empty where the system can't tell. */
export interface PcLoad {
  cpu: number | null;
  memory: number | null;
  work: { name: string; count: number; cpu: number; mb?: number }[];
  /** Of that CPU, Nyxs' own share and what it started: the rest is other programs'. */
  own?: number | null;
  /** Memory left, in MB, and how much of what the PC can promise (page file too) is in use. */
  freeMb?: number | null;
  commit?: number | null;
  /** MB a second read back from the disk, mostly for lack of memory. */
  readMbs?: number | null;
}

/** `CPU 97%, memory 61%, reading 45 MB/s from the disk, rustc ×13 71%`. */
export function describeLoad(l: PcLoad | null | undefined): string {
  if (!l) return "";
  return [
    l.cpu == null ? "" : `CPU ${l.cpu}%`,
    l.memory == null ? "" : `memory ${l.memory}%`,
    l.readMbs ? `reading ${l.readMbs} MB/s from the disk` : "",
    ...l.work.map((w) => `${w.name} ×${w.count} ${w.cpu}%`),
  ].filter(Boolean).join(", ");
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The script of a bundle, without the address: `index-abc123.js`. */
export const fileOf = (url: string | undefined) => (url ? url.split(/[?#]/)[0].split("/").pop() || url : "");

/** One line for the log: how long the frame took and what ran in it, longest first. */
export function describeLongFrame(f: LongFrame): string {
  const scripts = [...(f.scripts ?? [])].sort((a, b) => b.duration - a.duration).slice(0, 3);
  const parts = scripts.map((s) => {
    const fn = s.sourceFunctionName ? `${s.sourceFunctionName} ` : "";
    const at = s.sourceURL ? `${fileOf(s.sourceURL)}:${s.sourceCharPosition ?? 0}` : "";
    const layout = s.forcedStyleAndLayoutDuration ? `, ${Math.round(s.forcedStyleAndLayoutDuration)} ms forced layout` : "";
    return `${Math.round(s.duration)} ms in ${s.invoker || s.invokerType || "script"} (${fn}${at}${layout})`.replace(" ()", "");
  });
  const blocking = f.blockingDuration != null ? ` (${Math.round(f.blockingDuration)} ms blocking)` : "";
  // No script to blame: say how long the frame waited to be drawn, when that's what took it.
  const waited = !parts.length && f.renderStart ? f.renderStart - f.startTime : 0;
  const wait = waited >= BLOCK_MS ? `, waited ${Math.round(waited)} ms to be drawn` : "";
  return `[ui-block] ${Math.round(f.duration)} ms frame${blocking} at ${sec(f.startTime)}${wait}${parts.length ? `: ${parts.join("; ")}` : ""}`;
}

/** Long frames to `log`, at most one line every `LOG_EVERY_MS`; the ones in between are counted
 *  into the next line. A severe one doesn't wait for its turn: counted into another's line, its
 *  time and cause were lost. Returns what takes each frame the browser reports. */
export function longFrameLogger(log: (line: string, f: LongFrame) => void, now = () => Date.now()): (f: LongFrame) => void {
  let last = -Infinity;
  let lastSevere = -Infinity;
  let skipped = 0;
  let skippedMax = 0;
  return (f) => {
    if (f.duration < BLOCK_MS) return;
    const t = now();
    const severe = f.duration >= SEVERE_MS && t - lastSevere >= SEVERE_EVERY_MS;
    if (t - last < LOG_EVERY_MS && !severe) {
      skipped++;
      skippedMax = Math.max(skippedMax, f.duration);
      return;
    }
    last = t;
    if (severe) lastSevere = t;
    const more = skipped ? ` (+${skipped} more before it, longest ${Math.round(skippedMax)} ms)` : "";
    skipped = 0;
    skippedMax = 0;
    log(describeLongFrame(f) + more, f);
  };
}

/** A frame that blocked the interface, for Help › Diagnostics. */
export interface UiBlock {
  /** When it started, in ms since the epoch. */
  at: number;
  duration: number;
  blocking?: number;
  /** The script that ran longest in it, as the log names it, or "" when none was named. */
  cause: string;
  /** How busy the PC was, once it's known; only for a freeze of a second or more. */
  load?: PcLoad;
}

/** How many of the latest blocks Diagnostics lists. */
const KEEP_BLOCKS = 5;
const blocks: UiBlock[] = [];
let blockCount = 0;

/** The latest frames that blocked the interface (newest first) and how many there were since
 *  start-up, logged or not. */
export const recentUiBlocks = (): { count: number; latest: UiBlock[] } => ({ count: blockCount, latest: [...blocks].reverse() });

/** What ran longest in a frame, as one short line: `420 ms · click (handleSend index-abc.js:1234)`. */
export function blockCause(f: LongFrame): string {
  const s = [...(f.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
  if (!s) return "";
  const fn = s.sourceFunctionName ? `${s.sourceFunctionName} ` : "";
  const at = s.sourceURL ? `${fileOf(s.sourceURL)}:${s.sourceCharPosition ?? 0}` : "";
  return `${Math.round(s.duration)} ms · ${s.invoker || s.invokerType || "script"} (${fn}${at})`.replace(" ()", "");
}

/** Keeps the frame for Diagnostics when it blocked; `origin` is when the page's clock started. */
export function noteUiBlock(f: LongFrame, origin = performance.timeOrigin): UiBlock | null {
  if (f.duration < BLOCK_MS) return null;
  blockCount++;
  const block: UiBlock = { at: origin + f.startTime, duration: f.duration, blocking: f.blockingDuration, cause: blockCause(f) };
  blocks.push(block);
  if (blocks.length > KEEP_BLOCKS) blocks.shift();
  return block;
}

/** A time the app's main thread didn't answer (`stall_watch.rs`). */
interface NativeBlock {
  at: number;
  duration: number;
  command: string | null;
  load: PcLoad;
}

/** Every freeze for Diagnostics, the window's own thread's included: the latest, newest first. */
export async function recentBlocks(): Promise<{ count: number; latest: UiBlock[] }> {
  const ui = recentUiBlocks();
  const [count, native] = await invoke<[number, NativeBlock[]]>("nyxs_native_blocks").catch((): [number, NativeBlock[]] => [0, []]);
  const all = [...ui.latest, ...native.map((b) => ({ at: b.at, duration: b.duration, cause: b.command ?? "", load: b.load }))];
  return { count: ui.count + count, latest: all.sort((a, b) => b.at - a.at).slice(0, KEEP_BLOCKS) };
}

const info = (message: string) => void invoke("nyxs_log_frontend", { level: "info", message }).catch(() => undefined);
const warn = (message: string) => void invoke("nyxs_log_frontend", { level: "warn", message }).catch(() => undefined);

/** Shaders a video scene had the graphics card build, the latest last. */
const shaderBuilds: { at: number; slow: (ms: number) => void }[] = [];
const KEEP_BUILDS = 20;
/** A freeze starts with the first frame after the build began, which may be a little later. */
const BUILD_LEAD_MS = 3_000;

/** A video scene is about to build shaders, or to draw with new ones, at `at` (ms since the epoch).
 *  `slow` is told if the window freezes over it: its page and this one share the GPU process. */
export function noteShaderBuild(at: number, slow: (ms: number) => void): void {
  shaderBuilds.push({ at, slow });
  if (shaderBuilds.length > KEEP_BUILDS) shaderBuilds.shift();
}

/** The shader build a frame waited for, if that's what it did. */
export function shaderBuildBehind(f: LongFrame, now = Date.now(), clock = performance.now()) {
  if ((f.blockingDuration ?? f.duration) >= f.duration / 2) return undefined;
  // From now back, not from `timeOrigin`: the page's clock stops while the PC sleeps.
  const start = now - (clock - f.startTime);
  return shaderBuilds.filter((b) => b.at >= start - BUILD_LEAD_MS && b.at <= start + f.duration).pop();
}

/** `shaders`: the frame waited for a video scene's shaders. `front`: the window was in front. */
type SevereBlock = (f: LongFrame, line: string, load: PcLoad | null, shaders: boolean, front: boolean) => void;
let severeBlock: SevereBlock | null = null;

/** Tells `cb` of each logged freeze of a second or more that the user could see. */
export function onSevereBlock(cb: SevereBlock): void {
  severeBlock = cb;
}

function watchLongFrames(): void {
  if (typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) return;
  const loads = new WeakMap<LongFrame, Promise<PcLoad | null>>();
  const log = longFrameLogger((line, f) => {
    const asked = loads.get(f);
    if (!asked) return warn(line);
    // Read now: by the time the PC's load is back, the window may be in front again.
    const hidden = document.hidden;
    const front = document.hasFocus();
    const seen = hidden ? ", window hidden" : front ? "" : ", window not in front";
    void asked.then((load) => {
      const busy = describeLoad(load);
      const shaders = !!shaderBuildBehind(f);
      const whole = `${line}${shaders ? ", building a video scene's shaders" : ""}${seen}${busy ? ` [${busy}]` : ""}`;
      warn(whole);
      if (!hidden) severeBlock?.(f, whole, load, shaders, front);
    });
  });
  const take = (f: LongFrame) => {
    const block = noteUiBlock(f);
    if (block && f.duration >= SEVERE_MS) {
      const asked = invoke<PcLoad>("nyxs_load_now", { windowMs: Math.round(f.duration) }).catch(() => null);
      loads.set(f, asked);
      void asked.then((load) => {
        if (load) block.load = load;
        // Only now: the player's message may come after the frame it explains.
        shaderBuildBehind(f)?.slow(f.duration);
      });
    }
    log(f);
  };
  try {
    // `buffered`: the frames of the start-up too, before this ran.
    new PerformanceObserver((list) => list.getEntries().forEach((e) => take(e as unknown as LongFrame))).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // An engine without it: nothing to watch.
  }
}

/** The stages of the start-up, in ms since the process started. */
export interface StartupMarks {
  setup: number;
  mount: number;
  sidebar: number;
  ready: number;
}

let startup: StartupMarks | null = null;

/** How long the last start-up took, once it's known (Settings › About). */
export const startupMarks = (): StartupMarks | null => startup;

/** The `[startup]` line: each stage since the process started. */
export function describeStartup(m: StartupMarks): string {
  return `[startup] setup ${Math.round(m.setup)} ms, mounted ${Math.round(m.mount)} ms, sidebar painted ${Math.round(m.sidebar)} ms, ready to type ${Math.round(m.ready)} ms (since the process started)`;
}

/** The `[startup]` line of a reload: each stage since the reload started. */
export function describeReload(m: Omit<StartupMarks, "setup">, cause: string): string {
  return `[startup] reload: mounted ${Math.round(m.mount)} ms, sidebar painted ${Math.round(m.sidebar)} ms, ready to type ${Math.round(m.ready)} ms (since the reload started), cause: ${cause}`;
}

/** Whether this document comes from a reload (Ctrl+R, or a full reload in dev). */
const isReload = () =>
  (performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload";

/** What each stage looks like on screen. The sidebar and the composer belong to the main window
 *  only: another window (the quick prompt) never completes and logs nothing. */
const STAGES: [keyof Omit<StartupMarks, "setup">, () => boolean][] = [
  ["mount", () => (document.getElementById("root")?.childElementCount ?? 0) > 0],
  ["sidebar", () => !!document.querySelector("aside[data-mod-panel]")],
  ["ready", () => {
    const box = document.querySelector<HTMLTextAreaElement>("textarea[data-composer]");
    return !!box && !box.disabled;
  }],
];

/** Notes when each stage first shows (after the frame that paints it), then logs the line. */
function watchStartup(): void {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined") return;
  // Read now: by the time the line is written, a key could have noted the next one.
  const cause = takeReloadCause();
  const seen: Partial<Record<keyof StartupMarks, number>> = {};
  let queued = false;
  const check = () => {
    queued = false;
    for (const [name, shows] of STAGES) {
      if (seen[name] == null && shows()) {
        seen[name] = -1;
        // Painted: the next frame has started, so this one is on screen.
        requestAnimationFrame(() => setTimeout(() => {
          seen[name] = performance.now();
          finish();
        }, 0));
      }
    }
  };
  const observer = new MutationObserver(() => {
    if (!queued) { queued = true; requestAnimationFrame(check); }
  });
  const give = setTimeout(() => observer.disconnect(), 60_000);
  let done = false;
  const finish = () => {
    if (done || STAGES.some(([name]) => (seen[name] ?? -1) < 0)) return;
    done = true;
    observer.disconnect();
    clearTimeout(give);
    // On the process's clock a reload would also count the time the app was open before it,
    // so it's timed from its own start (the page's clock), and it isn't the app's start-up.
    if (isReload()) {
      info(describeReload({ mount: seen.mount!, sidebar: seen.sidebar!, ready: seen.ready! }, cause));
      return;
    }
    void invoke<{ sinceStartMs: number; setupMs: number }>("nyxs_startup_marks")
      .then((r) => {
        // The page's clock starts when its document did: line it up with the process's.
        const offset = r.sinceStartMs - performance.now();
        startup = { setup: r.setupMs, mount: seen.mount! + offset, sidebar: seen.sidebar! + offset, ready: seen.ready! + offset };
        info(describeStartup(startup));
      })
      .catch(() => undefined);
  };
  observer.observe(document.documentElement, { childList: true, subtree: true });
  check();
}

/** The interface's own measures to the log: frames that blocked it and how the start-up went. */
export function installPerfWatch(): void {
  watchLongFrames();
  watchStartup();
  watchReloadKeys();
}
