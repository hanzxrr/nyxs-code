import type { ModelMessage } from "ai";
import { emitEvent } from "./events";
import { gitSnapshotMessage, type InjectedState } from "./promptPrefix";
import { languageCheckNote, replyLanguageFor } from "./replyLanguage";
import { formatSystemReminder, reminderUpdates, type SystemReminderState } from "./systemPrompt";
import type { TurnHooks } from "./turnHooks";
import type { ChatTurn } from "./turnInput";

/** What the SessionStart (first message only) and UserPromptSubmit hooks add, as messages. A
 *  turn starts this before preparing its request, so slow hooks run while the rest is read. */
export async function fireTurnHooks(o: { history: ChatTurn[]; hooks: TurnHooks; workspace?: string | null; modelId: string }): Promise<ModelMessage[]> {
  const { history, hooks, workspace } = o;
  const injected: ModelMessage[] = [];
  if (history.filter((t) => t.role === "user").length <= 1) {
    emitEvent({ type: "session.started", workspace: workspace ?? undefined, model: o.modelId });
    const startHooks = await hooks.fire({ hook_event_name: "SessionStart", cwd: workspace ?? undefined });
    if (startHooks.context.length) {
      injected.push({
        role: "user",
        content: `[Session start context]\n${startHooks.context.join("\n\n")}`,
      });
    }
  }

  const lastUser = [...history].reverse().find((t) => t.role === "user")?.content;
  const promptHooks = await hooks.fire({
    hook_event_name: "UserPromptSubmit",
    cwd: workspace ?? undefined,
    prompt: lastUser,
  });
  if (promptHooks.context.length) {
    injected.push({
      role: "user",
      content: `[Context added by hooks]\n${promptHooks.context.join("\n\n")}`,
    });
  }
  return injected;
}

/**
 * User messages added after the history, before this turn's first call:
 * hook context, reminders and git state that changed since they were last
 * sent, and the reply-language note. The system prompt itself stays fixed so
 * the prompt cache keeps hitting.
 */
export async function buildTurnInjections(o: {
  history: ChatTurn[];
  hooks: TurnHooks;
  workspace?: string | null;
  modelId: string;
  /** What earlier turns already injected. */
  promptState: InjectedState;
  reminders: SystemReminderState[];
  gitContext: string;
  /** Who else is working in the project, when the session hasn't been told (room/roomMail.ts). */
  teamNote?: string;
  /** The hooks' messages when the turn fired them already (fireTurnHooks). */
  hookMessages?: Promise<ModelMessage[]>;
}): Promise<ModelMessage[]> {
  const { history, promptState } = o;
  const injected: ModelMessage[] = [...(await (o.hookMessages ?? fireTurnHooks(o)))];
  const lastUser = [...history].reverse().find((t) => t.role === "user")?.content;

  for (const r of reminderUpdates(promptState.reminders, o.reminders)) {
    injected.push({ role: "user", content: formatSystemReminder(r.id, r.content) });
  }

  const gitNow = o.gitContext.trim();
  if (gitNow && gitNow !== promptState.lastGit) injected.push(gitSnapshotMessage(gitNow));

  if (o.teamNote) injected.push({ role: "user", content: o.teamNote });

  // The note goes with every message, in the language the user writes in now: sent only when it
  // changed, it ended up far back in a long session and the replies drifted into the language of
  // the tools and files.
  const lastUserAt = history.map((t) => t.role).lastIndexOf("user");
  const replyLang = lastUser ? replyLanguageFor(lastUser, history.slice(0, lastUserAt)) : null;
  if (replyLang) injected.push({ role: "user", content: languageCheckNote(replyLang) });

  return injected;
}
