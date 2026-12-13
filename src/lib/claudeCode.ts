import { invoke } from "@/lib/ipc";
import type { ModelMessage } from "ai";
import { endAcpChat } from "./acpProcesses";
import { BROWSER_MCP_SERVER } from "./browserTools";
import { CLI_VIDEO_PROMPT, VIDEO_MCP_SERVER } from "./videoTools";
import { CLI_SESSIONS_PROMPT as CLAUDE_SESSIONS_PROMPT, SESSIONS_MCP_SERVER } from "./sessionTools";
import { mcpNamer, projectPromptFor } from "./projects/projectPrompt";
import { projectRoleOf } from "./projects/projectDirectory";
import { unrelatedTaskPolicy, unrelatedTaskPrompt } from "./unrelatedTask";
import { getMergedSnapshot, settingsFor } from "./settingsRuntime";
import { worktreeConfigAccepted } from "./cliTrust";
import { computerUseEnabled, musicToolEnabled, whatsappEnabled } from "./featureSettings";
import { COMPUTER_MCP_SERVER } from "@/tools/Computer/actions";
import { MUSIC_MCP_SERVER } from "@/tools/Music/tool";
import { IMAGE_GEN_MCP_SERVER, imageGenAvailable } from "@/tools/ImageGen/tool";
import { WHATSAPP_MCP_SERVER } from "@/tools/WhatsApp/tool";
import { CODE_SEARCH_MCP_SERVER } from "@/tools/toolNames";
import { ARTIFACTS_MCP_SERVER, CREATE_ARTIFACT_MCP_TOOL } from "./artifacts/names";
import { artifactsPrompt } from "./prompts/artifacts";
import { connectorsPrompt, hostedConnectors, lendConnectorAsk, warmConnectorTools } from "./connectorsMcp";
import { mcpToolsVersion } from "./mcp";
import { isGoogleWorkspaceMcp } from "./mcpElicitation";
import { claudeCodeAuth, claudeCodeKeepsGoogleData, withheldGoogleNote } from "./googleDataPolicy";
import { priceForModel, costFromPrice } from "./pricing";
import { VISUAL_PREVIEW_PROMPT } from "./prompts/visualPreview";
import { artifactsEnabled, inlineVisualsEnabled } from "./capabilitySettings";
import { autoMemoryEnabled } from "./memorySettings";
import { LANGUAGE_RULE } from "./prompts/languageRule";
import { currentUserProfilePrompt } from "./prompts/userProfile";
import { USER_TRUST_PROMPT } from "./prompts/userTrust";
import { hostPlatform } from "../tools/env";
import { PR_CREATED_PROMPT } from "./prCreatedTag";
import { projectInstructionsSection } from "./systemPrompt";
import { cachedNyxsMemory } from "./preflight";
import { effortFor } from "./claudeCodeModels";
import { claudeCodeFullContext, FULL_CONTEXT_FIELD, FULL_CONTEXT_TOKENS } from "./claudeCodeFullContext";
import { ultracodeAvailableFor, ultracodeOn } from "./ultracode";
import { runningClaudeCodeTasks } from "./claudeCodeTasks";
import {
  type AttemptOutcome,
  AUTONOMOUS_WAIT_MS,
  controlRequest,
  endRun,
  forget,
  inTurn,
  type Json,
  live,
  type LiveProcess,
  park,
  persistRuns,
  procs,
  retire,
  runOfSession,
  sendTo,
  spawnLive,
  type TurnSink,
  whenFree,
} from "./claudeCodeProcesses";
import { SESSION_OPTION_KEY, isAuthFailure, priorContext, resumePointOf, userContent } from "./claudeCodeText";
import { fetchClaudeCodeContext, type ContextBreakdown } from "./claudeCodeUsage";
import { forgetSessionHead, sessionHead, sessionMovedOn, setSessionHead } from "./claudeCodeHeads";
import { sessionFolders } from "./sessionFolders";
import { claudeCodeSessionOf } from "./claudeCodeUsage";
import { endClaudeCodeChat } from "./claudeCodeProcesses";
import { envForSession } from "./environments";
import { settingsEnv } from "./settingsEnv";
import {
  deliverInbox,
  emit,
  handleMessage,
  hurryInbox,
  newTurnState,
  setCompacting,
  setRetrying,
  type ClaudeCodeTurn,
  type StreamTurn,
} from "./claudeCodeStream";

// One Claude Code turn from the chat's point of view. The rest of the integration lives in
// claudeCodeModels (models, effort), claudeCodeUsage (context, plan limits), claudeCodeCli
// (install, updates, login), claudeCodeProcesses (the live CLI processes) and claudeCodeText
// (pure message helpers); this module re-exports their public API so callers import one place.
export {
  CLAUDE_CODE_CONNECTED,
  CLAUDE_CODE_DEFAULT_ENABLED,
  CLAUDE_CODE_MODELS,
  claudeCodeDefaultEffort,
  claudeCodeEffectiveEffort,
  claudeCodeEffortLevels,
  effortFor,
  fetchClaudeCodeModels,
} from "./claudeCodeModels";
export {
  cachedClaudePlanUsage,
  claudePlanRefusal,
  claudePlanRefused,
  onClaudePlanRefusal,
  onClaudePlanUsage,
  claudeCodeSessionOf,
  contextCategoryId,
  fetchClaudeCodeBaseline,
  fetchClaudeCodeContext,
  fetchClaudeCodeSessionContext,
  hasLiveClaudeCodeProcess,
  fetchClaudePlanUsage,
  type ContextBreakdown,
  type ContextCategory,
  type ContextChild,
  type PlanLimit,
  type PlanRefusal,
  type PlanUsage,
} from "./claudeCodeUsage";
export {
  autoUpdateClaudeCode,
  claudeCodeAccount,
  claudeCodeAccountLabel,
  claudeCodeNeedsUpdate,
  fetchClaudeCodeLatestVersion,
  getClaudeCodeStatus,
  keepClaudeLoginFresh,
  onClaudeCodeUpdated,
  openClaudeCodeTerminal,
  startClaudeCodeMaintenance,
  updateClaudeCode,
  type ClaudeCodeStatus,
} from "./claudeCodeCli";
import { remoteHostOf } from "./remote";
import { createCliShellWatch } from "./cliShellChanges";
import { claudeCodeSandboxMode } from "./claudeCodeSandbox";
import { ensureRemoteClaude, ensureRemoteClaudeUnattended, forgetRemoteClaude } from "./remoteClaude";
export {
  onClaudeCodeUnattendedPermission,
  onClaudeCodeWake,
  reattachClaudeCodeRuns,
  stopClaudeCodeTask,
} from "./claudeCodeProcesses";

/**
 * A chat was cleared (/clear) or deleted: its Claude Code process ends now rather than after its
 * idle timeout, and its session is forgotten, so nothing resumes it. `replies` are the chat's
 * replies before it changed, which name its session. Other chats' processes stay, and one in the
 * middle of a turn ends when the turn does. The same goes for the chat's kept-alive ACP agent
 * (Grok), whose process is per chat too.
 */
export function closeClaudeCodeChat(chatKey: string, replies: (ModelMessage[] | undefined)[]): void {
  const sessionId = claudeCodeSessionOf(replies);
  const ended = endClaudeCodeChat(chatKey, sessionId);
  for (const id of new Set([...ended, ...(sessionId ? [sessionId] : [])])) forgetSessionHead(id, chatKey);
  endAcpChat(chatKey);
}

/** A remote machine's Claude Code is ready before a process starts there. Background helpers
 *  (titles, suggestions) never install anything or ask to sign in. */
async function readyRemoteMachine(t: ClaudeCodeTurn): Promise<void> {
  const host = remoteHostOf(t.workspace);
  if (!host || t.ephemeral) return;
  if (!t.onRemoteSetup) {
    if (!(await ensureRemoteClaudeUnattended(host))) throw new ClaudeCodeAuthError(`Claude Code no tiene una sesión iniciada en ${host}`);
    return;
  }
  t.onRemoteSetup(host);
  try {
    await ensureRemoteClaude(host, t.signal);
  } finally {
    t.onRemoteSetup?.(null);
  }
}

export class ClaudeCodeAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeCodeAuthError";
  }
}

export type { ClaudeCodeTurn } from "./claudeCodeStream";

const INTERRUPT_GRACE_MS = 4000;
/** The head of a session whose last turn left nothing in the chat: no reply's message is it. */
const STOPPED_HEAD = "stopped";

/** Runs one turn on `proc`: sends `content` as the user's message, or, when it is null, takes
 *  over the turn Claude Code already started on its own (see onUnattended). */
async function runTurn(t: ClaudeCodeTurn, proc: LiveProcess, content: Json[] | null, resume: string | undefined): Promise<AttemptOutcome> {
  const c: StreamTurn = {
    t,
    proc,
    workspace: t.workspace || undefined,
    // A turn taken over from Claude Code has no prompt of ours to come back.
    s: newTurnState(proc.sessionId, !content),
    // Not on a remote machine: the shadow snapshots read the folder on this one.
    shell: t.workspace && t.onShellChange && !t.planMode && !remoteHostOf(t.workspace) ? createCliShellWatch(t.workspace, t.onShellChange) : undefined,
    finish: () => undefined,
  };
  const st = c.s;
  const done = new Promise<void>((resolve) => {
    c.finish = resolve;
  });
  const handle = (msg: Json) => handleMessage(c, msg);

  if (proc.autonomous && content) {
    // "Stop" ends the wait too: its listener below only goes on once the message is sent.
    let waited: ReturnType<typeof setTimeout> | undefined;
    let onStop = () => {};
    await Promise.race([
      proc.autonomous.done,
      new Promise((r) => (waited = setTimeout(r, AUTONOMOUS_WAIT_MS))),
      new Promise<void>((r) => {
        onStop = r;
        if (t.signal?.aborted) r();
        else t.signal?.addEventListener("abort", onStop, { once: true });
      }),
    ]);
    clearTimeout(waited);
    t.signal?.removeEventListener("abort", onStop);
    if (t.signal?.aborted) {
      // Never sent: the process goes back to its own turn, for this chat's next message.
      park(proc);
      throw new DOMException("Aborted", "AbortError");
    }
  }

  const sink: TurnSink = {
    line: handle,
    exit: (code) => {
      st.exitCode = code;
      c.finish();
    },
  };
  if (content) {
    proc.sink = sink;
  } else {
    // Taken over in the message queue, so what waited in the backlog is handled first and in order.
    proc.queue = proc.queue.then(async () => {
      if (proc.backlogTimer) clearTimeout(proc.backlogTimer);
      proc.backlogTimer = null;
      const waiting = proc.backlog ?? [];
      proc.backlog = null;
      proc.sink = sink;
      for (const m of waiting) await handle(m);
      if (proc.exited) c.finish();
    });
  }

  let killTimer: ReturnType<typeof setTimeout> | null = null;
  // A connector's confirmations (Google's "Allow once") are asked in this chat while it runs.
  const releaseOnEnd: (undefined | (() => void))[] = [lendConnectorAsk(t.chatKey, t.askUser)];
  const onAbort = () => {
    st.stopping = true;
    void sendTo(proc, { type: "control_request", request_id: `${proc.runId}-interrupt-${Date.now()}`, request: { subtype: "interrupt" } });
    killTimer = setTimeout(() => void invoke("claude_code_kill", { runId: proc.runId }).catch(() => undefined), INTERRUPT_GRACE_MS);
  };

  try {
    if (proc.exited) {
      // Claude Code looks for the session, and the message to cut it at, before it reads any
      // input: one it can't find (a message from before an auto-compaction) ends it at start.
      if (resume && RESUME_MISSING_RE.test(proc.stderrTail.join("\n"))) return { output: "", resumeMissing: true };
      forgetRemoteClaude(remoteHostOf(t.workspace));
      const tail = proc.stderrTail.slice(-5).join("\n").trim();
      throw new Error(`Claude Code terminó antes de recibir el mensaje${tail ? `: ${tail}` : ""}`);
    }
    if (content) await sendTo(proc, { type: "user", session_id: "", message: { role: "user", content }, parent_tool_use_id: null });
    if (t.signal?.aborted) onAbort();
    else t.signal?.addEventListener("abort", onAbort, { once: true });
    deliverInbox(c);
    releaseOnEnd.push(t.inbox?.onArrive(() => deliverInbox(c)), t.inbox?.onHurry(() => hurryInbox(c)));
    await done;
  } finally {
    setCompacting(c, false);
    setRetrying(c, null);
    // Before the turn's end is reported, so a rewind right after it already has its commands.
    await c.shell?.finish();
    for (const off of releaseOnEnd) off?.();
    if (st.settleTimer) clearTimeout(st.settleTimer);
    t.signal?.removeEventListener("abort", onAbort);
    if (killTimer) clearTimeout(killTimer);
    proc.sink = null;
    if (st.sessionId) proc.sessionId = st.sessionId;
    if (!content) {
      proc.autonomous?.resolve();
      proc.autonomous = null;
    }
  }

  const finalResult = st.result;
  const failed = !finalResult || finalResult.is_error || st.apiError;
  if (t.ephemeral || (failed && !t.signal?.aborted)) retire(proc);
  else park(proc);

  // The session took the message although the chat keeps no reply for it: the head moves off
  // the chat's last reply, so the next turn cuts the session back there and sends what was
  // lost as text, instead of carrying the stopped message on and then getting it again.
  if ((failed || t.signal?.aborted) && content && st.sessionId && t.onMessages && !t.ephemeral) {
    setSessionHead(st.sessionId, { at: st.lastEntry ?? STOPPED_HEAD, chatKey: t.chatKey });
  }

  if (t.signal?.aborted) throw new DOMException("Aborted", "AbortError");

  if (!finalResult || finalResult.is_error || st.apiError) {
    const reported = [finalResult?.result ?? "", st.apiErrorText].join("\n");
    // Whatever made it fail, the machine's next turn looks at its Claude Code again.
    if (!finalResult || isAuthFailure(reported, st.apiError)) forgetRemoteClaude(remoteHostOf(t.workspace));
    if (resume && RESUME_MISSING_RE.test(`${reported}\n${proc.stderrTail.join("\n")}`)) {
      return { output: st.full, resumeMissing: true };
    }
    if (isAuthFailure(reported, st.apiError)) {
      throw new ClaudeCodeAuthError(st.apiErrorText || "Claude Code no tiene una sesión iniciada");
    }
    if (!finalResult) {
      const tail = proc.stderrTail.slice(-5).join("\n").trim();
      throw new Error(`Claude Code terminó sin respuesta (código ${st.exitCode ?? "?"})${tail ? `: ${tail}` : ""}`);
    }
    throw new Error(st.apiErrorText || finalResult.result || `Claude Code falló (${finalResult.subtype ?? "error"})`);
  }

  if (!st.assistantText.trim() && finalResult.result) emit(c, finalResult.result);

  const usage = finalResult.usage ?? {};
  const read = usage.cache_read_input_tokens ?? 0;
  const created = usage.cache_creation_input_tokens ?? 0;
  const turnInput = (usage.input_tokens ?? 0) + read + created;
  const turnOutput = usage.output_tokens ?? st.outputTokens;
  // What the turn would cost at Anthropic's API prices: an estimate (a subscription pays a
  // flat fee), priced by the real model since the chat's id is only an alias like "opus".
  const price = priceForModel("anthropic", st.servedModel || t.model.apiModel);
  const costUsd = price
    ? costFromPrice(price, {
        inputTokens: turnInput,
        outputTokens: turnOutput,
        cacheReadTokens: read,
        cacheWriteTokens: created,
        cacheWrite1hTokens: usage.cache_creation?.ephemeral_1h_input_tokens ?? 0,
      })
    : 0;
  t.onCacheStats?.({
    readTokens: read,
    creationTokens: created,
    inputTokens: turnInput,
    outputTokens: turnOutput,
    costUsd: costUsd || undefined,
  });

  if (st.sessionId && !t.ephemeral && t.onMessages) {
    t.onMessages([
      {
        role: "assistant",
        content: [{ type: "text", text: st.assistantText.trim() || finalResult.result || "" }],
        providerOptions: { [SESSION_OPTION_KEY]: { sessionId: st.sessionId, ...(st.lastEntry ? { at: st.lastEntry } : {}) } },
      },
    ]);
    // Only replies the chat keeps move the head: /compact has none, so the next turn still
    // resumes the compacted session instead of cutting back to before it.
    if (st.lastEntry) setSessionHead(st.sessionId, { at: st.lastEntry, chatKey: t.chatKey });
  }

  return { output: st.full, resumeMissing: false };
}

/** Claude Code couldn't resume where it was asked: the session, or the message to cut it at, is gone. */
const RESUME_MISSING_RE = /no conversation found|no message found with message\.uuid/i;

export async function streamClaudeCode(t: ClaudeCodeTurn): Promise<string> {
  if (t.attachSession) {
    const proc = live.get(t.attachSession);
    if (!proc || proc.exited || proc.sink || !proc.backlog) return "";
    forget(proc);
    return (await runTurn(t, proc, null, t.attachSession)).output;
  }
  const current = t.history[t.history.length - 1];
  if (!current || current.role !== "user") throw new Error("No hay mensaje del usuario para Claude Code");
  const prior = t.history.slice(0, -1);

  let resumeIndex = -1;
  let resume: string | undefined;
  let resumeAt: string | undefined;
  for (let i = prior.length - 1; i >= 0; i--) {
    const point = resumePointOf(prior[i]);
    if (point) {
      resumeIndex = i;
      resume = point.sessionId;
      resumeAt = point.at;
      break;
    }
  }
  // `--resume` alone goes on from the session's newest turn. When the chat no longer ends
  // there (a message edited, deleted or retried, or the chat forked), the session is cut at
  // this reply into a new one; a reply without its message uuid can't be cut, so the chat
  // starts a new session with what it shows.
  let cut = false;
  if (resume && !t.ephemeral && sessionMovedOn(resume, resumeAt, t.chatKey)) {
    cut = !!resumeAt;
    if (!cut) {
      resume = undefined;
      resumeIndex = -1;
    }
  }

  const asked = performance.now();
  const proc = await acquireProcess(t, resume, cut ? resumeAt : undefined);
  // How long a turn waits for its process: the start of every reply, and of a voice call's.
  void invoke("nyxs_log_frontend", { level: "info", message: `[claude-code] process ready in ${Math.round(performance.now() - asked)} ms` }).catch(() => undefined);
  const first = await runTurn(t, proc, promptContent(t, current, priorContext(prior.slice(resumeIndex + 1)), prior), resume);
  if (!first.resumeMissing) return first.output;
  // The message to cut at went with a compaction, in a turn whose reply kept no resume point (it
  // was stopped, it failed, or Nyxs closed before saving it). The session still stands at that
  // reply, so it goes on whole: starting over would leave only the end of the chat as text.
  if (cut && resume && !first.output && endsInUnsavedReply(prior) && sessionHead(resume)?.chatKey === t.chatKey) {
    const whole = await runTurn(t, await acquireProcess(t, resume), promptContent(t, current, "", prior), resume);
    if (!whole.resumeMissing) return whole.output;
  }
  const retry = await runTurn(t, await acquireProcess(t, undefined), promptContent(t, current, priorContext(prior), prior), undefined);
  return first.output + retry.output;
}

/** Whether the chat's last message is a reply that kept nothing of its session: an edited or
 *  rewound chat ends in a reply with its resume point, and another model's reply has its own
 *  messages. */
/** The user's message as it's sent, with the note on who else works in the project after it. */
function promptContent(t: ClaudeCodeTurn, ...message: Parameters<typeof userContent>): Json[] {
  const blocks = userContent(...message);
  return t.teamNote ? [...blocks, { type: "text", text: t.teamNote }] : blocks;
}

function endsInUnsavedReply(prior: ClaudeCodeTurn["history"]): boolean {
  const last = prior[prior.length - 1];
  return last?.role === "assistant" && !last.messages?.length;
}

/**
 * Another account is the CLI's now (or is about to be): the processes started with the one before
 * hold its sign-in, and one renewing it would save it over the new one. The idle ones end; one in
 * a turn, or running background work, ends once that's done.
 */
export function leaveClaudeCodeAccount(): void {
  for (const entry of freshAhead.splice(0)) {
    if (entry.timer) clearTimeout(entry.timer);
    void entry.ready.then((proc) => proc && retire(proc));
  }
  for (const proc of [...procs.values()]) {
    proc.oldAccount = true;
    if (!proc.sink && !proc.backlog && !proc.autonomous && live.get(proc.sessionId ?? "") === proc) park(proc);
  }
}

/** Processes being started ahead of a turn (prewarmClaudeCode), by the session they resume. */
const prewarming = new Map<string, Promise<void>>();

/**
 * Starts the Claude Code process a chat's next turn will take while the user is still typing, so
 * the CLI's start-up (a second or two, more on a cold disk) doesn't wait for Enter. `t` is the turn
 * as it would go, its history without the new message. Only for a chat on this PC that resumes a
 * session with no live process (a new chat has no session to park it under); when the real turn's
 * settings turn out different, it starts its own process and this one is let go.
 */
export function prewarmClaudeCode(t: Pick<ClaudeCodeTurn, "model" | "history" | "workspace" | "planMode" | "effort" | "chatKey">): void {
  if (!t.workspace || remoteHostOf(t.workspace)) return;
  let point: { sessionId: string; at?: string } | undefined;
  for (let i = t.history.length - 1; i >= 0 && !point; i--) point = resumePointOf(t.history[i]);
  if (!point || runOfSession(point.sessionId) || prewarming.has(point.sessionId)) return;
  if (sessionMovedOn(point.sessionId, point.at, t.chatKey)) return;
  const sessionId = point.sessionId;
  const run = (async () => {
    try {
      const proc = await acquireProcess({ ...t, onChunk: () => undefined }, sessionId, undefined, true);
      // The CLI names its session only once a message arrives: parked under the one it resumes.
      proc.sessionId ??= sessionId;
      park(proc);
    } catch (e) {
      console.warn("starting Claude Code ahead of the turn failed", e);
    } finally {
      prewarming.delete(sessionId);
    }
  })();
  prewarming.set(sessionId, run);
}

/** Processes started ahead for a new session's first turn, which has no session to resume or to
 *  park them under: that turn takes one instead of waiting for one to start and connect its MCP
 *  servers (two seconds or more). One per folder and model; let go when nothing takes them. */
interface FreshAhead {
  key: string;
  ready: Promise<LiveProcess | null>;
  timer: ReturnType<typeof setTimeout> | null;
}
const freshAhead: FreshAhead[] = [];
const FRESH_AHEAD_IDLE_MS = 5 * 60 * 1000;
const freshKey = (workspace: string | null | undefined, apiModel: string) => `${workspace ?? ""}
${apiModel}`;

/** Starts a process for the next new session in `t.workspace` with `t.model`: a voice call opened
 *  in a new session (its first sentence makes the session), or a call's own voice, which runs
 *  with no folder. */
export function prewarmNewClaudeCodeSession(t: Pick<ClaudeCodeTurn, "model" | "workspace" | "planMode" | "effort" | "chatKey">): void {
  if (remoteHostOf(t.workspace ?? undefined)) return;
  const key = freshKey(t.workspace, t.model.apiModel);
  if (freshAhead.some((e) => e.key === key)) return;
  const entry: FreshAhead = { key, ready: Promise.resolve(null), timer: null };
  const drop = () => {
    const at = freshAhead.indexOf(entry);
    if (at >= 0) freshAhead.splice(at, 1);
    return at >= 0;
  };
  // A chat key so the process gets the session tools a real chat's has; the turn's own replaces it.
  entry.ready = acquireProcess({ ...t, history: [], chatKey: t.chatKey ?? "new-session", onChunk: () => undefined }, undefined, undefined, true)
    .then((proc) => {
      entry.timer = setTimeout(() => {
        if (drop()) retire(proc);
      }, FRESH_AHEAD_IDLE_MS);
      return proc;
    })
    .catch((e: unknown) => {
      console.warn("starting Claude Code ahead of a new session failed", e);
      drop();
      return null;
    });
  freshAhead.push(entry);
}

/** The process started ahead for a new session in this folder with this model, when it runs
 *  with `config` (or only its effort differs and it switches); null otherwise, and a mismatched
 *  one is let go. */
async function takeFreshAhead(key: string, config: string, to: Parameters<typeof switchInPlace>[2]): Promise<LiveProcess | null> {
  const at = freshAhead.findIndex((e) => e.key === key);
  if (at < 0) return null;
  const [entry] = freshAhead.splice(at, 1);
  const proc = await entry.ready;
  if (entry.timer) clearTimeout(entry.timer);
  if (!proc) return null;
  if (!proc.exited && !proc.sink && (proc.config === config || (onlyEffortDiffers(proc.config, config) && (await switchInPlace(proc, config, to))))) {
    proc.config = config;
    return proc;
  }
  retire(proc);
  return null;
}

/** The turns getting the process of a session, one at a time: two at once would start one each. */
const acquiring = new Map<string, Promise<unknown>>();

/** The session's live process when it runs with this turn's settings; otherwise a new one resuming
 *  it. With `resumeAt`, always a new one, forking the session at that message: the live process
 *  stays with the history it has, which another chat may still be using. */
async function acquireProcess(t: ClaudeCodeTurn, resumeId: string | undefined, resumeAt?: string, ahead = false): Promise<LiveProcess> {
  // A turn sent while its process is being started ahead takes that one instead of a second.
  if (resumeId && !ahead) await prewarming.get(resumeId);
  let proc: LiveProcess;
  if (!resumeId || resumeAt || t.ephemeral) {
    proc = await startOrTake(t, resumeId, resumeAt, ahead, false);
  } else {
    const before = acquiring.get(resumeId) ?? Promise.resolve();
    const mine = before.then(async () => startOrTake(t, resumeId, undefined, ahead, !(await sessionFree(resumeId, t))));
    const settled = mine.catch(() => undefined);
    acquiring.set(resumeId, settled);
    void settled.then(() => acquiring.get(resumeId) === settled && acquiring.delete(resumeId));
    proc = await mine;
  }
  return proc;
}

/** Waits until no turn has the session's process: a message and a wake turn of the same chat may
 *  come at once. False when another chat's turn has it (a fork that hasn't had a turn of its own),
 *  or this chat's won't end: the turn then goes on in a copy of the session. */
async function sessionFree(sessionId: string, t: ClaudeCodeTurn): Promise<boolean> {
  for (let holder = runOfSession(sessionId); holder && inTurn(holder); holder = runOfSession(sessionId)) {
    if (holder.chatKey && t.chatKey && holder.chatKey !== t.chatKey) return false;
    const free = await whenFree(holder, AUTONOMOUS_WAIT_MS, t.signal);
    if (t.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (!free) return false;
  }
  return true;
}

async function startOrTake(t: ClaudeCodeTurn, resumeId: string | undefined, resumeAt: string | undefined, ahead: boolean, fork: boolean): Promise<LiveProcess> {
  const workspace = t.workspace || undefined;
  const permissionMode = t.planMode ? "plan" : null;
  const effort = effortFor(t.model, t.effort);
  const noTools = !workspace;
  const ephemeral = Boolean(t.ephemeral);
  // Ultracode (dynamic-workflow orchestration) for the chat's own turns, not background helpers.
  const ultracode = !noTools && !ephemeral && ultracodeOn() && ultracodeAvailableFor(t.model.apiModel);
  // The settings of the chat's own folder, which may not be the one open in the app (a session
  // woken in the background).
  const folder = await settingsFor(workspace).catch(() => null);
  const settings = folder?.merged ?? getMergedSnapshot();
  // The CLI loads the folder's .claude/settings*.json and .mcp.json by itself (hooks, env, allow
  // rules, MCP servers): until the user trusts the folder, or when that can't be told, it runs
  // with the user's own settings only.
  const untrustedProject =
    !!workspace &&
    folder?.projectTrusted !== true &&
    // A worktree whose branch changed that config: asked once, as for the project's.
    !(folder?.worktreeTrust && (await worktreeConfigAccepted(folder.worktreeTrust, { quiet: ephemeral, signal: t.signal })));
  // Windows' sandbox is this PC's: a session on another machine runs with that machine's settings.
  const sandbox = remoteHostOf(workspace) ? "off" : claudeCodeSandboxMode(settings);
  const fullContext = !ephemeral && claudeCodeFullContext(settings);
  // The built-in browser, under the same setting as for the other models.
  const allowPreview = (settings as { allowPreview?: boolean }).allowPreview !== false;
  // The user's sessions too: without them, Claude answered "create
  // a new session" with one of its own sub-agents, which the user never sees in Recents.
  const sessions = !noTools && !ephemeral && !!t.chatKey;
  // The desktop (Computer tool), under its setting, as for the other models.
  const computer = !noTools && !ephemeral && computerUseEnabled();
  // The video editor, as the built-in models have it.
  const video = !noTools && !ephemeral && (settings as { allowVideoTools?: boolean }).allowVideoTools !== false;
  const hostedMcp = [
    ...(!noTools && allowPreview ? [BROWSER_MCP_SERVER] : []),
    ...(sessions ? [SESSIONS_MCP_SERVER] : []),
    // The user's artifacts: they open beside this chat.
    ...(sessions ? [ARTIFACTS_MCP_SERVER] : []),
    ...(computer ? [COMPUTER_MCP_SERVER] : []),
    ...(video ? [VIDEO_MCP_SERVER] : []),
    // A chat without a folder can ask for music too; background helpers can't.
    ...(!ephemeral && musicToolEnabled() ? [MUSIC_MCP_SERVER] : []),
    // Pictures, with the user's OpenAI or Google key.
    ...(!noTools && !ephemeral && imageGenAvailable() ? [IMAGE_GEN_MCP_SERVER] : []),
    // The user's linked WhatsApp, once they turned it on in Plugins › Connectors › WhatsApp.
    ...(!noTools && !ephemeral && whatsappEnabled() ? [WHATSAPP_MCP_SERVER] : []),
    // The project's code search, as the built-in models have it (retrieve_context).
    ...(!noTools && !ephemeral && (settings as { rag?: { enabled?: boolean } }).rag?.enabled !== false ? [CODE_SEARCH_MCP_SERVER] : []),
  ];
  // The connectors the user signed in to in Nyxs (Gmail, Calendar…), which the CLI can't see.
  // Gmail and Calendar only when Claude Code runs under terms that don't train on them (an API
  // key, a Team or Enterprise plan; googleDataPolicy).
  const hosted = noTools || ephemeral ? [] : [...hostedConnectors(hostedMcp)];
  const keepsGoogle = hosted.some(([, s]) => isGoogleWorkspaceMcp(s.url)) && claudeCodeKeepsGoogleData(await claudeCodeAuth());
  const nyxsConnectors = hosted.filter(([, s]) => keepsGoogle || !isGoogleWorkspaceMcp(s.url)).map(([name]) => name);
  const withheldGoogle = keepsGoogle ? [] : hosted.filter(([, s]) => isGoogleWorkspaceMcp(s.url)).map(([, s]) => s.name);
  hostedMcp.push(...nyxsConnectors);
  // The CLI lists a connector's tools once, when its process starts. Reading them again here,
  // in the background, lets a list that changed since (a server that deployed new tools) start a
  // fresh process on the turn after, through its version in `config`; an unchanged one doesn't.
  const connectorServers = hosted.filter(([name]) => nyxsConnectors.includes(name)).map(([, s]) => s);
  warmConnectorTools(connectorServers);
  const connectorToolVersions = connectorServers.map((s) => mcpToolsVersion(s.id));
  // Background helpers (titles, suggestions) don't answer the user, so they don't draw previews.
  // Claude Code loads CLAUDE.md and AGENTS.md itself, but not NYXS.md, so that goes in here too.
  const userProfile = ephemeral ? "" : await currentUserProfilePrompt();
  const appendSystemPrompt = ephemeral
    ? null
    : appendPromptFor(
        [LANGUAGE_RULE, USER_TRUST_PROMPT, ...(inlineVisualsEnabled(workspace) ? [VISUAL_PREVIEW_PROMPT] : []), ...(userProfile ? [userProfile] : []), ...(sessions ? [CLAUDE_SESSIONS_PROMPT, projectRoleOf(t.chatKey) ? "" : unrelatedTaskPrompt(unrelatedTaskPolicy(workspace), { createSession: `mcp__${SESSIONS_MCP_SERVER}__create_session`, proposeTask: `mcp__${SESSIONS_MCP_SERVER}__propose_task` }), artifactsEnabled(workspace) ? artifactsPrompt(`mcp__${ARTIFACTS_MCP_SERVER}__${CREATE_ARTIFACT_MCP_TOOL}`) : "", projectPromptFor(t.chatKey, mcpNamer(`mcp__${SESSIONS_MCP_SERVER}__`))].filter(Boolean) : []), ...(video ? [CLI_VIDEO_PROMPT] : []), ...(nyxsConnectors.length ? [connectorsPrompt(nyxsConnectors)] : []), ...(withheldGoogle.length ? [withheldGoogleNote(withheldGoogle)] : []), ...(noTools ? [] : [PR_CREATED_PROMPT])].join("\n\n"),
        workspace ? await cachedNyxsMemory(workspace).catch(() => "") : "",
        remoteHostOf(workspace) && hostPlatform(workspace).os === "Windows" ? REMOTE_WINDOWS_PROMPT_LIMIT : undefined,
      );
  // A session started from a saved environment runs Claude Code with its variables; changing
  // them starts a fresh process (resuming the session) instead of reusing the old one.
  const sessionEnv = ephemeral ? undefined : await envForSession(t.chatKey).catch(() => undefined);
  // The connectors of the user's claude.ai account load into every run otherwise, their tool
  // list and instructions with them; --strict-mcp-config doesn't reach them.
  const connectors = (settings as { claudeAiConnectors?: boolean }).claudeAiConnectors === true;
  // The chat box's guess of the next message; background helpers have no chat box.
  const promptSuggestions = !ephemeral && (settings as { promptSuggestions?: boolean }).promptSuggestions !== false;
  // The folders the user added to the session (the composer's "Add folder"), on this PC only.
  const addDirs = noTools || ephemeral || remoteHostOf(workspace) ? [] : [...sessionFolders(t.chatKey)];
  // The user's hooks (~/.claude/settings.json) run inside Nyxs' sessions too; this lets one tell
  // and step aside: `[ -n "$NYXS_CLAUDE_CODE" ] && exit 0`.
  // Settings › Nyxs Code › Auto memory off: Claude Code neither saves nor reads its notes.
  const autoMemory = autoMemoryEnabled(workspace);
  // The settings' `env` goes under Nyxs' own variables; a project's only once it's trusted, as
  // `settings` already leaves it out. Claude Code adds its own settings.json's `env` itself.
  const env = { ...(ephemeral ? {} : settingsEnv(settings)), NYXS_CLAUDE_CODE: "1", ...(connectors ? {} : { ENABLE_CLAUDEAI_MCP_SERVERS: "false" }), ...(autoMemory ? {} : { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" }), ...sessionEnv };
  // The prompt goes in as a fingerprint: an edited NYXS.md starts a fresh process on the next turn.
  // So do the variables: `config` is kept in sessionStorage to find the process after a reload,
  // and a saved environment's values are often keys.
  // Trusting the folder, or its config changing, starts a fresh process the same way.
  const config = JSON.stringify([workspace ?? "", t.model.apiModel, permissionMode, effort, noTools, hostedMcp, appendSystemPrompt && fingerprint(appendSystemPrompt), envFingerprint(env), t.maxTurns ?? null, untrustedProject, promptSuggestions, sandbox, ultracode, fullContext, addDirs, connectorToolVersions]);

  const own = resumeId && !ephemeral && !resumeAt && !fork ? resumeId : undefined;
  const parked = own ? live.get(own) : undefined;
  // Kept past an account switch for background work that has ended since.
  if (parked?.oldAccount && !parked.sink && !parked.backlog) park(parked);
  const existing = resumeId && parked && live.get(resumeId) === parked ? parked : undefined;
  // Closing a process ends the background commands it runs, or the turn it's having on its own.
  // One with any takes in place what it can, and the rest (an edited NYXS.md…) once that's done.
  // An idle one takes a new effort in place too: starting another costs a second or two before the
  // reply, and a voice call's turns run at their own effort (VOICE_EFFORT) between the typed ones.
  const usable = !!existing && !existing.exited && !inTurn(existing);
  // From here a wake turn waits its turn, rather than being shown in the middle of this.
  if (usable) existing.taken = true;
  const busy = usable && (runningClaudeCodeTasks(existing.runId) > 0 || !!existing.autonomous);
  let wanted = busy ? laterWhatWaits(existing.config, config) : config;
  const to = { model: t.model.apiModel, permissionMode, effort, ultracode, fullContext };
  if (usable && existing.config !== wanted && (busy || onlyEffortDiffers(existing.config, wanted))) {
    let switched = await switchInPlace(existing, wanted, to);
    // An older CLI can't take servers or folders in place: its work isn't ended for those.
    const without = busy && !switched ? laterWhatWaits(existing.config, wanted, [SERVERS_FIELD, DIRS_FIELD]) : wanted;
    if (without !== wanted) {
      wanted = without;
      switched = await switchInPlace(existing, wanted, to);
    }
    if (switched) {
      existing.config = wanted;
      persistRuns();
    }
  }
  let proc: LiveProcess;
  const startedAhead = !resumeId && !resumeAt && !ephemeral && !ahead ? await takeFreshAhead(freshKey(workspace, t.model.apiModel), config, to) : null;
  if (startedAhead) {
    proc = startedAhead;
  } else if (usable && !existing.exited && existing.config === wanted) {
    forget(existing);
    proc = existing;
  } else {
    if (usable && !busy) retire(existing);
    // One that has work and can't go on as the turn needs (the folder isn't trusted any more, the
    // sandbox was turned on, the CLI refused a mode), or one this page lost track of: left running,
    // its work would wake it and it would carry on the session by itself, next to the new one.
    for (let other = own && runOfSession(own); other; other = own && runOfSession(own)) {
      void invoke("nyxs_log_frontend", { level: "info", message: `[claude-code] ended ${other.runId}, whose session goes on in a new process` }).catch(() => undefined);
      await endRun(other);
    }
    await readyRemoteMachine(t);
    proc = await spawnLive({ config, cwd: workspace, model: t.model.apiModel, resume: resumeId, resumeAt, fork, permissionMode, effort, noTools, ephemeral, hostedMcp, appendSystemPrompt, env, maxTurns: t.maxTurns, untrustedProject, promptSuggestions, sandbox, ultracode, fullContext, addDirs });
  }
  if (t.chatKey && proc.chatKey !== t.chatKey) {
    proc.chatKey = t.chatKey;
    persistRuns();
  }
  proc.taken = true;
  return proc;
}

const SERVERS_FIELD = 5;
const DIRS_FIELD = 14;
const TOOL_VERSIONS_FIELD = 15;
/** `config`'s fields Claude Code can change on a running process, by their place in it. */
const SWITCHABLE = [1, 2, 3, SERVERS_FIELD, 12, FULL_CONTEXT_FIELD, DIRS_FIELD, TOOL_VERSIONS_FIELD];
const EFFORT_FIELD = 3;
/** Those it can't, and that can wait for its background work to end: Nyxs' prompt with the
 *  project's instructions, the variables, the most turns, the next-message guess. */
const WAITS = [6, 7, 8, 10];

/** `to`, with what can wait as it is in `from`, the config of a process with work under way. */
function laterWhatWaits(from: string, to: string, waits: readonly number[] = WAITS): string {
  try {
    const now = JSON.parse(from) as unknown[];
    const next = JSON.parse(to) as unknown[];
    if (now.length !== next.length) return to;
    for (const i of waits) next[i] = now[i];
    // Connectors' tools are listed again only along with a change of servers.
    if (JSON.stringify(now[SERVERS_FIELD]) === JSON.stringify(next[SERVERS_FIELD])) next[TOOL_VERSIONS_FIELD] = now[TOOL_VERSIONS_FIELD];
    return JSON.stringify(next);
  } catch {
    return to;
  }
}

/** Two process configs differ in their effort and nothing else. */
function onlyEffortDiffers(a: string, b: string): boolean {
  try {
    const from = JSON.parse(a) as unknown[];
    const to = JSON.parse(b) as unknown[];
    return from.length === to.length && from[EFFORT_FIELD] !== to[EFFORT_FIELD] && from.every((v, i) => i === EFFORT_FIELD || JSON.stringify(v) === JSON.stringify(to[i]));
  } catch {
    return false;
  }
}

/**
 * Changes a live process's model, permission mode, effort, Ultracode, window, hosted MCP servers and
 * added folders with Claude Code's own control requests (set_model, set_permission_mode,
 * apply_flag_settings: 2.1.322 has them; mcp_set_servers: 2.1.346), when nothing else of its
 * config differs. False when something else did or the CLI turned one down.
 * Without `--permission-mode` a process runs in the user's default mode, which Nyxs doesn't
 * know: leaving plan mode goes to "default", which asks before more, never less.
 */
async function switchInPlace(proc: LiveProcess, config: string, to: { model: string; permissionMode: string | null; effort: string | null; ultracode: boolean; fullContext: boolean }): Promise<boolean> {
  let from: unknown[];
  let next: unknown[];
  try {
    from = JSON.parse(proc.config) as unknown[];
    next = JSON.parse(config) as unknown[];
  } catch {
    return false;
  }
  const rest = (c: unknown[]) => JSON.stringify(c.filter((_, i) => !SWITCHABLE.includes(i)));
  if (from.length !== next.length || rest(from) !== rest(next)) return false;
  const requests: Json[] = [];
  if (from[1] !== next[1]) requests.push({ subtype: "set_model", model: to.model });
  if (from[2] !== next[2]) requests.push({ subtype: "set_permission_mode", mode: to.permissionMode ?? "default" });
  if (from[3] !== next[3]) requests.push({ subtype: "apply_flag_settings", settings: { effortLevel: to.effort } });
  if (from[12] !== next[12]) requests.push({ subtype: "apply_flag_settings", settings: { ultracode: to.ultracode } });
  if (from[FULL_CONTEXT_FIELD] !== next[FULL_CONTEXT_FIELD]) {
    requests.push({ subtype: "apply_flag_settings", settings: { autoCompactWindow: to.fullContext ? FULL_CONTEXT_TOKENS : null } });
  }
  const differs = (i: number) => JSON.stringify(from[i]) !== JSON.stringify(next[i]);
  if (differs(SERVERS_FIELD)) {
    const servers = Object.fromEntries((next[SERVERS_FIELD] as string[]).map((name) => [name, { type: "sdk", name }]));
    requests.push({ subtype: "mcp_set_servers", servers });
  }
  if (differs(DIRS_FIELD)) requests.push({ subtype: "apply_flag_settings", settings: { permissions: { additionalDirectories: next[DIRS_FIELD] } } });
  for (const request of requests) {
    const response = await controlRequest(proc, request);
    if (response?.subtype !== "success") return false;
  }
  return true;
}

// args.rs drops an appended prompt longer than this (MAX_APPEND_PROMPT), so NYXS.md gets what's left.
const APPEND_PROMPT_LIMIT = 64 * 1024;
// On another Windows PC the prompt goes on PowerShell's command line, which ends at 32767 characters.
const REMOTE_WINDOWS_PROMPT_LIMIT = 26 * 1024;
const PROJECT_CUT_NOTE =
  "\n\n[The project instructions stop here: the rest didn't fit. Read NYXS.md, NYXS.local.md and .nyxs/rules/ in the project for all of them.]";

/** The start of `bytes` that fits in `max`, ending at a line. */
function cutAtLine(bytes: Uint8Array, max: number): string {
  const cut = new TextDecoder().decode(bytes.subarray(0, max));
  const line = cut.lastIndexOf("\n");
  return (line > 0 ? cut.slice(0, line) : cut.replace(/\uFFFD+$/, "")).trimEnd();
}

/** Nyxs' prompt for Claude Code with the project's instructions after it, cut at a line when they don't fit. */
export function appendPromptFor(fixed: string, memory: string, limit = APPEND_PROMPT_LIMIT): string {
  const utf8 = new TextEncoder();
  // A prompt over the limit would be dropped whole: what fits of it goes instead.
  const own = utf8.encode(fixed);
  if (own.length > limit) return cutAtLine(own, limit);
  if (!memory.trim()) return fixed;
  const head = `${fixed}\n\n`;
  const section = utf8.encode(projectInstructionsSection(memory));
  const room = limit - utf8.encode(head).length;
  if (section.length <= room) return head + new TextDecoder().decode(section);
  const budget = room - utf8.encode(PROJECT_CUT_NOTE).length;
  if (budget <= 0) return fixed;
  return head + cutAtLine(section, budget) + PROJECT_CUT_NOTE;
}

/** A stand-in for a process's environment that tells a changed one apart without keeping its
 *  values. */
function envFingerprint(env: Record<string, string>): string {
  return fingerprint(JSON.stringify(Object.entries(env).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))));
}

/** A short stand-in for a long text (FNV-1a). */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

const COMPACT_TIMEOUT_MS = 10 * 60_000;

/**
 * Compacts a chat's Claude Code session with Claude Code's own /compact. The CLI keeps
 * the conversation and every turn resumes it, so a summary kept on Nyxs' side would never
 * shrink what the model sees. Returns the context the session holds afterwards.
 */
export async function compactClaudeCodeSession(
  o: Pick<ClaudeCodeTurn, "model" | "workspace" | "planMode" | "effort" | "signal" | "chatKey">,
  sessionId: string,
  /** What the user asked the summary to keep (`/compact <focus>`). */
  focus?: string,
): Promise<ContextBreakdown | null> {
  const timeout = AbortSignal.timeout(COMPACT_TIMEOUT_MS);
  const t: ClaudeCodeTurn = {
    ...o,
    history: [],
    onChunk: () => undefined,
    signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout,
  };
  const proc = await acquireProcess(t, sessionId);
  const outcome = await runTurn(t, proc, [{ type: "text", text: focus?.trim() ? `/compact ${focus.trim()}` : "/compact" }], sessionId);
  if (outcome.resumeMissing) throw new Error("Claude Code ya no tiene esta sesión, así que no hay nada que compactar.");
  return fetchClaudeCodeContext(proc.sessionId ?? sessionId);
}
