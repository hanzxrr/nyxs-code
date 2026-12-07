import { invoke } from "@/lib/ipc";

/** A frame that kept the interface from answering this long goes to the log. */
const BLOCK_MS = 200;
/** At most one such line this often: the rest are counted into the next one. */
const LOG_EVERY_MS = 10_000;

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
  scripts?: LoafScript[];
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The script of a bundle, without the address: `index-abc123.js`. */
const fileOf = (url: string | undefined) => (url ? url.split(/[?#]/)[0].split("/").pop() || url : "");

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
  return `[ui-block] ${Math.round(f.duration)} ms frame${blocking} at ${sec(f.startTime)}${parts.length ? `: ${parts.join("; ")}` : ""}`;
}

/** Long frames to `log`, at most one line every `LOG_EVERY_MS`; the ones in between are counted
 *  into the next line. Returns what takes each frame the browser reports. */
export function longFrameLogger(log: (line: string) => void, now = () => Date.now()): (f: LongFrame) => void {
  let last = -Infinity;
  let skipped = 0;
  let skippedMax = 0;
  return (f) => {
    if (f.duration < BLOCK_MS) return;
    const t = now();
    if (t - last < LOG_EVERY_MS) {
      skipped++;
      skippedMax = Math.max(skippedMax, f.duration);
      return;
    }
    last = t;
    const more = skipped ? ` (+${skipped} more before it, longest ${Math.round(skippedMax)} ms)` : "";
    skipped = 0;
    skippedMax = 0;
    log(describeLongFrame(f) + more);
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
export function noteUiBlock(f: LongFrame, origin = performance.timeOrigin): void {
  if (f.duration < BLOCK_MS) return;
  blockCount++;
  blocks.push({ at: origin + f.startTime, duration: f.duration, blocking: f.blockingDuration, cause: blockCause(f) });
  if (blocks.length > KEEP_BLOCKS) blocks.shift();
}

const info = (message: string) => void invoke("nyxs_log_frontend", { level: "info", message }).catch(() => undefined);
const warn = (message: string) => void invoke("nyxs_log_frontend", { level: "warn", message }).catch(() => undefined);

function watchLongFrames(): void {
  if (typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) return;
  const log = longFrameLogger(warn);
  const take = (f: LongFrame) => {
    noteUiBlock(f);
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
export function describeReload(m: Omit<StartupMarks, "setup">): string {
  return `[startup] reload: mounted ${Math.round(m.mount)} ms, sidebar painted ${Math.round(m.sidebar)} ms, ready to type ${Math.round(m.ready)} ms (since the reload started)`;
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
      info(describeReload({ mount: seen.mount!, sidebar: seen.sidebar!, ready: seen.ready! }));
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
}
