import { isProjectHubDir } from "@/lib/projects/projectStore";
import { isRemotePath } from "@/lib/remote";
import { settingsFor } from "@/lib/settingsRuntime";
import { loadRecentWorkspaces } from "@/lib/workspace";
import type { MemorySettings } from "@/lib/memorySettings";

const sameFolder = (a: string, b: string) => a.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase() === b.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();

/** The folders a search in every project looks in: the chat's own first, then the user's recent
 *  ones on this computer, without those whose settings turn off searching their chats. */
export async function searchableProjects(workspace: string): Promise<string[]> {
  const out = [workspace];
  for (const ws of loadRecentWorkspaces()) {
    if (isRemotePath(ws) || isProjectHubDir(ws) || out.some((o) => sameFolder(o, ws))) continue;
    const settings = await settingsFor(ws).catch(() => null);
    // Settings that can't be read might have turned it off.
    if (settings && ((settings.merged as { memory?: MemorySettings }).memory?.searchChats ?? true)) out.push(ws);
  }
  return out;
}
