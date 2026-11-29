import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@/lib/ipc";
import { loadSkills } from "@/lib/skills";
import { loadCommands, type CommandDef } from "@/lib/commands";
import type { SlashCommand } from "@/lib/slashCommand";
import { MAX_FILE_SUGGESTIONS, type FileMatch } from "@/lib/fileMention";

/** What the open folder adds to the chat box: its skills and `/` commands (reloaded when the
 *  folder changes), and its files for `@` mentions. */
export function useProjectCommands(workspace: string | null) {
  /** The files that best match `query` for `@` mentions, from the backend's index: of `dir` (the
   *  chat's worktree) when given, else of the folder; the folder's too when the worktree can't
   *  be read. */
  const searchProjectFiles = useCallback(async (dir: string | null | undefined, query: string): Promise<FileMatch[]> => {
    for (const root of [dir, workspace]) {
      if (!root) continue;
      try {
        return await invoke<FileMatch[]>("file_index_search", { workspace: root, query, limit: MAX_FILE_SUGGESTIONS });
      } catch {
        // Try the next one.
      }
    }
    return [];
  }, [workspace]);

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
