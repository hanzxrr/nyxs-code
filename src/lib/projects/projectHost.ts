import type { EffortLevel } from "@/lib/effort";
import type { TurnOutcome } from "@/lib/goalMode";
import type { TokenTotals } from "./projectUsage";
import type { ThreadStatus, ThreadWhere } from "./types";

export interface StartThreadRequest {
  title: string;
  instructions: string;
  model?: string;
  effort?: string;
  /** Where it runs; the project's default when unset. */
  where?: ThreadWhere;
}

export type StartThreadOutcome = { id: string; model: string; effort: string; branch?: string; where: ThreadWhere } | { error: string };

/** What the project tools and cards need from the app, which holds the chats. Filled in by
 *  useProjects; the tools (projectTools.ts) and cards use it. */
export interface ProjectHost {
  /** Opens a thread for the coordinator `coordinatorId`, in a worktree of the project folder,
   *  and starts its first turn. */
  startThread(coordinatorId: string, request: StartThreadRequest): Promise<StartThreadOutcome>;
  setThreadStatus(threadId: string, status: ThreadStatus, preview?: string): Promise<boolean>;
  /** Stops a cloud thread's running turn; false for a thread that isn't in the cloud. */
  stopThread(threadId: string): Promise<boolean>;
  /** The thread's `report`: its status, and a card in the coordinator conversation (which runs a
   *  turn on it, except for a progress note). */
  report(threadId: string, text: string, status: ThreadStatus): Promise<"delivered" | "noted" | "no-coordinator">;
  readThread(threadId: string, last: number): Promise<{ title: string; messages: { role: string; content: string }[] } | null>;
  /** The user picked an option of a decision card: marked on the card and sent as their answer. */
  answerDecision(chatId: string, messageId: string, toolId: string, label: string, question: string): void;
  turnEnded(chatId: string, outcome: TurnOutcome): void;
  // The project settings' side (pause, restart, models, usage). Optional: the cloud worker's
  // host (cloudWorker.ts) runs one thread and has none of them.
  /** The session in memory, read from disk when it isn't; false when it can't be. */
  ensureLoaded?(chatId: string): Promise<boolean>;
  /** Stops the session's running turn, as the stop button does. */
  abortTurn?(chatId: string): void;
  /** The model and effort a loaded session runs on; null when it isn't loaded. */
  sessionModel?(chatId: string): { model?: string; effort?: EffortLevel } | null;
  /** Sets them, in the live chat and its saved meta (unset: the app's). */
  setSessionModel?(chatId: string, model: string | undefined, effort: EffortLevel | undefined): Promise<void>;
  /** Puts these threads back on their default model and effort (projectModelDefaults.ts), dropping
   *  the ones set in their own settings; returns how many it changed. */
  resetThreadModels?(threadIds: string[]): Promise<number>;
  /** The session's tokens so far, live or saved; null when nothing is known. */
  sessionUsage?(chatId: string): TokenTotals | null;
}

let host: ProjectHost | null = null;
export const setProjectHost = (h: ProjectHost | null) => {
  host = h;
};
export const projectHost = () => host;

/** A turn ended somewhere: a thread that didn't report counts as done (see ProjectHost.turnEnded). */
export function projectTurnEnded(chatId: string, outcome: TurnOutcome): void {
  host?.turnEnded(chatId, outcome);
}
