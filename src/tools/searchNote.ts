import { invoke } from "@/lib/ipc";

/** The line to add when the folder a search's pattern names was left out of it (one git ignores,
 *  `node_modules`…): without it, "No matches." reads as "there's nothing there". */
export async function skippedNote(root: string, patterns: (string | undefined)[], scope?: string): Promise<string | undefined> {
  const wanted = patterns.filter((p): p is string => !!p?.trim());
  if (!wanted.length) return undefined;
  try {
    return (await invoke<string | null>("agent_search_note", { root, patterns: wanted, scope })) ?? undefined;
  } catch {
    return undefined;
  }
}

export const withNote = (text: string, note: string | undefined) => (note ? `${text}\n\n${note}` : text);
