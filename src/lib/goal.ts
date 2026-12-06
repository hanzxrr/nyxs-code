import type { ChatMessage } from "@/components/Message";
import { stripToolMarkers } from "@/lib/chatMessages";

/** A goal set with `/goal`: after every turn a check reads how it went, and the agent gets another
 *  turn until the goal is met (like Claude's goal). */
export interface ChatGoal {
  text: string;
  setAt: number;
  /** Turns checked against the goal so far. */
  turns: number;
  /** active: keeps going after each turn; paused: stopped by the user, an error or the turn
   *  limit (a message from the user picks it up again); met: done; failed: the check found it
   *  can't be met at all. */
  status: "active" | "paused" | "met" | "failed";
  /** Why it paused, when it did: the user stopped it, a turn failed, the turn limit, the check
   *  couldn't run, the plan's usage limit. */
  pausedBy?: "user" | "error" | "limit" | "unchecked" | "usage";
  /** Turns in a row that ended before the goal could be checked and were sent on again. */
  interruptions?: number;
  /** What the latest check said. */
  lastReason?: string;
  metAt?: number;
  /** When it ended as failed. */
  failedAt?: number;
  /** While the check waits for background work (sub-agents, commands) the agent started, as
   *  Claude Code defers its goal evaluation: what runs, and since when it has waited without a
   *  check-in. */
  waiting?: { agents: number; shells: number; since: number };
  /** Check-ins sent while waiting: each one waits twice as long as the last (up to 4×). */
  checkins?: number;
  /** Check-ins that woke an idle session since the user last wrote: after MAX_IDLE_CHECKINS the
   *  session waits for the user. */
  idleCheckins?: number;
  /** When the last check-in was sent. */
  lastCheckinAt?: number;
  /** The session's output tokens when the goal was set: the goal's own are the ones since. */
  outputAtStart?: number;
}

/** Background work the agent of a chat started and that is still running. */
export interface BackgroundJob {
  id: string;
  kind: "agent" | "shell";
  label: string;
}

/** How long the check waits for background work before it checks in with the agent (Claude
 *  Code's CLAUDE_CODE_GOAL_CHECKIN_MINUTES default), and how far that doubles. */
export const GOAL_CHECKIN_MS = 30 * 60 * 1000;
const MAX_CHECKIN_DOUBLINGS = 2;
/** Check-ins that wake an idle session before it waits for the user. */
export const MAX_IDLE_CHECKINS = 3;

export function checkinDelay(checkins: number, base = GOAL_CHECKIN_MS): number {
  return base * 2 ** Math.min(checkins, MAX_CHECKIN_DOUBLINGS);
}

/** What a goal notice in the chat shows. */
export interface GoalNotice {
  /** waiting: the check waits for background work; checkin: it waited long and asks the agent
   *  to look at that work; resumed: the work is gone and the agent goes on; retry: a turn ended
   *  before the check and the agent goes on; notMet: the agent goes on; met; failed: it can't be
   *  met; limit: paused after the turn limit; paused: paused by an error, a check that couldn't
   *  run or the usage limit. */
  state: "waiting" | "checkin" | "resumed" | "retry" | "notMet" | "met" | "failed" | "limit" | "paused";
  turns: number;
  reason?: string;
  /** Since the goal was set, when the notice was added. */
  durationMs?: number;
  /** Output tokens since the goal was set. */
  tokens?: number;
  /** waiting, checkin: the sub-agents and commands still running. */
  agents?: number;
  shells?: number;
  /** checkin, resumed: how long the check had waited. */
  waitedMs?: number;
  /** checkin: the last one before the session waits for the user. */
  last?: boolean;
  /** paused: why. */
  pausedBy?: ChatGoal["pausedBy"];
  /** retry: why the last turn ended early. */
  cause?: string;
}

/** Turns the agent takes on its own before it stops and waits for the user. */
export const MAX_GOAL_TURNS = 20;

/** `/goal clear` (and "off", "none", any language's obvious words) takes the goal away. */
export function isClearGoal(args: string): boolean {
  return /^(clear|off|none|stop|borrar|quitar|eliminar|effacer|löschen|cancella|limpar|hapus)$/i.test(args.trim());
}

export function newGoal(text: string, now = Date.now(), outputAtStart?: number): ChatGoal {
  return { text: text.trim(), setAt: now, turns: 0, status: "active", ...(outputAtStart !== undefined ? { outputAtStart } : {}) };
}

/** The goal's output tokens so far, from the session's totals; undefined for a goal set before
 *  they were kept. */
export function goalTokens(goal: ChatGoal, sessionOutput: number | undefined): number | undefined {
  if (goal.outputAtStart === undefined || sessionOutput === undefined) return undefined;
  return Math.max(0, sessionOutput - goal.outputAtStart);
}

/** The first message of a goal: what the agent works on. */
export function goalKickoff(goal: string): string {
  return `<goal>${goal}</goal>
Work toward this goal now. After each of your turns a check reads how far you got, and you get another turn until the goal is met, so keep going step by step and verify it (run the tests, the build, whatever proves it). If it can't be met, say why plainly.
${GOAL_LANGUAGE}`;
}

// These instructions are English but the user wrote only the goal: without this the agent
// answered a Spanish goal in English. The reply-language check reads the <goal> tag too.
const GOAL_LANGUAGE = "Write every reply in the language the goal is written in, not in the language of these instructions.";

/** What the agent reads when a check says the goal isn't met yet. */
export function goalContinue(goal: string, reason: string): string {
  return `<goal-check>The goal isn't met yet: ${reason}</goal-check>
Keep working toward the goal: <goal>${goal}</goal>
Pick up where you left off. If it can't be met, say why plainly instead of trying the same thing again.
${GOAL_LANGUAGE}`;
}

const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));

/** What the agent reads when background work it started has run for a while, as Claude Code's
 *  goal check-in: check on it, then keep waiting or fix it. `last`: the session waits for the user
 *  after this one. */
export function goalCheckin(goal: string, waitedMs: number, jobs: BackgroundJob[], last: boolean): string {
  const list = jobs.map((j) => `- ${j.id} · ${j.kind === "agent" ? "sub-agent" : "command"} · ${j.label.replace(/\s+/g, " ").slice(0, 120)}`).join("\n");
  return `<goal-check>The goal is still active, and its check has waited ${minutes(waitedMs)} min because background work you started is still running:
${list}</goal-check>
Check on their progress (read their output). If they are progressing, say so briefly and keep waiting; if they are stuck or no longer needed, fix or stop them and continue toward the goal: <goal>${goal}</goal>${last ? "\nNyxs won't wake this session for another check-in until the user writes, so say clearly where things stand." : ""}
${GOAL_LANGUAGE}`;
}

/** What the agent reads when the background work the check waited for is gone without waking
 *  the session (it finished or was stopped without reporting back). */
export function goalWorkGone(goal: string, waitedMs: number): string {
  return `<goal-check>The goal's check waited ${minutes(waitedMs)} min for background work, and that work is no longer running (it finished or was stopped without reporting back).</goal-check>
Continue toward the goal: <goal>${goal}</goal>
${GOAL_LANGUAGE}`;
}

/** What the agent reads when its last turn ended before the goal could be checked (a failed
 *  request, a check that couldn't run), as Claude Code's goal re-prompt. */
export function goalInterrupted(goal: string, cause: string): string {
  return `<goal-check>The last turn ended before the goal could be checked: ${cause}.</goal-check>
Continue toward the goal: <goal>${goal}</goal>
${GOAL_LANGUAGE}`;
}

/** Turns in a row that may end early and be sent on again before the goal pauses. */
export const MAX_GOAL_INTERRUPTIONS = 3;

export const GOAL_JUDGE_SYSTEM = `You check whether an AI coding agent has met the user's goal.
You get the goal and the end of the conversation: the agent's latest replies and what its commands printed.
Answer with JSON only, nothing else: {"met": true or false, "impossible": true or false, "reason": "..."}
- met is true only when the conversation shows the goal is done (the tests ran and passed, the build succeeded, the page shows the change). An agent saying it will do it, or that it should work, isn't proof.
- impossible is true only when the conversation shows the goal can't be met at all, whatever the agent tries next (what it asks for doesn't exist, or is forbidden); then met is false and the reason says why. Work still missing, or failing for now, isn't impossible.
- reason: one short sentence, at most 15 words, in the language named below, saying what is still missing or what shows it's done.`;

const MAX_CHARS = 9000;

/** The end of the conversation the check reads: the replies since the user last wrote (the goal's
 *  own turns), with what the tools printed, cut from the start to stay small. */
export function goalTranscript(messages: ChatMessage[]): string {
  let start = messages.length;
  while (start > 0 && !(messages[start - 1].role === "user" && !messages[start - 1].notice)) start--;
  const parts = messages.slice(Math.max(0, start - 1)).map((m) => {
    if (m.role !== "assistant") return `[User]: ${m.content.trim()}`;
    // What the commands printed is the proof (tests passing, a build's errors): its end, per tool.
    const tools = Object.values(m.toolData ?? {}).map((d) => {
      const out = d.output?.trim();
      const tail = out && out.length > 800 ? `…${out.slice(-800)}` : out;
      return tail ? `[${d.name}: ${d.detail}]\n${tail}` : `[${d.name}: ${d.detail}]`;
    });
    return [`[Agent]: ${stripToolMarkers(m.content)}`, ...tools].join("\n");
  });
  const all = parts.join("\n\n");
  return all.length > MAX_CHARS ? `…${all.slice(-MAX_CHARS)}` : all;
}

export function goalJudgePrompt(goal: string, transcript: string, language: string): string {
  return `<goal>${goal}</goal>\n\n<conversation>\n${transcript}\n</conversation>\n\nLanguage for the reason: ${language}.\nYour JSON:`;
}

/** The check's answer, or null when it isn't one. */
export function parseVerdict(raw: string): { met: boolean; impossible?: boolean; reason: string } | null {
  const body = raw.replace(/<think>[\s\S]*?<\/think>/g, "");
  const m = /\{[\s\S]*\}/.exec(body);
  if (!m) return null;
  try {
    const v = JSON.parse(m[0]) as { met?: unknown; impossible?: unknown; reason?: unknown };
    if (typeof v.met !== "boolean") return null;
    const reason = typeof v.reason === "string" ? v.reason.replace(/\s+/g, " ").trim().slice(0, 240) : "";
    return { met: v.met, ...(!v.met && v.impossible === true ? { impossible: true } : {}), reason };
  } catch {
    return null;
  }
}
