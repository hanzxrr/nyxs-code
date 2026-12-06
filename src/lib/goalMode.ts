import { useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import type { ChatMessage } from "@/components/Message";
import type { AssistantTurn } from "@/lib/assistantTurn";
import type { ChatHistory } from "@/lib/chatHistory";
import type { Chat } from "@/lib/chatStore";
import { claudePlanRefused } from "@/lib/claudeCode";
import { getClaudeCodeTasks, isSubagentTask } from "@/lib/claudeCodeTasks";
import {
  GOAL_CHECKIN_MS,
  GOAL_JUDGE_SYSTEM,
  MAX_GOAL_INTERRUPTIONS,
  MAX_GOAL_TURNS,
  MAX_IDLE_CHECKINS,
  checkinDelay,
  goalCheckin,
  goalContinue,
  goalInterrupted,
  goalJudgePrompt,
  goalKickoff,
  goalTokens,
  goalTranscript,
  goalWorkGone,
  newGoal,
  parseVerdict,
  type BackgroundJob,
  type ChatGoal,
  type GoalNotice,
} from "@/lib/goal";
import { getLanguage, LANGUAGES } from "@/lib/i18n";
import { getModel } from "@/lib/models";
import { hasKey, type Settings } from "@/lib/settings";
import { notifyTurnDone } from "@/lib/notify";

const uid = () => Math.random().toString(36).slice(2, 11);

/** How a turn ended, for the goal: only a finished one is checked. */
export type TurnOutcome = "done" | "stopped" | "error";

/** Why a turn failed, for the goal: some failures send the agent on, others pause it. */
export interface TurnFailure {
  /** The error the chat shows. */
  message: string;
  /** The plan's usage limit stopped it. */
  usageLimit: boolean;
}

// Failures a new turn can get past, as the ones Claude Code's goal re-prompts after (a request
// that failed on the way, the output limit, an image that couldn't be sent); others (a sign-in, a
// refused request) pause the goal.
const RECOVERABLE = /overload|\b5\d\d\b|unexpected|inesperad|stream|ECONNRESET|socket|network|red\b|fetch failed|timed? ?out|timeout|tiempo de espera|terminó|ended without|max[_ ]?tokens|output limit|límite de salida|image|imagen/i;
const UNRECOVERABLE = /api key|clave|sesión iniciada|sign(ed)? in|log ?in|unauthori[sz]ed|\b40[13]\b|forbidden|invalid_request|\b400\b/i;

/** The failure as the agent and the chat read it: its first line, without the chat's prefix. */
export function failureCause(message: string): string {
  return message.replace(/^⚠️\s*(Error:\s*)?/, "").split("\n")[0].trim().slice(0, 200);
}

export function isRecoverableFailure(message: string): boolean {
  return RECOVERABLE.test(message) && !UNRECOVERABLE.test(message);
}

export type Verdict = { met: boolean; impossible?: boolean; reason: string };

/** What the goal loop reads and changes in the app; built when a turn ends. */
export interface GoalEnv {
  settings: Settings;
  effectiveModel: string;
  workspace: string | null;
  liveChat: (chatId: string) => Chat | undefined;
  setChats: Dispatch<SetStateAction<Chat[]>>;
  /** A turn already runs in the chat (the user sent another message, a background task woke it). */
  turnRunning: (chatId: string) => boolean;
  /** The user queued messages for the chat: they go next, not the goal. */
  queued: (chatId: string) => boolean;
  buildChatHistory: (chatId: string) => Promise<Pick<ChatHistory, "history" | "compaction">>;
  streamTurn: (turn: AssistantTurn) => Promise<void>;
  /** Asks whether the goal is met; null when it couldn't be checked. Tests pass their own. */
  judge?: (goal: string, messages: ChatMessage[], modelId: string) => Promise<Verdict | null>;
  /** Background work the chat's agent started and that still runs (its sub-agents and
   *  commands); Claude Code's tasks when not given. */
  backgroundJobs?: (chatId: string) => BackgroundJob[];
  /** How long the check waits before its first check-in; tests pass a short one. */
  checkinMs?: number;
  /** How long before a turn that ended early is sent on (it doubles each time); tests pass a short one. */
  repromptMs?: number;
  /** Tells the user the goal's work is done (met, failed, paused): the turns between don't.
   *  notifyTurnDone when not given. */
  notifyDone?: (chatId: string) => void;
}

// The chats whose goal is being checked right now, for the card's "Checking…".
const checking = new Set<string>();
const listeners = new Set<() => void>();
function setChecking(chatId: string, on: boolean): void {
  if (on) checking.add(chatId);
  else checking.delete(chatId);
  listeners.forEach((l) => l());
}
export function useGoalChecking(chatId: string): boolean {
  // The value itself as the snapshot: the React Compiler would keep a getter's first answer.
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => checking.has(chatId),
  );
}

// `/goal` in a new session: the chat doesn't exist yet when the command runs, so the goal waits
// here for the chat its kickoff message creates (sendMessage takes it).
let pending: { goal: ChatGoal; message: string; at: number } | null = null;
export function setPendingGoal(text: string): string {
  const message = goalKickoff(text.trim());
  // A new session: its output tokens start at nothing.
  pending = { goal: newGoal(text, Date.now(), 0), message, at: Date.now() };
  return message;
}
/** The goal for a new chat started by this message, if `/goal` just sent it. */
export function takePendingGoal(message: string): ChatGoal | undefined {
  const p = pending;
  pending = null;
  return p && p.message === message && Date.now() - p.at < 30_000 ? p.goal : undefined;
}

const languageName = () => LANGUAGES.find((l) => l.code === getLanguage())?.label.replace(/\s*\(.*\)$/, "") ?? "English";

/** The check: the chat's own model (an API's, Claude Code or another agent CLI), at low effort,
 *  reads the goal and the end of the chat. */
export async function judgeGoal(goal: string, messages: ChatMessage[], modelId: string, settings: Settings): Promise<Verdict | null> {
  const model = getModel(modelId, settings);
  if (!model) return null;
  // With the plan out of room Claude Code can't answer; the goal pauses instead.
  if (model.provider === "claude-code" && claudePlanRefused()) return null;
  const prompt = `${GOAL_JUDGE_SYSTEM}

${goalJudgePrompt(goal, goalTranscript(messages), languageName())}`;
  try {
    // Loaded when a check runs: the model clients are heavy, and the loop's other parts don't need them.
    const { askModelOnce } = await import("@/lib/ai");
    return parseVerdict(await askModelOnce(modelId, settings, prompt, { effort: "low" }));
  } catch {
    return null;
  }
}

function patchGoal(env: GoalEnv, chatId: string, patch: Partial<ChatGoal>): void {
  env.setChats((prev) => prev.map((c) => (c.id === chatId && c.goal ? { ...c, goal: { ...c.goal, ...patch } } : c)));
}

function goalNotice(goal: GoalNotice, content = ""): ChatMessage {
  return { id: uid(), role: "user", content, notice: { kind: "goal", items: [], goal }, createdAt: Date.now() };
}

/** The background work a chat's Claude Code session started and that still runs. */
export function claudeCodeJobs(chatId: string): BackgroundJob[] {
  return getClaudeCodeTasks()
    .filter((t) => t.chatKey === chatId && t.status === "running" && !t.foreground)
    .map((t) => ({ id: t.id, kind: isSubagentTask(t) ? "agent" : "shell", label: t.title || t.command }));
}

const counts = (jobs: BackgroundJob[]) => ({ agents: jobs.filter((j) => j.kind === "agent").length, shells: jobs.filter((j) => j.kind === "shell").length });

/** Time and tokens since the goal was set, for its notices. */
function progress(goal: ChatGoal, chat: Chat | undefined, now = Date.now()): Pick<GoalNotice, "durationMs" | "tokens"> {
  const tokens = goalTokens(goal, chat?.usageTotals?.output);
  return { durationMs: Math.max(0, now - goal.setAt), ...(tokens !== undefined ? { tokens } : {}) };
}

function addNotice(env: GoalEnv, chatId: string, notice: ChatMessage): void {
  env.setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, messages: [...c.messages, notice] } : c)));
}

/** Gives the agent a turn for the goal, with `content` behind its notice. */
async function goalTurn(chatId: string, env: GoalEnv, modelId: string, notice: ChatMessage, content: string): Promise<boolean> {
  const chat = env.liveChat(chatId);
  const model = getModel(modelId, env.settings);
  if (!chat || !model || !hasKey(env.settings, model.provider)) return false;
  const { history, compaction } = await env.buildChatHistory(chatId);
  addNotice(env, chatId, notice);
  history.push({ role: "user", content });
  await env.streamTurn({
    chatId,
    modelId,
    history,
    thinking: false,
    workspace: chat.worktree?.path ?? chat.workspace ?? env.workspace,
    sessionWorkspace: chat.workspace ?? env.workspace,
    snapshotId: notice.id,
    compaction,
  });
  return true;
}

const modelOf = (chat: Chat, env: GoalEnv) => (chat.model && getModel(chat.model, env.settings) ? chat.model : env.effectiveModel);

// The check-in each waiting goal has scheduled, by chat.
const checkinTimers = new Map<string, ReturnType<typeof setTimeout>>();
function cancelCheckin(chatId: string): void {
  const t = checkinTimers.get(chatId);
  if (t) clearTimeout(t);
  checkinTimers.delete(chatId);
}
function scheduleCheckin(chatId: string, env: GoalEnv, delay: number): void {
  cancelCheckin(chatId);
  checkinTimers.set(chatId, setTimeout(() => void checkIn(chatId, env), Math.max(0, delay)));
}

/** A check-in comes due while the goal waits for background work: the agent is asked to look at
 *  what still runs, or told to go on when it's gone. */
async function checkIn(chatId: string, env: GoalEnv): Promise<void> {
  checkinTimers.delete(chatId);
  const chat = env.liveChat(chatId);
  const goal = chat?.goal;
  if (!chat || !goal?.waiting || goal.status !== "active") return;
  // The user, or a finished task waking the chat, goes first; the turn's end looks again.
  if (env.turnRunning(chatId) || env.queued(chatId)) {
    scheduleCheckin(chatId, env, 60_000);
    return;
  }
  const now = Date.now();
  const waitedMs = now - goal.waiting.since;
  const jobs = (env.backgroundJobs ?? claudeCodeJobs)(chatId);
  const modelId = modelOf(chat, env);
  if (!jobs.length) {
    patchGoal(env, chatId, { waiting: undefined, checkins: undefined });
    const content = goalWorkGone(goal.text, waitedMs);
    await goalTurn(chatId, env, modelId, goalNotice({ state: "resumed", turns: goal.turns, waitedMs, ...progress(goal, chat, now) }, content), content);
    return;
  }
  const idle = (goal.idleCheckins ?? 0) + 1;
  const last = idle >= MAX_IDLE_CHECKINS;
  patchGoal(env, chatId, {
    waiting: { ...counts(jobs), since: now },
    checkins: (goal.checkins ?? 0) + 1,
    idleCheckins: idle,
    lastCheckinAt: now,
  });
  const content = goalCheckin(goal.text, waitedMs, jobs, last);
  await goalTurn(chatId, env, modelId, goalNotice({ state: "checkin", turns: goal.turns, waitedMs, last, ...counts(jobs), ...progress(goal, chat, now) }, content), content);
}

const REPROMPT_MS = 3000;
const repromptTimers = new Map<string, ReturnType<typeof setTimeout>>();
function cancelReprompt(chatId: string): void {
  const t = repromptTimers.get(chatId);
  if (t) clearTimeout(t);
  repromptTimers.delete(chatId);
}

const notifyDone = (env: GoalEnv, chatId: string) => (env.notifyDone ?? ((id) => void notifyTurnDone(id)))(chatId);

/** A turn ended before the goal could be checked (a recoverable failure, a check that couldn't
 *  run): the agent is sent on after a moment, as Claude Code does, up to MAX_GOAL_INTERRUPTIONS
 *  in a row; true when it will be. `cause` is what the chat and the agent read. */
function reprompt(chatId: string, env: GoalEnv, goal: ChatGoal, cause: string, agentCause = cause): boolean {
  const n = (goal.interruptions ?? 0) + 1;
  if (n > MAX_GOAL_INTERRUPTIONS) return false;
  patchGoal(env, chatId, { interruptions: n, status: "active", pausedBy: undefined });
  cancelReprompt(chatId);
  repromptTimers.set(
    chatId,
    setTimeout(() => {
      repromptTimers.delete(chatId);
      const chat = env.liveChat(chatId);
      const now = chat?.goal;
      // The user wrote meanwhile, or the goal changed: their turn's end looks at it again.
      if (!chat || !now || now.setAt !== goal.setAt || now.status !== "active" || env.turnRunning(chatId) || env.queued(chatId)) return;
      const content = goalInterrupted(now.text, agentCause);
      void goalTurn(chatId, env, modelOf(chat, env), goalNotice({ state: "retry", turns: now.turns, cause, ...progress(now, chat) }, content), content);
    }, (env.repromptMs ?? REPROMPT_MS) * 2 ** (n - 1)),
  );
  return true;
}

/** After every turn of a chat with a goal: a stopped or failed turn pauses it; while background
 *  work the agent started still runs the check waits for it (checking in now and then, as Claude
 *  Code does); otherwise a finished turn is checked, and while the goal isn't met (and the user
 *  isn't already sending something) the agent gets another turn, up to MAX_GOAL_TURNS. */
export async function goalTurnEnded(chatId: string, outcome: TurnOutcome, env: GoalEnv, failure?: TurnFailure): Promise<void> {
  const chat = env.liveChat(chatId);
  const goal = chat?.goal;
  if (!chat || !goal || goal.status === "met" || goal.status === "failed" || checking.has(chatId)) return;
  cancelCheckin(chatId);
  cancelReprompt(chatId);
  if (outcome === "stopped") {
    if (goal.status === "active") patchGoal(env, chatId, { status: "paused", pausedBy: "user", waiting: undefined });
    return;
  }
  if (outcome === "error") {
    if (goal.status !== "active") return;
    const message = failure?.message ?? "";
    // A failure a new turn can get past sends the agent on; the usage limit and the rest pause it.
    if (!failure?.usageLimit && isRecoverableFailure(message) && reprompt(chatId, env, goal, failureCause(message))) return;
    const pausedBy = failure?.usageLimit ? "usage" : "error";
    patchGoal(env, chatId, { status: "paused", pausedBy, waiting: undefined, interruptions: undefined });
    addNotice(env, chatId, goalNotice({ state: "paused", pausedBy, turns: goal.turns, ...progress(goal, chat) }));
    return;
  }
  // A message the user wrote since the last check-in lets the idle check-ins start over.
  let lastUser: ChatMessage | undefined;
  for (let i = chat.messages.length - 1; i >= 0 && !lastUser; i--) {
    const m = chat.messages[i];
    if (m.role === "user" && !m.notice) lastUser = m;
  }
  if (goal.idleCheckins && (lastUser?.createdAt ?? 0) > (goal.lastCheckinAt ?? 0)) patchGoal(env, chatId, { idleCheckins: undefined });

  // Background work (sub-agents, commands) wakes the chat when it ends. Checking now found the
  // goal unmet and pushed the agent on, turn after turn, only for it to say it was waiting: the
  // check waits, as Claude Code's does, and checks in with the agent if the wait grows long.
  const jobs = (env.backgroundJobs ?? claudeCodeJobs)(chatId);
  if (jobs.length) {
    const now = Date.now();
    const since = goal.waiting?.since ?? now;
    patchGoal(env, chatId, { status: "active", pausedBy: undefined, waiting: { ...counts(jobs), since } });
    if (!goal.waiting) {
      addNotice(env, chatId, goalNotice({ state: "waiting", turns: goal.turns, ...counts(jobs), ...progress(goal, chat, now) }));
      // Sub-agents end and wake the chat; a command left running (a dev server) may not, so the
      // user hears the turn ended.
      if (!counts(jobs).agents) notifyDone(env, chatId);
    }
    const idle = lastUser && (lastUser.createdAt ?? 0) > (goal.lastCheckinAt ?? 0) ? 0 : (goal.idleCheckins ?? 0);
    if (idle < MAX_IDLE_CHECKINS) scheduleCheckin(chatId, env, since + checkinDelay(goal.checkins ?? 0, env.checkinMs ?? GOAL_CHECKIN_MS) - now);
    return;
  }
  if (goal.waiting) patchGoal(env, chatId, { waiting: undefined, checkins: undefined });

  const modelId = modelOf(chat, env);
  setChecking(chatId, true);
  let verdict: Verdict | null;
  try {
    verdict = await (env.judge ?? ((g, m, id) => judgeGoal(g, m, id, env.settings)))(goal.text, chat.messages, modelId);
  } finally {
    setChecking(chatId, false);
  }
  // The goal changed or went away while it was checked.
  const now = env.liveChat(chatId);
  if (!now?.goal || now.goal.setAt !== goal.setAt) return;
  const turns = now.goal.turns + 1;
  const done = progress(now.goal, now);
  if (!verdict) {
    // As Claude Code: a check that couldn't run sends the agent on, a few times, then pauses.
    if (reprompt(chatId, env, now.goal, "", "the goal check could not complete")) return;
    patchGoal(env, chatId, { status: "paused", pausedBy: "unchecked", interruptions: undefined });
    addNotice(env, chatId, goalNotice({ state: "paused", pausedBy: "unchecked", turns: now.goal.turns, ...done }));
    notifyDone(env, chatId);
    return;
  }
  if (verdict.met) {
    patchGoal(env, chatId, { turns, status: "met", lastReason: verdict.reason, metAt: Date.now(), pausedBy: undefined, interruptions: undefined });
    addNotice(env, chatId, goalNotice({ state: "met", turns, reason: verdict.reason, ...done }));
    notifyDone(env, chatId);
    return;
  }
  if (verdict.impossible) {
    patchGoal(env, chatId, { turns, status: "failed", lastReason: verdict.reason, failedAt: Date.now(), pausedBy: undefined, interruptions: undefined });
    addNotice(env, chatId, goalNotice({ state: "failed", turns, reason: verdict.reason, ...done }));
    notifyDone(env, chatId);
    return;
  }
  if (turns >= MAX_GOAL_TURNS) {
    patchGoal(env, chatId, { turns, status: "paused", pausedBy: "limit", lastReason: verdict.reason, interruptions: undefined });
    addNotice(env, chatId, goalNotice({ state: "limit", turns, reason: verdict.reason, ...done }));
    notifyDone(env, chatId);
    return;
  }
  patchGoal(env, chatId, { turns, status: "active", pausedBy: undefined, lastReason: verdict.reason, interruptions: undefined });
  // What the user sends next goes first; its turn's end checks the goal again.
  if (env.turnRunning(chatId) || env.queued(chatId)) return;
  const content = goalContinue(goal.text, verdict.reason);
  await goalTurn(chatId, env, modelId, goalNotice({ state: "notMet", turns, reason: verdict.reason, ...done }, content), content);
}
