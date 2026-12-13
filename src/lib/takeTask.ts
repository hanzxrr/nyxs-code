import type { PendingTask } from "@/lib/pendingTasks";
import { openSession } from "@/lib/sessionDirectory";
import { sendAsUser } from "@/lib/sessionHost";
import { withLanguageNote } from "@/lib/slashCommand";

/** "Do it here": sends the whole task to session `chatId` as the user's next message (it waits
 *  for a running turn), with `shown` as the chat's line for it, and opens that chat. */
export function takeTaskHere(chatId: string, task: { message: string }, shown: string): boolean {
  if (!sendAsUser(chatId, withLanguageNote(task.message), shown)) return false;
  openSession(chatId);
  return true;
}

/** What an agent asked whether a task is still to be done is told: to look, and nothing else. */
export function checkTaskPrompt(task: PendingTask): string {
  return withLanguageNote(
    `Check whether this pending task of the project still needs doing. Only look (the code, its history, what is running): don't change anything, commit or start it.
Then tell me in a few lines whether it's done, partly done or still to do, and what you saw that shows it. If all of it is already done, mark it with the resolve_task tool (ResolveTask), task "${task.id}".

Task: ${task.title}

${task.message}`,
  );
}
