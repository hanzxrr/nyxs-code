import { COMPACT_WINDOW_FIELD, type CompactWindow } from "./claudeCodeCompactWindow";
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "@/lib/ipc";
import type { ClaudeCodeSandboxMode } from "@/lib/claudeCodeSandbox";
import { noteUltracodeAvailable } from "./ultracode";
import { observeClaudeCodeMessage, runningClaudeCodeTasks, setRunCwd, stopClaudeCodeTasksOfRun } from "./claudeCodeTasks";
import { hostedMcpHandler } from "./browserMcp";
import { deniedByRules, RULED_TOOLS } from "./agentRules";
import { languageOfNote, midTurnLanguageNote } from "./replyLanguage";
import { writtenNoteReview } from "./memory/writtenNotes";
import { sweepAcpRuns } from "./acpProcesses";
import { noteClaudeRateLimit } from "./claudeCodeUsage";
import { loadReloadState, saveReloadState } from "./reloadState";

// The Claude Code processes this page drives: spawning, parking idle ones for the next turn,
// picking them up after a reload, and answering what they send while no turn is shown.

type OutputEvent =
  /** A line of JSON object comes parsed (sink.rs sends it as JSON); any other as its text. */
  | { kind: "stdout"; line: string | Json }
  | { kind: "stderr"; line: string }
  | { kind: "exit"; code: number | null };

/** The backend sends output in batches of ~16 ms (`sink.rs`), and a replay in batches too. */
type ProcessEvent = OutputEvent | { kind: "batch"; events: OutputEvent[] };

export type Json = Record<string, unknown>;

const CONTROL_TIMEOUT_MS = 8000;

export function controlRequest(proc: LiveProcess, request: Json): Promise<Json | null> {
  const id = `nyxs-${Math.random().toString(36).slice(2, 10)}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      proc.pending.delete(id);
      resolve(null);
    }, CONTROL_TIMEOUT_MS);
    proc.pending.set(id, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
    void sendTo(proc, { type: "control_request", request_id: id, request });
  });
}

export interface TurnSink {
  line: (msg: Json) => Promise<void>;
  exit: (code: number | null) => void;
}

export interface LiveProcess {
  runId: string;
  config: string;
  sessionId?: string;
  /** The session it was started to carry on, until it names its own. */
  resumes?: string;
  /** A turn has taken it and is about to run on it: its sink comes once its message goes. */
  taken?: boolean;
  /** It's being ended (`endRun`): nothing it still says counts, nor is answered. */
  closing?: boolean;
  /** Who waits for its turn to end (`whenFree`), and for the process itself to. */
  onFree: Set<() => void>;
  onExit: Set<() => void>;
  /** The folder it was started in, whose rules its tool calls follow. */
  cwd?: string | null;
  exited: boolean;
  /** Its model has answered at least once: only then does Claude Code know the window it will
   *  really compact at (see `windowPending`). */
  requested?: boolean;
  stderrTail: string[];
  queue: Promise<void>;
  sink: TurnSink | null;
  autonomous: { done: Promise<void>; resolve: () => void } | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  lastUsed: number;
  /** Our own control requests (usage, context) waiting for the CLI's answer, by request id. */
  pending: Map<string, (response: Json | null) => void>;
  /** A turn Claude Code started on its own, kept while the app comes to show it. */
  backlog: Json[] | null;
  backlogTimer: ReturnType<typeof setTimeout> | null;
  /** A turn left background work running (a background command, Monitor, a wake-up), so
   *  Claude Code will speak again on its own: keep its process alive much longer. Worked out
   *  again each time the process is parked. */
  expectsWake: boolean;
  /** A Monitor or ScheduleWakeup Claude Code hasn't spoken up from yet: unlike a background
   *  command, no task tracks it. Cleared when Claude Code starts a turn on its own. */
  wakeScheduled?: boolean;
  /** The chat whose turns this process runs, to find it again after the page reloads. */
  chatKey?: string;
  /** Picked up again after a reload in the middle of a turn: that turn is being replayed. */
  resumed: boolean;
  /** Its chat was cleared or deleted while a turn ran: it ends once the turn does, not parked. */
  closeWhenIdle?: boolean;
  /** It runs with the account the CLI was signed in with before a switch: it ends as soon as no
   *  turn and no background work needs it. */
  oldAccount?: boolean;
  /** The language the user's latest message was sent with (its language check), for the
   *  reminders partway through a turn (LANGUAGE_HOOK_ID). */
  replyLanguage?: string;
  /** Tool calls since the language was last put in front of the model. */
  toolsSinceLanguage?: number;
}

/** Every process this page started or picked up, by run id, until it exits or is let go. */
export const procs = new Map<string, LiveProcess>();

interface SavedRun {
  runId: string;
  config: string;
  cwd?: string | null;
  sessionId?: string;
  chatKey?: string;
  expectsWake: boolean;
}

/** Stops one of Claude Code's tasks (a sub-agent or a background command) and leaves the turn
 *  running. False when its process is gone or the CLI refused. */
export async function stopClaudeCodeTask(runId: string, taskId: string): Promise<boolean> {
  const proc = procs.get(runId);
  if (!proc || proc.exited) return false;
  const response = await controlRequest(proc, { subtype: "stop_task", task_id: taskId });
  return response?.subtype === "success";
}

/** Remembers the processes across a reload of the page; they keep running in the native side. */
export function persistRuns(): void {
  const runs: SavedRun[] = [...procs.values()]
    .filter((p) => !p.exited)
    .map((p) => ({ runId: p.runId, config: p.config, cwd: p.cwd, sessionId: p.sessionId, chatKey: p.chatKey, expectsWake: p.expectsWake }));
  saveReloadState("claudeRuns", runs.length ? runs : null);
}

/** Answers whether the app will show a turn that Claude Code started on its own in the
 *  given session; it then calls streamClaudeCode with `attachSession`. `resumed` is a turn
 *  that was already running when the page reloaded: its reply is rebuilt from the start. */
type WakeListener = (sessionId: string, opts: { chatKey?: string; resumed: boolean }) => boolean;
let wakeListener: WakeListener | null = null;

export function onClaudeCodeWake(listener: WakeListener): () => void {
  wakeListener = listener;
  return () => {
    if (wakeListener === listener) wakeListener = null;
  };
}

const WAKE_ATTACH_MS = 5000;
export const INBOX_SETTLE_MS = 20_000;
const RESUME_ATTACH_MS = 60_000;

export interface SpawnOptions {
  config: string;
  cwd: string | undefined;
  model: string;
  resume: string | undefined;
  /** Cuts the resumed session at this message uuid and goes on in a new session. */
  resumeAt?: string;
  /** Goes on from the whole resumed session in a new one: another chat is using it. */
  fork?: boolean;
  permissionMode: string | null;
  effort: string | null;
  noTools: boolean;
  ephemeral: boolean;
  /** MCP servers Nyxs hosts for this chat (see hostedMcpHandler). */
  hostedMcp: string[];
  /** Nyxs' instructions added to Claude Code's own system prompt. */
  appendSystemPrompt: string | null;
  /** The session's saved-environment variables. */
  env?: Record<string, string>;
  /** `--max-turns`: headless `--max-steps`. */
  maxTurns?: number;
  /** The folder's own Claude Code config isn't trusted: the CLI loads only the user's. */
  untrustedProject?: boolean;
  /** Claude Code's own sandbox for its commands (Settings > Claude Code): "on" or "strict". */
  sandbox?: ClaudeCodeSandboxMode;
  /** Claude Code's Ultracode for the session (ultracode.ts). */
  ultracode?: boolean;
  /** The context size the chat compacts at (claudeCodeCompactWindow.ts). */
  compactWindow?: CompactWindow | null;
  /** Claude Code guesses the user's next message after each turn (see onClaudeCodeSuggestion). */
  promptSuggestions?: boolean;
  /** Folders the session was given besides its own (sessionFolders.ts): `--add-dir`. */
  addDirs?: readonly string[];
}

export interface AttemptOutcome {
  output: string;
  resumeMissing: boolean;
}

const LIVE_IDLE_MS = 20 * 60 * 1000;
const WAKE_IDLE_MS = 3 * 60 * 60 * 1000;
const MAX_LIVE_PROCESSES = 4;
export const AUTONOMOUS_WAIT_MS = 120_000;
export const live = new Map<string, LiveProcess>();

export function sendTo(proc: LiveProcess, msg: Json): Promise<unknown> {
  if (msg.type === "user") noteSentLanguage(proc, msg);
  return invoke("claude_code_send", { runId: proc.runId, line: JSON.stringify(msg) }).catch(() => undefined);
}

export function forget(proc: LiveProcess): void {
  if (proc.idleTimer) clearTimeout(proc.idleTimer);
  proc.idleTimer = null;
  for (const [key, value] of live) if (value === proc) live.delete(key);
}

export function retire(proc: LiveProcess): void {
  forget(proc);
  procs.delete(proc.runId);
  persistRuns();
  if (!proc.exited) void invoke("claude_code_close_input", { runId: proc.runId }).catch(() => undefined);
  nowFree(proc);
}

/** The process that has a session, whatever it's doing. There is never a second one: two that
 *  carry on the same session work in the same folder without knowing of each other, and split its
 *  conversation in two. */
export function runOfSession(sessionId: string): LiveProcess | undefined {
  return [...procs.values()].find((p) => !p.exited && !p.closing && (p.sessionId ?? p.resumes) === sessionId);
}

/** Whether a turn has it: one of ours, or one of its own the app is coming to show. */
export const inTurn = (proc: LiveProcess): boolean => !!proc.sink || !!proc.backlog || !!proc.taken;

function nowFree(proc: LiveProcess): void {
  proc.taken = false;
  for (const f of [...proc.onFree]) f();
}

/** Waits for a process's turn to end. False when it didn't in `ms`, or the wait was stopped. */
export function whenFree(proc: LiveProcess, ms: number, signal?: AbortSignal): Promise<boolean> {
  if (!inTurn(proc)) return Promise.resolve(true);
  return waitOn(proc.onFree, ms, signal);
}

function waitOn(waiters: Set<() => void>, ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const settle = (ok: boolean) => {
      clearTimeout(timer);
      waiters.delete(done);
      signal?.removeEventListener("abort", stop);
      resolve(ok);
    };
    const done = () => settle(true);
    const stop = () => settle(false);
    const timer = setTimeout(stop, ms);
    waiters.add(done);
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });
}

const CLOSE_GRACE_MS = 3000;
const KILL_GRACE_MS = 2000;

/** Ends a process, and the background work it still runs, and waits until it's gone: its session is
 *  about to go on in another one. Claude Code tells the resumed session that work was stopped. */
export async function endRun(proc: LiveProcess): Promise<void> {
  proc.closing = true;
  retire(proc);
  if (proc.exited || (await waitOn(proc.onExit, CLOSE_GRACE_MS))) return;
  await invoke("claude_code_kill", { runId: proc.runId }).catch(() => undefined);
  if (!proc.exited) await waitOn(proc.onExit, KILL_GRACE_MS);
}

/**
 * Ends the Claude Code process of a chat that was cleared (/clear) or deleted, instead of leaving
 * it idle until its timeout: the next turn starts a new session anyway. Found by the chat it runs
 * for, or by `sessionId` when it never learned its chat; a process another chat runs is left
 * alone even when it shares the session (a fork that hasn't had a turn of its own yet). One
 * still running a turn ends when that turn does. Returns the sessions it ended.
 */
export function endClaudeCodeChat(chatKey: string, sessionId?: string): string[] {
  const ended: string[] = [];
  for (const proc of [...procs.values()]) {
    const ours = proc.chatKey ? proc.chatKey === chatKey : !!sessionId && proc.sessionId === sessionId;
    if (!ours) continue;
    if (proc.sessionId) ended.push(proc.sessionId);
    if (proc.sink || proc.backlog) proc.closeWhenIdle = true;
    else retire(proc);
  }
  return ended;
}

export function park(proc: LiveProcess): void {
  forget(proc);
  const oldAccountDone = proc.oldAccount && !proc.wakeScheduled && runningClaudeCodeTasks(proc.runId) === 0;
  if (proc.exited || !proc.sessionId || proc.closeWhenIdle || oldAccountDone) {
    retire(proc);
    return;
  }
  proc.lastUsed = Date.now();
  // Set by any turn that left background work, it stayed set after the work was done, and the
  // process kept the long wait (and kept other idle ones from being let go first) for nothing.
  proc.expectsWake = !!proc.wakeScheduled || runningClaudeCodeTasks(proc.runId) > 0;
  live.set(proc.sessionId, proc);
  const expire = () => {
    if (runningClaudeCodeTasks(proc.runId) > 0) proc.idleTimer = setTimeout(expire, WAKE_IDLE_MS);
    else retire(proc);
  };
  proc.idleTimer = setTimeout(expire, proc.expectsWake ? WAKE_IDLE_MS : LIVE_IDLE_MS);
  nowFree(proc);
  const idle = idleParked();
  while (live.size > MAX_LIVE_PROCESSES && idle.length) retire(idle.shift()!);
  watchMemory();
}

/** Parked processes nothing is using now (no turn, nothing waiting to be shown, no background
 *  task), the first to let go first. */
function idleParked(): LiveProcess[] {
  return [...live.values()]
    .filter((p) => !p.sink && !p.backlog && !p.resumed && runningClaudeCodeTasks(p.runId) === 0)
    .sort((a, b) => Number(a.expectsWake) - Number(b.expectsWake) || a.lastUsed - b.lastUsed);
}

/** Above this share of the PC's memory in use, the idle parked processes are let go: each is a
 *  Node process of a few hundred MB kept only to save the next turn's start-up. */
const MEMORY_HIGH_PERCENT = 85;
const MEMORY_CHECK_MS = 60_000;
let memoryTimer: ReturnType<typeof setInterval> | null = null;

/** Looks at the PC's memory every minute while any process is parked. */
function watchMemory(): void {
  if (memoryTimer || !live.size) return;
  memoryTimer = setInterval(() => void checkMemory(), MEMORY_CHECK_MS);
}

export async function checkMemory(): Promise<void> {
  if (!live.size) {
    if (memoryTimer) clearInterval(memoryTimer);
    memoryTimer = null;
    return;
  }
  const load = await invoke<number | null>("system_memory_load").catch(() => null);
  if (load == null || load < MEMORY_HIGH_PERCENT) return;
  const idle = idleParked();
  if (!idle.length) return;
  console.info(`memory at ${load}%: letting go of ${idle.length} idle Claude Code process(es)`);
  for (const p of idle) retire(p);
}

/** A message that arrives while no turn of ours is running. When Claude Code starts a turn on
 *  its own, the app is offered it: its messages wait in the backlog until the app shows it,
 *  or are let go after a few seconds. */
function onUnattended(proc: LiveProcess, msg: Json): void {
  if (proc.backlog) {
    proc.backlog.push(msg);
    return;
  }
  // A background sub-agent's own messages (`parent_tool_use_id`) aren't Claude Code starting a
  // turn: taken as one, the chat showed "working" until the sub-agent ended, with nothing to show.
  const starts = !proc.autonomous && !msg.parent_tool_use_id && (msg.type === "stream_event" || msg.type === "assistant");
  // With a message on its way to it (`taken`), the turn it starts ends first, unseen: runTurn waits.
  if (starts && proc.sessionId && wakeListener && !proc.taken) {
    proc.backlog = [msg];
    // A process picked up after a reload may only now have learned its session.
    if (!live.has(proc.sessionId)) live.set(proc.sessionId, proc);
    const resumed = proc.resumed;
    proc.resumed = false;
    if (!wakeListener(proc.sessionId, { chatKey: proc.chatKey, resumed })) {
      proc.backlog = null;
      nowFree(proc);
      unattendedDefault(proc, msg);
      return;
    }
    // The reloaded app may first have to load the chat back from disk.
    proc.backlogTimer = setTimeout(() => {
      const waiting = proc.backlog ?? [];
      proc.backlog = null;
      proc.backlogTimer = null;
      for (const m of waiting) unattendedDefault(proc, m);
      nowFree(proc);
    }, resumed ? RESUME_ATTACH_MS : WAKE_ATTACH_MS);
    return;
  }
  unattendedDefault(proc, msg);
}

/** Decides a tool request from a turn nobody is showing, from the session's permission mode. */
type UnattendedPermission = (sessionId: string, toolName: string, input: Json) => Promise<boolean>;
let unattendedPermission: UnattendedPermission | null = null;

export function onClaudeCodeUnattendedPermission(resolver: UnattendedPermission): () => void {
  unattendedPermission = resolver;
  return () => {
    if (unattendedPermission === resolver) unattendedPermission = null;
  };
}

async function answerUnattendedTool(proc: LiveProcess, msg: Json, request: Json): Promise<void> {
  const input = (request.input ?? {}) as Json;
  let allow = false;
  if (unattendedPermission && proc.sessionId) {
    allow = await unattendedPermission(proc.sessionId, String(request.tool_name ?? ""), input).catch(() => false);
  }
  await sendTo(proc, {
    type: "control_response",
    response: {
      subtype: "success",
      request_id: msg.request_id,
      response: allow
        ? { behavior: "allow", updatedInput: input, toolUseID: request.tool_use_id }
        : {
            behavior: "deny",
            message: "Nobody is watching this session right now and its permission mode doesn't allow this on its own. Tell the user what you wanted to do in your reply.",
            toolUseID: request.tool_use_id,
          },
    },
  });
}

function unattendedDefault(proc: LiveProcess, msg: Json): void {
  if (msg.type === "control_request" && ((msg.request ?? {}) as Json).subtype === "can_use_tool") {
    void answerUnattendedTool(proc, msg, (msg.request ?? {}) as Json);
    return;
  }
  if (msg.type === "control_request") {
    const request = (msg.request ?? {}) as Json;
    void sendTo(
      proc,
      request.subtype === "can_use_tool"
        ? {
            type: "control_response",
            response: {
              subtype: "success",
              request_id: msg.request_id,
              response: { behavior: "deny", message: "Nobody is attending this session right now.", toolUseID: request.tool_use_id },
            },
          }
        : {
            type: "control_response",
            response: { subtype: "error", request_id: msg.request_id, error: `Unsupported request: ${String(request.subtype)}` },
          },
    );
    return;
  }
  if (msg.type === "result") {
    proc.autonomous?.resolve();
    proc.autonomous = null;
    return;
  }
  // A background sub-agent's messages don't make the session busy: the next message would wait.
  if (!proc.autonomous && !msg.parent_tool_use_id && (msg.type === "stream_event" || msg.type === "assistant")) {
    proc.wakeScheduled = false;
    let resolve: () => void = () => undefined;
    const done = new Promise<void>((r) => {
      resolve = r;
    });
    proc.autonomous = { done, resolve };
  }
}

function newProc(runId: string, config: string): LiveProcess {
  const proc: LiveProcess = {
    runId,
    config,
    exited: false,
    stderrTail: [],
    queue: Promise.resolve(),
    sink: null,
    autonomous: null,
    idleTimer: null,
    lastUsed: Date.now(),
    pending: new Map(),
    backlog: null,
    backlogTimer: null,
    expectsWake: false,
    resumed: false,
    onFree: new Set(),
    onExit: new Set(),
  };
  procs.set(runId, proc);
  return proc;
}

/** The size a process was started to compact at; null when Claude Code's own settings decide. */
export function compactWindowOf(proc: LiveProcess): CompactWindow | null {
  try {
    return ((JSON.parse(proc.config) as unknown[])[COMPACT_WINDOW_FIELD] as CompactWindow | null | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function spawnLive(o: SpawnOptions): Promise<LiveProcess> {
  const proc = newProc(`cc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, o.config);
  const channel = channelFor(proc);
  proc.cwd = o.cwd ?? null;
  // A cut or forked session gets an id of its own; a helper's leaves the session as it was.
  if (!o.resumeAt && !o.fork && !o.ephemeral) proc.resumes = o.resume;
  setRunCwd(proc.runId, o.cwd);
  await invoke("claude_code_start", {
    request: {
      runId: proc.runId,
      cwd: o.cwd ?? null,
      model: o.model,
      resume: o.resume ?? null,
      resumeAt: o.resumeAt ?? null,
      forkSession: o.fork === true,
      permissionMode: o.permissionMode,
      effort: o.effort,
      noTools: o.noTools,
      ephemeral: o.ephemeral,
      sdkMcpServers: o.hostedMcp,
      appendSystemPrompt: o.appendSystemPrompt,
      env: o.env ?? {},
      maxTurns: o.maxTurns ?? null,
      untrustedProject: o.untrustedProject ?? false,
      sandbox: o.sandbox && o.sandbox !== "off" ? o.sandbox : null,
      ultracode: o.ultracode === true,
      compactWindow: o.compactWindow ?? null,
      addDirs: o.addDirs ?? [],
    },
    onEvent: channel,
  });
  persistRuns();
  // The CLI only connects to the servers we host once the initialize request names them. The
  // next-prompt guess is turned on there too: the CLI forks the turn
  // it just ran (its cache included), so the guess sees the whole session, tools and all. A CLI
  // that doesn't know the option ignores it.
  if (o.hostedMcp.length || o.promptSuggestions) {
    await controlRequest(proc, {
      subtype: "initialize",
      ...(o.hostedMcp.length ? { sdkMcpServers: o.hostedMcp } : {}),
      ...(o.promptSuggestions ? { promptSuggestions: true } : {}),
      // Only with this request: one sent for the hooks alone would hold up a CLI that doesn't
      // answer it until the control timeout.
      hooks: hooksFor(),
    });
  }
  // Whether this model's Claude Code can take the Ultracode it was started with: where it can't,
  // the composer stops offering it (and stops saying it's on).
  if (o.ultracode) void controlRequest(proc, { subtype: "get_settings" }).then((r) => noteUltracodeAvailable(o.model, r));
  return proc;
}

type SuggestionListener = (chatKey: string, suggestion: string) => void;
let suggestionListener: SuggestionListener | null = null;

/** Hears the next message Claude Code guesses for a chat once a turn of it ends. */
export function onClaudeCodeSuggestion(listener: SuggestionListener): () => void {
  suggestionListener = listener;
  return () => {
    if (suggestionListener === listener) suggestionListener = null;
  };
}

/** Picks up the Claude Code processes that kept running while the page reloaded. Idle ones wait
 *  for the chat's next message as before; one in the middle of a turn has that turn replayed
 *  and shown again in its chat (see onClaudeCodeWake), where it carries on live. */
export async function reattachClaudeCodeRuns(): Promise<void> {
  // The kept-alive ACP agents (Grok) wait for their chat's next turn to be picked up; the ones
  // nothing here knows about (cut mid-turn by the reload) are stopped now.
  void sweepAcpRuns();
  const saved = loadReloadState<SavedRun[]>("claudeRuns") ?? [];
  const alive = await invoke<{ runId: string; sessionId: string | null; busy: boolean; exited: boolean }[]>("claude_code_runs").catch(() => []);
  for (const info of alive) {
    const s = saved.find((r) => r.runId === info.runId);
    if (procs.has(info.runId)) continue;
    // Only this page drives Claude Code: a run it never noted started just as it reloaded
    // (its start answered too late), and would wait for input until Nyxs closes.
    if (!s) {
      if (!info.exited) void invoke("claude_code_kill", { runId: info.runId }).catch(() => undefined);
      continue;
    }
    const proc = newProc(info.runId, s.config);
    proc.cwd = s.cwd;
    proc.sessionId = info.sessionId ?? s.sessionId;
    proc.chatKey = s.chatKey;
    proc.expectsWake = s.expectsWake;
    // This page doesn't know the tasks it left running: still waiting until Claude Code speaks.
    proc.wakeScheduled = s.expectsWake;
    proc.resumed = info.busy;
    if (!info.exited && proc.sessionId) park(proc);
    try {
      await invoke("claude_code_attach", { runId: info.runId, replay: info.busy, onEvent: channelFor(proc) });
    } catch {
      procs.delete(info.runId);
      forget(proc);
    }
  }
  persistRuns();
}

function channelFor(proc: LiveProcess): Channel<ProcessEvent> {
  const channel = new Channel<ProcessEvent>();
  channel.onmessage = (event) => {
    if (event.kind === "batch") event.events.forEach(handle);
    else handle(event);
  };
  const handle = (event: OutputEvent) => {
    if (event.kind === "stderr") {
      proc.stderrTail.push(event.line);
      if (proc.stderrTail.length > 20) proc.stderrTail.shift();
      return;
    }
    if (event.kind === "exit") {
      proc.exited = true;
      for (const resolve of proc.pending.values()) resolve(null);
      proc.pending.clear();
      forget(proc);
      procs.delete(proc.runId);
      persistRuns();
      proc.autonomous?.resolve();
      proc.autonomous = null;
      if (proc.backlogTimer) clearTimeout(proc.backlogTimer);
      proc.backlogTimer = null;
      proc.backlog = null;
      nowFree(proc);
      for (const f of [...proc.onExit]) f();
      stopClaudeCodeTasksOfRun(proc.runId);
      proc.queue = proc.queue.then(() => proc.sink?.exit(event.code));
      return;
    }
    // Being ended: a background command of it finishing now would have it work on by itself.
    if (proc.closing) return;
    let msg: Json;
    if (typeof event.line !== "string") msg = event.line;
    else {
      try {
        msg = JSON.parse(event.line) as Json;
      } catch {
        return;
      }
    }
    if (msg.type === "system" && msg.subtype === "init" && typeof msg.session_id === "string" && proc.sessionId !== msg.session_id) {
      proc.sessionId = msg.session_id;
      persistRuns();
    }
    if (msg.type === "system" && msg.subtype === "init" && typeof msg.cwd === "string") setRunCwd(proc.runId, msg.cwd);
    observeClaudeCodeMessage(proc.runId, proc.sessionId, msg, proc.chatKey);
    if (msg.type === "rate_limit_event") {
      noteClaudeRateLimit((msg.rate_limit_info ?? {}) as Json);
      return;
    }
    // A tool call for an MCP server Nyxs hosts: answered at once, whether or not a turn is running.
    if (msg.type === "control_request" && (msg.request as Json | undefined)?.subtype === "mcp_message") {
      void answerHostedMcp(proc, msg);
      return;
    }
    if (msg.type === "control_request" && (msg.request as Json | undefined)?.subtype === "hook_callback") {
      void answerHook(proc, msg);
      return;
    }
    // Sent after the turn's result: queued behind it, so the reply is finished in the chat first.
    if (msg.type === "prompt_suggestion") {
      const chatKey = proc.chatKey;
      const text = typeof msg.suggestion === "string" ? msg.suggestion.trim() : "";
      if (chatKey && text) proc.queue = proc.queue.then(() => suggestionListener?.(chatKey, text)).catch(() => undefined);
      return;
    }
    if (msg.type === "control_response") {
      const response = (msg.response ?? {}) as Json;
      const waiting = proc.pending.get(String(response.request_id));
      if (waiting) {
        proc.pending.delete(String(response.request_id));
        waiting(response);
        return;
      }
    }
    proc.queue = proc.queue
      .then(() => (proc.sink ? proc.sink.line(msg) : onUnattended(proc, msg)))
      .catch(() => undefined);
  };
  return channel;
}

/** The hook that puts the user's language back in front of the model every few tool calls. The
 *  language check goes with the user's message, but dozens of tool calls later, among results,
 *  files and scripts in English, the progress updates drifted into English. */
export const LANGUAGE_HOOK_ID = "nyxs_reply_language";
/** The hook that holds a call to the user's deny rules. Claude Code asks Nyxs before some calls
 *  only, and before none in skip mode; this one comes before every call, in any mode. */
export const RULES_HOOK_ID = "nyxs_deny_rules";
/** Tool calls of the main agent between two reminders: a short line, a few dozen tokens each. */
export const LANGUAGE_EVERY = 6;

// No hook ends the turn at the wrap-up (turnWrapUp.ts): the model's final message comes after
// that call, and ending the turn there lost it, leaving only the recap card.
function hooksFor(): Json {
  return {
    PreToolUse: [{ matcher: RULED_TOOLS, hookCallbackIds: [RULES_HOOK_ID] }],
    PostToolUse: [{ hookCallbackIds: [LANGUAGE_HOOK_ID] }],
  };
}

/** The language of the user's message being sent, from its language check. A message that names
 *  none (a bare "ok") keeps the one before; a new message restarts the count. */
function noteSentLanguage(proc: LiveProcess, msg: Json): void {
  if (msg.parent_tool_use_id) return;
  const content = (msg.message as Json | undefined)?.content;
  const texts = typeof content === "string" ? [content] : Array.isArray(content) ? content.map((b) => (b as Json).text) : [];
  const lang = texts.map((t) => (typeof t === "string" ? languageOfNote(t) : null)).find(Boolean);
  if (lang) proc.replyLanguage = lang;
  proc.toolsSinceLanguage = 0;
}

/** What the language hook answers after a tool call: the reminder every LANGUAGE_EVERY calls of
 *  the main agent, nothing otherwise. A sub-agent's calls (`agent_id`) don't count: its text goes
 *  to the main agent, not to the user. */
function languageHookOutput(proc: LiveProcess, input: Json): Json {
  if (input.agent_id || !proc.replyLanguage) return {};
  proc.toolsSinceLanguage = (proc.toolsSinceLanguage ?? 0) + 1;
  if (proc.toolsSinceLanguage < LANGUAGE_EVERY) return {};
  proc.toolsSinceLanguage = 0;
  return { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: midTurnLanguageNote(proc.replyLanguage) } };
}

/** What Claude Code is told after a tool call: the language reminder when it's due, and after
 *  writing one of the project's notes, the ones that look like it. */
async function afterToolOutput(proc: LiveProcess, input: Json): Promise<Json> {
  const language = languageHookOutput(proc, input);
  const review = await writtenNoteReview(input);
  if (!review) return language;
  const reminder = (language.hookSpecificOutput as Json | undefined)?.additionalContext;
  return { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: [review, reminder].filter(Boolean).join("\n\n") } };
}

/** What Claude Code is told before a tool call: no, when a deny rule forbids it or it couldn't be
 *  checked. Nothing otherwise: its own permissions, and Nyxs', still decide. */
async function beforeToolOutput(proc: LiveProcess, input: Json): Promise<Json> {
  const cwd = typeof input.cwd === "string" ? input.cwd : undefined;
  const reason = await deniedByRules(String(input.tool_name ?? ""), (input.tool_input ?? {}) as Json, proc.cwd ?? cwd, cwd).catch(
    () => "Nyxs couldn't check this call against the user's rules, so it wasn't made. Tell the user.",
  );
  return reason ? { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } } : {};
}

/** A hook Nyxs registered in `initialize`: answered at once, like a hosted MCP call, since a
 *  wake turn's tool calls come with no turn of ours attached. */
async function answerHook(proc: LiveProcess, msg: Json): Promise<void> {
  const request = (msg.request ?? {}) as Json;
  const input = (request.input ?? {}) as Json;
  const response =
    request.callback_id === LANGUAGE_HOOK_ID
      ? { subtype: "success", request_id: msg.request_id, response: await afterToolOutput(proc, input) }
      : request.callback_id === RULES_HOOK_ID
      ? { subtype: "success", request_id: msg.request_id, response: await beforeToolOutput(proc, input) }
      : { subtype: "error", request_id: msg.request_id, error: `Unknown hook: ${String(request.callback_id)}` };
  if (!proc.exited) await sendTo(proc, { type: "control_response", response });
}

async function answerHostedMcp(proc: LiveProcess, msg: Json): Promise<void> {
  const request = (msg.request ?? {}) as Json;
  const handler = hostedMcpHandler(String(request.server_name));
  let response: Json;
  try {
    if (!handler) throw new Error(`Unknown MCP server: ${String(request.server_name)}`);
    response = { subtype: "success", request_id: msg.request_id, response: { mcp_response: await handler((request.message ?? {}) as Json, proc.chatKey) } };
  } catch (err) {
    response = { subtype: "error", request_id: msg.request_id, error: err instanceof Error ? err.message : String(err) };
  }
  if (!proc.exited) await sendTo(proc, { type: "control_response", response });
}
