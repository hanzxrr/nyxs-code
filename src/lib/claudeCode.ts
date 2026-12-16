import type { ModelMessage } from "ai";
import { endAcpChat } from "./acpProcesses";
import { projectInstructionsSection } from "./systemPrompt";
import { claudeCodeSessionOf } from "./claudeCodeUsage";
import { endClaudeCodeChat } from "./claudeCodeProcesses";
import { forgetSessionHead } from "./claudeCodeHeads";
import type { ClaudeCodeTurn } from "./claudeCodeStream";
import type { ContextBreakdown } from "./claudeCodeUsage";

// Claude Code in Nyxs, one place to import it from. The integration lives in claudeCodeModels
// (models, effort), claudeCodeUsage (context, plan limits), claudeCodeCli (install, updates,
// login), claudeCodeProcesses (the live CLI processes), claudeCodeText (pure message helpers) and
// claudeCodeTurn (a turn: its process, prompt and stream). This module re-exports their public API.
// It is light on purpose: the app's start imports it from a dozen places, and a turn's code
// (claudeCodeTurn and what it brings) loads only when the first turn, prewarm or compaction needs it.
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

export class ClaudeCodeAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeCodeAuthError";
  }
}

export type { ClaudeCodeTurn } from "./claudeCodeStream";

// args.rs drops an appended prompt longer than this (MAX_APPEND_PROMPT), so NYXS.md gets what's left.
const APPEND_PROMPT_LIMIT = 64 * 1024;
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

type Turn = typeof import("./claudeCodeTurn");
let turn: Turn | null = null;
function loadTurn(): Promise<Turn> {
  return import("./claudeCodeTurn").then((m) => (turn = m));
}

/** One Claude Code turn (claudeCodeTurn.ts). */
export async function streamClaudeCode(t: ClaudeCodeTurn): Promise<string> {
  return (turn ?? (await loadTurn())).streamClaudeCode(t);
}

/** Compacts a chat's Claude Code session with its own /compact (claudeCodeTurn.ts). */
export async function compactClaudeCodeSession(
  o: Pick<ClaudeCodeTurn, "model" | "workspace" | "planMode" | "effort" | "signal" | "chatKey">,
  sessionId: string,
  focus?: string,
): Promise<ContextBreakdown | null> {
  return (turn ?? (await loadTurn())).compactClaudeCodeSession(o, sessionId, focus);
}

/** Lets the processes of the CLI's previous account go (claudeCodeTurn.ts). */
export function leaveClaudeCodeAccount(): void {
  if (turn) turn.leaveClaudeCodeAccount();
  else void loadTurn().then((m) => m.leaveClaudeCodeAccount());
}

/** Starts the process a chat's next turn will take (claudeCodeTurn.ts). */
export function prewarmClaudeCode(t: Pick<ClaudeCodeTurn, "model" | "history" | "workspace" | "planMode" | "effort" | "chatKey">): void {
  if (turn) turn.prewarmClaudeCode(t);
  else void loadTurn().then((m) => m.prewarmClaudeCode(t));
}

/** Starts the process a new session's first turn will take (claudeCodeTurn.ts). */
export function prewarmNewClaudeCodeSession(t: Pick<ClaudeCodeTurn, "model" | "workspace" | "planMode" | "effort" | "chatKey">): void {
  if (turn) turn.prewarmNewClaudeCodeSession(t);
  else void loadTurn().then((m) => m.prewarmNewClaudeCodeSession(t));
}
