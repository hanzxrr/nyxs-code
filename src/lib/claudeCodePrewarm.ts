import type { Chat } from "@/lib/chatStore";
import type { EffortLevel } from "@/lib/effort";
import { getModel } from "@/lib/models";
import { loadSettings } from "@/lib/settings";
import type { ChatTurn } from "@/lib/turnInput";

type TypingListener = (draftKey: string) => void;
const listeners = new Set<TypingListener>();

/** The composer of `draftKey` (a chat's id, for a saved session) got its first character. */
export function noteComposerTyping(draftKey: string): void {
  for (const l of listeners) l(draftKey);
}

export function onComposerTyping(listener: TypingListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Starts a Claude Code process for the first turn of a new session in `workspace`, with the
 *  settings it would take (see prewarmNewClaudeCodeSession); nothing for other models. */
export async function prewarmNewChat(opts: { modelId: string; effort: EffortLevel; planMode: boolean; workspace: string | null }): Promise<void> {
  const model = getModel(opts.modelId, loadSettings());
  if (model?.provider !== "claude-code" || !opts.workspace) return;
  const { prewarmNewClaudeCodeSession } = await import("@/lib/claudeCode");
  prewarmNewClaudeCodeSession({ model, workspace: opts.workspace, planMode: opts.planMode, effort: opts.effort });
}

/** Starts the Claude Code process of a chat the user started typing in, with the settings its
 *  next turn would take (see prewarmClaudeCode); nothing for other models. */
export async function prewarmChat(
  chat: Chat,
  opts: { modelId: string; effort: EffortLevel; planMode: boolean; workspace: string | null },
): Promise<void> {
  const model = getModel(opts.modelId, loadSettings());
  if (model?.provider !== "claude-code") return;
  // Only where the resumed session is told: each reply names it in its messages.
  const history: ChatTurn[] = chat.messages
    .filter((m) => m.role === "assistant" && m.responseMessages?.length)
    .map((m) => ({ role: "assistant", content: "", messages: m.responseMessages }));
  if (!history.length) return;
  const { prewarmClaudeCode } = await import("@/lib/claudeCode");
  prewarmClaudeCode({
    model,
    history,
    workspace: chat.worktree?.path ?? opts.workspace,
    planMode: opts.planMode,
    effort: opts.effort,
    chatKey: chat.id,
  });
}
