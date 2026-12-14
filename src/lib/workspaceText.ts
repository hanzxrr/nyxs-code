import { invoke } from "@/lib/ipc";

const ABSOLUTE = /^([a-z]:)?[\\/]/i;

/** A project file's lines as they are now, numbered as git numbers them. Null for one that isn't
 *  there or can't be shown as text; it throws when the file couldn't be reached. */
export async function readWorkspaceLines(workspace: string, path: string): Promise<string[] | null> {
  const sep = workspace.includes("\\") ? "\\" : "/";
  const abs = ABSOLUTE.test(path) ? path : `${workspace.replace(/[\\/]+$/, "")}${sep}${path.replace(/\//g, sep)}`;
  const text = await invoke<string | null>("agent_read_text", { path: abs });
  if (text === null) return null;
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}
