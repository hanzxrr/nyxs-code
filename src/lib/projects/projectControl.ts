import { endAcpChat } from "@/lib/acpProcesses";
import { endClaudeCodeChat } from "@/lib/claudeCodeProcesses";
import { projectEntry } from "./projectDirectory";
import { projectHost } from "./projectHost";
import type { Project } from "./types";

// The project settings' actions that take effect at once (Advanced): pause, resume and restart
// the coordinator. Saving the project goes through the caller's `save` (useProjects).

/** The project's sessions: its coordinator and its threads. */
export function projectSessionIds(project: Project): string[] {
  return [project.coordinatorChatId, ...(projectEntry(project.id)?.threads.map((t) => t.id) ?? [])];
}

/** Ends the session's kept-alive agent process (Claude Code's, or an ACP agent's like Grok's),
 *  keeping its conversation: the next turn starts a new process that resumes it. One in the
 *  middle of a turn ends when that turn does. */
export function closeSessionAgent(chatId: string): void {
  endClaudeCodeChat(chatId);
  endAcpChat(chatId);
}

/** Pauses the project: saved first, so nothing starts again, then every running turn of its
 *  sessions stops (a cloud thread's too) and their agents' processes end, so none wakes itself. */
export async function pauseProject(project: Project, save: (p: Project) => Promise<unknown>): Promise<void> {
  await save({ ...project, paused: true });
  const host = projectHost();
  for (const id of projectSessionIds(project)) {
    host?.abortTurn?.(id);
    closeSessionAgent(id);
  }
  const cloudWorking = projectEntry(project.id)?.threads.filter((t) => t.location?.kind === "cloud" && t.group === "working") ?? [];
  await Promise.all(cloudWorking.map((t) => host?.stopThread(t.id).catch(() => false)));
}

export async function resumeProject(project: Project, save: (p: Project) => Promise<unknown>): Promise<void> {
  const { paused: _paused, ...rest } = project;
  await save(rest);
}

const RESTART_WAIT_MS = 5_000;

/** "Restart the coordinator": its turn stops, if one runs, and its agent's process ends, so the
 *  next message starts a fresh one on the same conversation. For a model Nyxs runs itself,
 *  stopping the turn is all there is. Resolves once the turn has stopped (or after 5 s). */
export async function restartCoordinator(project: Project): Promise<void> {
  const id = project.coordinatorChatId;
  projectHost()?.abortTurn?.(id);
  closeSessionAgent(id);
  const started = Date.now();
  while (projectEntry(project.id)?.coordinator.streaming && Date.now() - started < RESTART_WAIT_MS) {
    await new Promise((r) => setTimeout(r, 100));
  }
}
