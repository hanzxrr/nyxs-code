import { sessionBridge } from "@/lib/sessionBridge";
import { detectReplyLanguage, replyLanguageFor } from "@/lib/replyLanguage";

// What an agent writes for another session (a new session's title and first message, a message to
// a session or a project's thread) is read by the user when they open that session, and its agent
// answers in the language it is written in. Agents wrote them in English to a user writing in
// Spanish, who then couldn't follow the session they had asked for.

/** The language the user writes to `chat` in: their latest message's, or an earlier one's when it
 *  names none. Messages other sessions delivered there aren't the user's and don't count. */
export async function userLanguageOf(chat: string | undefined): Promise<string | null> {
  if (!chat) return null;
  const read = await sessionBridge()?.read(chat, 40).catch(() => null);
  // A finished background command wakes the session with an English notice in the user's place.
  const users = (read?.messages ?? []).filter((m) => m.role === "user" && !m.fromSession && !/<(task-notification|monitor-event)>/.test(m.content));
  const last = users.at(-1);
  return last ? replyLanguageFor(last.content, users.slice(0, -1)) : null;
}

/** Texts already sent back once: called again unchanged, they go (the user asked for that language). */
const sentBack = new Set<string>();

/**
 * Throws when `text`, written by the agent of `chat` for another session, is clearly in another
 * language than the one the user writes in. Text whose language can't be told goes through.
 */
export async function checkSessionLanguage(chat: string | undefined, text: string): Promise<void> {
  const written = detectReplyLanguage(text);
  if (!written) return;
  const user = await userLanguageOf(chat);
  if (!user || user === written) return;
  const key = `${chat}\n${text}`;
  if (sentBack.delete(key)) return;
  sentBack.add(key);
  throw new Error(
    `Not sent: the user writes to you in ${user} and will read this in that session, whose agent answers in the language it gets, but this is in ${written}. Write it in ${user} and call again. Only if the user asked for ${written}, call again with the same text.`,
  );
}
