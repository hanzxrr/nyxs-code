import type { DueNote } from "./memoryStore";

/** The notes due for a check, after the index in a prompt; empty without any. Alone here so the
 *  loader of the index imports nothing else of the notes. */
export function dueNotesText(due: readonly DueNote[] | undefined): string {
  if (!due?.length) return "";
  const list = due
    .slice(0, 8)
    .map((n) => `${n.topic} (${n.days} days)`)
    .join(", ");
  return `Not checked for a long time: ${list}. Before relying on one, check it against the project; then save it again if it still holds, fix it, or remove it.`;
}
