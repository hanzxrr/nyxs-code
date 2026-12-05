import type { ChatMessage } from "@/components/Message";
import { projectRoleOf } from "./projectDirectory";
import { projectById, projectFolder, projectsSnapshot } from "./projectStore";

// A paused project (Settings › Advanced) starts no turn in any of its sessions until it is
// resumed. Every turn of the app starts in runAssistantTurn, which checks here; a cloud thread's
// turn starts in its cloud route, and a routine in the project's folder in App's runRoutine.

/** The project of the session, when it is paused. `projectId`: the chat's own, when known. */
export function pausedProjectOf(chatId: string, projectId?: string | null) {
  const project = projectById(projectId ?? projectRoleOf(chatId)?.projectId);
  return project?.paused ? project : undefined;
}

/** A routine set to run in a paused project's folder. */
export function routinePaused(workspace: string | null | undefined): boolean {
  if (!workspace) return false;
  const norm = (p: string) => p.replace(/[\\/]+$/, "").toLowerCase();
  return projectsSnapshot().some((p) => p.paused && projectFolder(p) && norm(projectFolder(p)!) === norm(workspace));
}

/** The chat's line saying the project is paused. Empty text: the model never reads it. */
export function pausedNotice(): ChatMessage {
  return { id: crypto.randomUUID(), role: "assistant", content: "", createdAt: Date.now(), notice: { kind: "paused", items: [] } };
}

/** The messages with the paused line after them, once: a second turn refused in a row doesn't
 *  add another. */
export function withPausedNotice(messages: ChatMessage[]): ChatMessage[] {
  return messages.at(-1)?.notice?.kind === "paused" ? messages : [...messages, pausedNotice()];
}
