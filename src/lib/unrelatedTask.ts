import { settingsSnapshotFor } from "@/lib/settingsRuntime";

/**
 * Settings › Nyxs Code › "When you ask for an unrelated task": what the agent does when the user
 * asks a session for something apart from the work it is doing. Kept in settings.json as
 * `sessions.unrelatedTask`; every engine gets the same rule (systemPrompt.ts, claudeCode.ts,
 * cliGuide.ts).
 * - "ask": offer to do it here or in a new session, and wait for the answer.
 * - "here": do it in this session.
 * - "newSession": start a new session for it and carry on with this one's work.
 */
export type UnrelatedTaskPolicy = "ask" | "here" | "newSession";

export const UNRELATED_TASK_POLICIES: readonly UnrelatedTaskPolicy[] = ["ask", "here", "newSession"];

const isPolicy = (v: unknown): v is UnrelatedTaskPolicy => UNRELATED_TASK_POLICIES.includes(v as UnrelatedTaskPolicy);

/** The policy for the sessions of `ws`; "ask" unless another valid value is set. */
export function unrelatedTaskPolicy(ws: string | null | undefined): UnrelatedTaskPolicy {
  const v = (settingsSnapshotFor(ws).merged as { sessions?: { unrelatedTask?: unknown } }).sessions?.unrelatedTask;
  return isPolicy(v) ? v : "ask";
}

/** The tools the rule names, as the engine calls them. */
export interface UnrelatedTaskTools {
  createSession: string;
  proposeTask: string;
}

const WHAT_IS_UNRELATED =
  "Unrelated means a different feature, bug or topic from the one this session is working on. A follow-up, fix, refinement or question about the current work is not unrelated, nor is the first request of a new session, nor anything when the session has no work of its own yet.";

/** The rule for the system prompt, with the engine's tool names. */
export function unrelatedTaskPrompt(policy: UnrelatedTaskPolicy, tools: UnrelatedTaskTools): string {
  const head = "# Unrelated requests";
  if (policy === "here") {
    return `${head}
When the user asks for something unrelated to the work this session is doing, do it here, in this session, like any other request: don't offer a new session for it and don't propose it as a task. ${WHAT_IS_UNRELATED} When the user asks for a new session themselves, still create it.`;
  }
  if (policy === "newSession") {
    return `${head}
When the user asks for something unrelated to the work this session is doing, don't do it here: start a new session for it with ${tools.createSession} straight away, without asking, with a first message that holds everything the task needs (it can't see this conversation). Tell the user in one line that it's running in that session, then carry on with this session's work as the session rules say. ${WHAT_IS_UNRELATED} If the user says to do it here, do it here.`;
  }
  return `${head}
When the user asks for something unrelated to the work this session is doing, don't start it yet: ask whether to do it here or in a new session. Offer it with ${tools.proposeTask} (its card has "New session" and "Do it here"), or ask in one short line; then don't work on it until they answer, and carry on with this session's own work if any is left. ${WHAT_IS_UNRELATED} If the user already said where ("do it here", "in a new session"), follow that without asking.`;
}
