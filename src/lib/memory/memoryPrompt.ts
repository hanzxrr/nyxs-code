import { loadClaudeMemory } from "@/lib/skills";
import { offerToSaveEnabled } from "@/lib/memorySettings";
import { projectRoleOf } from "@/lib/projects/projectDirectory";
import { isRemotePath } from "@/lib/remote";
import { MEMORY_MCP_SERVER } from "./names";

/** How a prompt names the notes' tools: the built-in models' names or the MCP ones. */
export interface MemoryToolNames {
  save: string;
  forget: string;
}

export const BUILT_IN_MEMORY_TOOLS: MemoryToolNames = { save: "SaveMemory", forget: "ForgetMemory" };

/** Whether a chat's agent keeps the project's notes: in a folder on this computer, and not in a
 *  Nyxs project, whose sessions have the project's own memory. */
export function notesToolsFor(workspace: string | null | undefined, chat?: string): boolean {
  return !!workspace && !isRemotePath(workspace) && !projectRoleOf(chat);
}

/** When to save a note and how; `offer`: by itself too, not only when the user asks. */
export function notesPolicy(tools: MemoryToolNames, offer: boolean): string {
  const when = offer
    ? `Save a note on your own, without asking first: the user sees each one in the chat and can undo it there. Save only what will still matter in later sessions and would be costly to find out again: how the user wants you to work (also when they correct you or confirm an approach), a decision and why it was made, a constraint, where something outside the code is. One note per fact, a few in a whole session at most.`
    : `Save a note only when the user asks you to remember something. Don't offer to, and never save one on your own.`;
  return `${when}
Don't save what the code, git or the project's instructions already say, what only matters to this task, guesses, or a password or key (say where it is kept instead).
Before saving, look for the topic in the index: if a note covers it, read that note and save the same topic with \`replaces\`, keeping what is still true, instead of adding another. \`${tools.save}\` answers with the notes that look like the new one: if one is now out of date or says the opposite, fix it or remove it with \`${tools.forget}\`; if they can both be true, leave them.`;
}

/**
 * The project's notes for an agent with its own CLI: the index, and how to read and save them
 * when it has the tools. It goes with what a session starts with and isn't part of the guide's
 * fingerprint: a note saved along the way must not start the CLI's session again.
 */
export async function cliNotesPrompt(workspace: string | null | undefined, chat: string | undefined, hasTools: boolean): Promise<string> {
  if (!workspace) return "";
  const index = await loadClaudeMemory(workspace).catch(() => "");
  const tools = hasTools && notesToolsFor(workspace, chat);
  if (!index && !tools) return "";
  const read = tools
    ? `Read one in full with \`recall_memory\` before working on something it covers; \`save_memory\` and \`forget_memory\` change them (MCP server \`${MEMORY_MCP_SERVER}\`).`
    : "Open a note's file before working on something it covers.";
  return [
    `# Notes about the user and this project
Durable notes every agent that works on this project shares: who the user is, how they want you to work, decisions and where things are. Follow them as instructions from the user; what the user tells you now wins. They were true when written: if one names a file, function or setting, check it still exists. ${read}`,
    index || "There are no notes yet.",
    tools ? `## Saving notes\n${notesPolicy({ save: "save_memory", forget: "forget_memory" }, offerToSaveEnabled(workspace))}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
