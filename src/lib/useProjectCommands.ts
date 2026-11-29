import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@/lib/ipc";
import { loadSkills } from "@/lib/skills";
import { loadCommands, type CommandDef } from "@/lib/commands";
import type { SlashCommand } from "@/lib/slashCommand";
import { MAX_FILE_SUGGESTIONS, type FileMatch } from "@/lib/fileMention";
import { subscribeFsChange } from "@/lib/fsWatch";

/** The files in `root`'s index that match `query`; null when it can't be read. */
async function searchFileIndex(root: string, query: string): Promise<FileMatch[] | null> {
  try {
    return await invoke<FileMatch[]>("file_index_search", { workspace: root, query, limit: MAX_FILE_SUGGESTIONS });
  } catch {
    return null;
  }
}

/** What the open folder adds to the chat box: its skills and `/` commands (reloaded when the
 *  folder changes), and its files for `@` mentions. */
export function useProjectCommands(workspace: string | null) {
  /** The chat's worktree last searched, kept watched so its index hears each change at once
   *  instead of being built again every 10 s (`file_index.rs`). Nothing else watches it: the Git
   *  bar and the Files panel watch the project. */
  const worktreeWatch = useRef<{ dir: string; stop: () => void } | null>(null);
  const watchWorktree = useCallback((dir: string | null) => {
    if ((worktreeWatch.current?.dir ?? null) === dir) return;
    worktreeWatch.current?.stop();
    worktreeWatch.current = dir ? { dir, stop: subscribeFsChange(dir, () => {}) } : null;
  }, []);
  useEffect(() => () => watchWorktree(null), [watchWorktree]);

  /** The files that best match `query` for `@` mentions, from the backend's index: of `dir` (the
   *  chat's worktree) when given, else of the folder; the folder's too when the worktree can't
   *  be read. */
  const searchProjectFiles = useCallback(async (dir: string | null | undefined, query: string): Promise<FileMatch[]> => {
    for (const root of [dir, workspace]) {
      if (!root) continue;
      // Null when this one can't be read: the next is tried.
      const found = await searchFileIndex(root, query);
      if (!found) continue;
      watchWorktree(root === workspace ? null : root);
      return found;
    }
    return [];
  }, [workspace, watchWorktree]);

  const [skillCommands, setSkillCommands] = useState<SlashCommand[]>([]);
  useEffect(() => {
    let alive = true;
    loadSkills(workspace).then((skills) => {
      if (alive) setSkillCommands(skills.map((s) => ({ name: s.name, description: s.description })));
    });
    return () => { alive = false; };
  }, [workspace]);

  const [fileCommands, setFileCommands] = useState<CommandDef[]>([]);
  // Read by the send path, which runs outside render.
  const commandsRef = useRef<CommandDef[]>([]);
  useEffect(() => { commandsRef.current = fileCommands; }, [fileCommands]);
  useEffect(() => {
    let alive = true;
    loadCommands(workspace).then((cmds) => { if (alive) setFileCommands(cmds); });
    return () => { alive = false; };
  }, [workspace]);

  return { searchProjectFiles, skillCommands, fileCommands, commandsRef };
}
