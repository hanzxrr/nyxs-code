import type { Chat } from "@/lib/chatStore";
import { removeSessionWorktree } from "@/lib/worktree";

/**
 * Takes away the worktrees of sessions being deleted: once a session is gone no cleanup can find
 * its worktree again. Never forced, so one with uncommitted work stays where it is; branches stay
 * too. Returns the worktrees kept, for the caller to tell the user.
 */
export async function removeDeletedSessionsWorktrees(
  sessions: { workspace?: string | null; worktree?: Chat["worktree"] }[],
  remove: (workspace: string, path: string) => Promise<void> = (ws, p) => removeSessionWorktree(ws, p, false),
): Promise<string[]> {
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const s of sessions) {
    const path = s.worktree?.path;
    if (!path || !s.workspace || seen.has(path)) continue;
    seen.add(path);
    try {
      await remove(s.workspace, path);
    } catch {
      kept.push(path);
    }
  }
  return kept;
}
