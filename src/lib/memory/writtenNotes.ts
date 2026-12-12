import { reviewNote } from "./memoryStore";
import { reviewText } from "./reviewText";

type Json = Record<string, unknown>;

/** A note's file in a project's memory folder, by its path alone; the backend checks the rest. */
const NOTE_PATH = /[\\/]memory[\\/](?!MEMORY\.md$)[^\\/]+\.md$/i;

/**
 * What to tell Claude Code after its Write of one of the project's notes: those that look like
 * it, which may now be wrong, and those due for a check. It keeps the notes with its own tools,
 * so it never sees SaveMemory's answer. Null for any other call, or with nothing to say.
 */
export async function writtenNoteReview(input: Json): Promise<string | null> {
  const path = (input.tool_input as Json | undefined)?.file_path;
  if (input.tool_name !== "Write" || typeof path !== "string" || typeof input.cwd !== "string" || !NOTE_PATH.test(path)) return null;
  const review = await reviewNote(input.cwd, path).catch(() => null);
  return (review && reviewText(review)) || null;
}
