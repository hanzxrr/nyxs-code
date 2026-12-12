import { listen } from "@tauri-apps/api/event";
import { BackendError, invoke } from "@/lib/ipc";
import { fileOf, onSevereBlock, type LongFrame, type PcLoad } from "@/lib/perfWatch";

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
  stack?: string;
  detail?: { duration?: number; cpu?: number; memory?: number; work?: PcLoad["work"]; os?: string };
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
    const fn = top.sourceFunctionName ?? "";
    // One or two letters are a minified name, another one in the next version.
    const name = fn.length > 2 ? fn : scrub((top.invoker || top.invokerType || "script").replace(/\[.*?\]/g, ""));
    const file = bundleOf(top.sourceURL);
    return `script:${name}${file && !name.includes(file) ? ` (${file})` : ""}`;
  }
  return (f.blockingDuration ?? f.duration) < f.duration / 2 ? "render" : "unknown";
}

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

export function queueReport(report: ErrorReport): void {
  const id = idOf(report);
  const old = pending.get(id);
  if (!old && pending.size >= MAX_PENDING) return;
  // Of several freezes the longest is told.
  const longer = old && (old.report.detail?.duration ?? 0) > (report.detail?.duration ?? 0);
  pending.set(id, { report: longer ? old.report : report, count: (old?.count ?? 0) + 1, version: old?.version ?? version });
  save();
  schedule(FIRST_MS);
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

/** An error caught by a boundary: the user saw the interface break, but nothing was uncaught. */
export function reportCaughtError(e: unknown): void {
  if (!installed) return;
  const report = reportOfError(e);
  if (report) queueReport(report);
}

/** A freeze of the main thread or a failed WebView2 process (`stall_watch.rs`). */
interface NativeFault {
  kind: "freeze" | "crash";
  cause: string;
  message: string;
  duration: number | null;
  load: PcLoad | null;
}

const loadDetail = (load: PcLoad | null | undefined) =>
  load ? { cpu: load.cpu ?? undefined, memory: load.memory ?? undefined, work: load.work } : {};

async function takeNative(): Promise<void> {
  const faults = await invoke<NativeFault[]>("nyxs_take_faults").catch(() => []);
  for (const f of faults ?? []) {
    queueReport({ kind: f.kind, cause: f.cause, message: f.message, detail: { duration: f.duration ?? undefined, ...loadDetail(f.load) } });
  }
}

let installed = false;

/** Starts reporting, in the main window only. A development build reports nothing: its errors
 *  are the ones being worked on. */
export function installErrorReports(dev = import.meta.env.DEV): void {
  if (installed || dev || !("__TAURI_INTERNALS__" in window)) return;
  installed = true;
  restore();
  if (pending.size) schedule(FIRST_MS);
  void import("@/lib/telemetry").then(async (t) => { version = await t.appVersion(); });
  window.addEventListener("error", (e) => reportCaughtError(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => reportCaughtError(e.reason));
  onSevereBlock((f, line, load, shaders) =>
    queueReport({ kind: "freeze", cause: shaders ? "render:shaders" : freezeCause(f), message: scrub(line), detail: { duration: Math.round(f.duration), ...loadDetail(load) } }),
  );
  // The ones from before this page loaded too: the interface's own crash is one of them.
  void listen("nyxs-fault", () => void takeNative()).catch(() => undefined);
  void takeNative();
}
