// Summaries made ahead (precompactChat in ai.ts): one per chat, kept in memory until its next turn
// takes it, and only while the chat is still as it was when it was made.
import { loadAgent } from "./agentLoader";
import { chatHistory } from "./chatHistory";
import type { Chat } from "./chatStore";
import type { EffortLevel } from "./effort";
import type { Settings } from "./settings";
import type { Precompaction } from "./turnContext";

interface Pending {
  modelId: string;
  /** The chat's summary and where it ended, which the summarized turns count from. */
  upTo: number;
  baseSummary: string | undefined;
  /** The chat's last message then, at its index: the turns before it haven't changed since. */
  lastId: string;
  lastIndex: number;
  result: Promise<Precompaction | null>;
}

const pending = new Map<string, Pending>();

function stillValid(p: Pending, chat: Chat, modelId: string): boolean {
  return p.modelId === modelId && p.upTo === (chat.compactedUpTo ?? 0) && p.baseSummary === chat.summary && chat.messages[p.lastIndex]?.id === p.lastId;
}

/** The summary made ahead for `chat`'s next turn on `modelId`, if any is still good. Taken once. */
export function takePrecompaction(chat: Chat | undefined, modelId: string): Promise<Precompaction | null> | undefined {
  if (!chat) return undefined;
  const p = pending.get(chat.id);
  pending.delete(chat.id);
  return p && stillValid(p, chat, modelId) ? p.result : undefined;
}

/** After a turn that ended well: starts the summary its next turn may need (see precompactChat),
 *  unless one made for the chat as it is is already there. */
export function startPrecompaction(o: {
  chat: Chat;
  modelId: string;
  settings: Settings;
  usedTokens: number;
  workspace: string | null;
  planMode: boolean;
  confirmBeforeWrite: boolean;
  effort: EffortLevel;
}): void {
  const { chat } = o;
  const last = chat.messages.at(-1);
  if (!last || !o.usedTokens) return;
  const had = pending.get(chat.id);
  if (had && stillValid(had, chat, o.modelId)) return;
  const upTo = chat.compactedUpTo ?? 0;
  const { history, summaryDropped } = chatHistory(chat.messages, chat.summary, upTo);
  if (summaryDropped) return;
  const result = loadAgent()
    .then((agent) =>
      agent.precompactChat({
        modelId: o.modelId,
        settings: o.settings,
        history,
        usedTokens: o.usedTokens,
        workspace: o.workspace,
        planMode: o.planMode,
        confirmBeforeWrite: o.confirmBeforeWrite,
        effort: o.effort,
        sessionKey: chat.id,
      }),
    )
    .catch(() => null);
  const entry: Pending = { modelId: o.modelId, upTo, baseSummary: chat.summary, lastId: last.id, lastIndex: chat.messages.length - 1, result };
  pending.set(chat.id, entry);
  // Nothing to keep: a later turn shouldn't find an entry that holds no summary.
  void result.then((r) => {
    if (!r && pending.get(chat.id) === entry) pending.delete(chat.id);
  });
}
