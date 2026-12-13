import { useMemo } from "react";
import { useArtifactOnScreen } from "@/components/artifacts/useArtifactStart";
import { BUILTIN_COMMANDS, BUILTIN_PROMPT_COMMANDS, localizeCommandDescription, type SlashCommand } from "@/lib/slashCommand";
import { useMods } from "@/lib/mods/useMods";
import type { AppScope } from "./appScope";

/** The `/` commands the chat box offers: built in, skills, files and plugins. */
export function useAppCommands({ activeChat, t, skillCommands, fileCommands, activeId, workspace, chats, section }: Pick<AppScope, "activeChat" | "t" | "skillCommands" | "fileCommands" | "activeId" | "workspace" | "chats" | "section">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const hasMessages = (activeChat?.messages.length ?? 0) > 0;
  const appCommands = useMemo<SlashCommand[]>(() => {
    const sc = t.slashCommands as unknown as Record<string, string>;
    const loc = (name: string, fallback: string) => localizeCommandDescription(name, sc, fallback);
    const builtins: SlashCommand[] = BUILTIN_COMMANDS
      // The side chat reads the session's messages: not offered before there are any.
      .filter((c) => c.name !== "btw" || hasMessages)
      .map((c) => ({ ...c, description: loc(c.name, c.description) }));
    const promptCmds: SlashCommand[] = BUILTIN_PROMPT_COMMANDS.map((c) => ({ name: c.name, description: loc(c.name, c.description) }));
    const skillCmds: SlashCommand[] = skillCommands.map((c) => ({ name: c.name, description: loc(c.name, c.description) }));
    const taken = new Set([...builtins, ...promptCmds, ...skillCmds].map((c) => c.name.toLowerCase()));
    const fileCmds = fileCommands
      .filter((c) => !taken.has(c.name.toLowerCase()))
      .map((c) => ({ name: c.name, description: c.description }));
    // A skill named like a built-in (a project's own `commit`) is listed once: as the one that runs,
    // which is the first here, since sending checks them in this order.
    const seen = new Set<string>();
    return [...builtins, ...promptCmds, ...skillCmds, ...fileCmds].filter((c) => {
      const name = c.name.toLowerCase();
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  }, [skillCommands, fileCommands, t, hasMessages]);
  const appCommandNames = useMemo(() => [...BUILTIN_COMMANDS.map((c) => c.name), ...appCommands.map((c) => c.name)], [appCommands]);
  // An artifact on screen takes the plugin theme off the whole window, as the full pages do.
  const artifactOnScreen = useArtifactOnScreen();
  const { modKey, modCommands } = useMods({ activeId, workspace, chats, reservedCommands: appCommandNames, themed: section === "code" && !artifactOnScreen });
  const allCommands = useMemo<SlashCommand[]>(() => [...appCommands, ...modCommands], [appCommands, modCommands]);
  return { artifactOnScreen, modKey, allCommands };
}
