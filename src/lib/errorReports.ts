import { listen } from "@tauri-apps/api/event";
import { BackendError, invoke } from "@/lib/ipc";
import { fileOf, onSevereBlock, type LongFrame, type PcLoad } from "@/lib/perfWatch";
import { recentTrail, reportContext, watchUiSteps, type ReportContext, type TrailStep } from "@/lib/reportContext";

/**
 * Freezes, crashes and uncaught errors, sent to the Nyxs service (Settings › Privacy › Error
 * reports) so a problem is known without the user having to tell it. What leaves is technical
 * only: the text goes through `scrub`, which takes out paths, addresses and anything quoted.
 *
 * The same cause is one report with how many times it happened: the first goes out right away and
 * its repeats are joined for `REPEAT_MS`.
 */
export interface ErrorReport {
  kind: "freeze" | "crash" | "error";
  /** What makes two reports the same problem; a code the dashboard puts into words. */
  cause: string;
  message: string;
  /** Where the error was thrown or, in a freeze, where the window's thread was. */
  stack?: string;
  detail?: ReportDetail;
}

/** What tells a problem's cause. The service keeps these fields only (`detailOf` in its
 *  `errorReports.js`), and its privacy policy says which they are: a new one goes in all three. */
export interface ReportDetail extends Partial<ReportContext>, Partial<{ [K in keyof PcLoad]: PcLoad[K] | undefined }> {
  duration?: number;
  os?: string;
  /** What the app was doing besides commands (`open-browser-page`). */
  task?: string;
  /** How much of a freeze the window's thread spent running, 0–100. */
  mainCpu?: number;
  /** In how many of the looks at that thread it was where `stack` says. */
  seen?: [times: number, looks: number];
  /** The last things asked of the app's native side, newest first. */
  trail?: TrailStep[];
  /** Of a frame: how long it waited to be drawn and how long its code ran, in ms. */
  waited?: number;
  blocking?: number;
  /** The components an error went through. */
  component?: string;
}

interface Pending {
  report: ErrorReport;
  count: number;
  /** The version it happened in, which may not be the one that sends it. */
  version?: string;
}

const KEY = "nyxs.errorReports.pending";
/** Long enough for an error that comes with ten others to go in one batch. */
const FIRST_MS = 5_000;
const REPEAT_MS = 10 * 60_000;
/** Different problems kept waiting, and reports sent, per start-up: past that it's one bug
 *  wearing many faces, and it's already known. */
const MAX_PENDING = 20;
const MAX_SENT = 40;

// ---- What may leave

const APP_PAGE = /^(?:tauri:\/\/localhost|https?:\/\/tauri\.localhost|http:\/\/localhost:1420)\//;

/** `text` without what could say something about the user's work: addresses, paths, e-mails,
 *  long keys, and quoted text unless it's a single name (`reading 'id'`). */
export function scrub(text: string): string {
  return text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]+/gi, (url) => (APP_PAGE.test(url) ? fileOf(url) : "<url>"))
    .replace(/"[^"\n]*"?/g, '"…"')
    .replace(/`[^`\n]*`?/g, (q) => (/^`[\w$.]{1,60}`$/.test(q) ? q : "`…`"))
    // An apostrophe inside a word (couldn't) doesn't open a quote.
    .replace(/(?<!\w)'[^'\n]*'?/g, (q) => (/^'[\w$]{1,40}'$/.test(q) ? q : "'…'"))
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
    // With spaces, a path is taken to the end of the line: where it ends can't be told.
    .replace(/(?:\b[a-z]:[\\/]|\\\\|~[\\/]).*/gi, "<path>")
    .replace(/(?<![\w<])\/[\w.-]+\/.*/g, "<path>")
    .replace(/[\w.@-]+(?:[\\/][\w.@-]+)+/g, "<path>")
    .replace(/\b[\w-]{32,}\b/g, "<id>");
}

/** A stack's own frames: each function and where it is in the app's bundle. */
function framesOf(stack: string | undefined): string | undefined {
  const frames = (stack ?? "")
    .split("\n")
    .map((l) => /^\s*at (?:(?:async )?([\w$.<>]+) )?.*?([^\\/()\s]+\.[cm]?[jt]sx?)(?:\?[^:)]*)?:(\d+)(?::(\d+))?\)?$/.exec(l))
    .filter((m) => m !== null)
    .map((m) => `at ${m[1] ? `${m[1]} ` : ""}(${m[2]}:${m[3]}${m[4] ? `:${m[4]}` : ""})`);
  return frames.length ? frames.slice(0, 30).join("\n") : undefined;
}

/** Errors the engine or React writes: their text is about the code. Any other may carry what a
 *  program, a file or a provider said, so only what comes before its first colon is kept. */
const OWN_TEXT = /^(?:TypeError|RangeError|ReferenceError|SyntaxError|EvalError|URIError|DOMException|InvalidStateError|NotFoundError|QuotaExceededError)$/;
/** Not a failure: the browser's notice of a layout done over two frames, and a cancelled call. */
const HARMLESS = /ResizeObserver loop|^AbortError|^Script error\.?$/;

/** The report of something thrown, or null when it isn't worth one. */
export function reportOfError(e: unknown): ErrorReport | null {
  // By its shape: an error from another frame, or a DOMException, may not be this page's `Error`.
  const shaped = e as { name?: unknown; message?: unknown } | null;
  const error = typeof e === "object" && typeof shaped?.name === "string" && typeof shaped.message === "string" ? (e as Error) : null;
  const name = error?.name ?? "";
  const text = (error ? error.message : typeof e === "string" ? e : "").split("\n")[0];
  if (HARMLESS.test(text) || name === "AbortError") return null;
  let message: string;
  if (OWN_TEXT.test(name) || /^Minified React error/.test(text)) message = `${name}: ${scrub(text)}`;
  else if (e instanceof BackendError && e.code !== "other") message = `BackendError: ${e.code}`;
  else message = `${name || "Rejected"}: ${scrub(text.split(":")[0]).slice(0, 120) || typeof e}`;
  message = message.slice(0, 300);
  return { kind: "error", cause: message, message, stack: framesOf(error?.stack) };
}

/** `main-d8gXQUfO.js` is `main` in every version. */
const bundleOf = (url: string | undefined) => fileOf(url).replace(/(?:-[\w-]{8})?\.[cm]?[jt]sx?$/, "");

/** What a frame's freeze is down to: the script that took most of it, or the wait to be drawn. */
export function freezeCause(f: LongFrame): string {
  const top = [...(f.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
  if (top && top.duration >= f.duration / 2) {
    // React's scheduler runs each render from a MessageChannel; the bundle it lands in is named
    // after whatever module the bundler put first (`main`, then `nativeContextMenu`), so the
    // same freeze changed name between versions. What rendered is told by the trail's `ui:` steps.
    if (top.invoker === "MessagePort.onmessage") return "script:React render";
    const fn = top.sourceFunctionName ?? "";
    // One or two letters are a minified name, another one in the next version.
    const name = fn.length > 2 ? fn : scrub((top.invoker || top.invokerType || "script").replace(/\[.*?\]/g, ""));
    const file = bundleOf(top.sourceURL);
    return `script:${name}${file && !name.includes(file) ? ` (${file})` : ""}`;
  }
  return (f.blockingDuration ?? f.duration) < f.duration / 2 ? "render" : "unknown";
}

/** CPU use from which the PC counts as saturated, as `PC_BUSY` in `stall_watch.rs`. */
const PC_BUSY = 90;

/** Other programs had the PC: its CPU saturated, and Nyxs (with what it started) under half of it. */
export function othersSaturated(load: PcLoad | null | undefined): boolean {
  return load?.cpu != null && load.cpu >= PC_BUSY && (load.own ?? 0) < load.cpu / 2;
}

/** Whether a frozen frame is a problem of the app's, worth a report. One where a script of ours
 *  ran always is, whatever the PC was doing. One that only waited to be drawn isn't when the window
 *  was behind others (the system draws those when it can) or other programs had the PC: most of the
 *  open problems were those, and they hid the app's own. */
export function freezeIsOurs(cause: string, load: PcLoad | null | undefined, front: boolean): boolean {
  if (cause !== "render") return true;
  return front && !othersSaturated(load);
}

/** Native faults that aren't the app's: its main thread waited while other programs had the PC. */
const NOT_OURS = new Set(["main-thread:pc-busy"]);

// ---- Waiting to be sent

const pending = new Map<string, Pending>();
let timer: ReturnType<typeof setTimeout> | null = null;
let sentCount = 0;
let version: string | undefined;

const idOf = (r: ErrorReport) => `${r.kind}|${r.cause}`;

function save(): void {
  try {
    if (pending.size) localStorage.setItem(KEY, JSON.stringify([...pending.values()]));
    else localStorage.removeItem(KEY);
  } catch {
    // Full or blocked: they wait in memory only.
  }
}

/** What the last run couldn't send: it ended first, or there was no connection. */
function restore(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Pending[];
    for (const p of saved) if (p?.report?.cause) pending.set(idOf(p.report), p);
  } catch {
    localStorage.removeItem(KEY);
  }
}

function schedule(ms: number): void {
  if (!timer) timer = setTimeout(() => void flush().catch(() => undefined), ms);
}

/** When each problem was last sent: its repeats wait until `REPEAT_MS` later. */
const lastSent = new Map<string, number>();

export function queueReport(report: ErrorReport, happenedIn = version): void {
  const id = idOf(report);
  const old = pending.get(id);
  if (!old && pending.size >= MAX_PENDING) return;
  // Of several freezes the longest is told.
  const longer = old && (old.report.detail?.duration ?? 0) > (report.detail?.duration ?? 0);
  pending.set(id, { report: longer ? old.report : report, count: (old?.count ?? 0) + 1, version: old?.version ?? happenedIn });
  save();
  schedule(FIRST_MS);
}

/** Queues it as it is, in case the page is about to go, and then adds what came before it. */
function queueWithTrail(report: ErrorReport): void {
  queueReport(report);
  void recentTrail().then((trail) => {
    const kept = pending.get(idOf(report));
    if (!trail.length || kept?.report !== report) return;
    kept.report = { ...report, detail: { ...report.detail, trail } };
    save();
  });
}

let sending = false;
async function flush(): Promise<void> {
  timer = null;
  if (sending) return schedule(FIRST_MS);
  sending = true;
  try {
    // Loaded with the first report: most runs never have one.
    const [{ privacySettings }, telemetry] = await Promise.all([import("@/lib/privacySettings"), import("@/lib/telemetry")]);
    if (!(await privacySettings()).errorReports) {
      pending.clear();
      save();
      return;
    }
    const now = Date.now();
    for (const [id, p] of [...pending]) {
      if (now - (lastSent.get(id) ?? -Infinity) < REPEAT_MS) continue;
      if (sentCount >= MAX_SENT) break;
      // Taken out first: one that comes meanwhile is a new one, not lost with this.
      pending.delete(id);
      const answer = await telemetry.sendErrorReport(p.report, p.count, p.version);
      if (answer === "retry") {
        const newer = pending.get(id);
        pending.set(id, newer ? { ...newer, count: newer.count + p.count } : p);
        break;
      }
      sentCount++;
      lastSent.set(id, now);
    }
    save();
  } finally {
    sending = false;
    if (pending.size && sentCount < MAX_SENT) schedule(REPEAT_MS);
  }
}

// ---- Where they come from

/** An error caught by a boundary: the user saw the interface break, but nothing was uncaught.
 *  `view` is the one that failed, when it wasn't the whole app: the same error in two views is two
 *  problems. */
export function reportCaughtError(e: unknown, { view, componentStack }: { view?: string; componentStack?: string | null } = {}): void {
  if (!installed) return;
  const report = reportOfError(e);
  if (!report) return;
  const named = (text: string) => (view ? `[${view}] ${text}`.slice(0, 300) : text);
  const component = framesOf(componentStack ?? undefined);
  queueWithTrail({ ...report, cause: named(report.cause), message: named(report.message), detail: { ...reportContext(), component } });
}

/** A freeze of the main thread, a failed WebView2 process or a panic (`stall_watch.rs`). */
interface NativeFault {
  kind: ErrorReport["kind"];
  cause: string;
  message: string;
  duration: number | null;
  load: PcLoad | null;
  clues: { task: string | null; mainCpu: number | null; stack: string[]; seen: [number, number] | null; trail: TrailStep[] };
  /** The version it happened in: one left by a run that never came back is told by the next. */
  version: string | null;
}

/** Without its nulls: what the system couldn't tell isn't sent. */
const known = <T extends object>(o: T | null | undefined) =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v != null)) as { [K in keyof T]?: NonNullable<T[K]> };

async function takeNative(): Promise<void> {
  const faults = await invoke<NativeFault[]>("nyxs_take_faults").catch(() => []);
  for (const f of faults ?? []) {
    if (NOT_OURS.has(f.cause)) continue;
    const { stack, ...clues } = f.clues;
    // What's on screen now says nothing of a run that ended.
    const now = f.cause.startsWith("never-back:") ? {} : reportContext();
    queueReport(
      {
        kind: f.kind,
        cause: f.cause,
        message: f.kind === "error" ? scrub(f.message) : f.message,
        stack: stack.length ? stack.join("\n") : undefined,
        detail: { duration: f.duration ?? undefined, ...now, ...known(f.load), ...known(clues) },
      },
      f.version ?? undefined,
    );
  }
}

let installed = false;

/** Starts reporting, in the main window only. A development build reports nothing: its errors
 *  are the ones being worked on. */
export function installErrorReports(dev = import.meta.env.DEV): void {
  if (installed || dev || !("__TAURI_INTERNALS__" in window)) return;
  installed = true;
  watchUiSteps();
  restore();
  if (pending.size) schedule(FIRST_MS);
  void import("@/lib/telemetry").then(async (t) => { version = await t.appVersion(); });
  window.addEventListener("error", (e) => reportCaughtError(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => reportCaughtError(e.reason));
  onSevereBlock((f, line, load, shaders, front) => {
    const cause = shaders ? "render:shaders" : freezeCause(f);
    // Still in the log (perfWatch wrote it): only the dashboard doesn't get it.
    if (!freezeIsOurs(cause, load, front)) return;
    queueWithTrail({
      kind: "freeze",
      cause,
      message: scrub(line),
      detail: {
        duration: Math.round(f.duration),
        waited: f.renderStart ? Math.round(f.renderStart - f.startTime) : undefined,
        blocking: f.blockingDuration == null ? undefined : Math.round(f.blockingDuration),
        ...reportContext(),
        window: front ? "front" : "behind",
        ...known(load),
      },
    });
  });
  // The ones from before this page loaded too: the interface's own crash is one of them.
  void listen("nyxs-fault", () => void takeNative()).catch(() => undefined);
  void takeNative();
}
