import { dueNotesText } from "./dueNotes";
import type { MemoryReview } from "./memoryStore";

/** What the agent does after a note was saved: the ones like it and the ones due for a check. */
export function reviewText({ similar, due }: MemoryReview): string {
  const parts: string[] = [];
  if (similar.length) {
    parts.push(
      `Notes that look like this one:\n${similar.map((n) => `- ${n.topic}: ${n.description}`).join("\n")}\nIf one is now out of date or says the opposite, fix or remove it, or join them in one note. If they can all be true, leave them.`,
    );
  }
  const old = dueNotesText(due);
  if (old) parts.push(old);
  return parts.join("\n\n");
}
