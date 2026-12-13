import { useRef } from "react";
import type { ChatMessage } from "@/components/Message";
import type { SendPayload } from "@/components/ui/claude-style-chat-input";
import { outgoingMessage } from "@/lib/outgoingMessage";
import { parseBuiltinCommand, matchBuiltinPromptCommand } from "@/lib/slashCommand";
import { matchCommand } from "@/lib/commands";
import { useMessageQueue } from "@/lib/useMessageQueue";
import { releasePreviews } from "@/lib/attachmentPreviews";
import { matchModCommand } from "@/lib/mods/useMods";
import type { AppScope } from "./appScope";

/** The messages written while a reply is running, ready to be sent or steered. */
export function useQueuedMessages({ activeId, busyIds, turnDoneRef, handleSendRef, abortTurn, commandsRef, modKey }: Pick<AppScope, "activeId" | "busyIds" | "turnDoneRef" | "handleSendRef" | "abortTurn" | "commandsRef" | "modKey">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const queue = useMessageQueue<SendPayload>({
    activeId,
    busyIds,
    send: async (item, chatId) => {
      queuedUserMsgs.current.delete(item.id);
      await turnDoneRef.current.get(chatId);
      // To the chat it was queued in, even if the user opened another one meanwhile.
      return handleSendRef.current?.(item.payload, item.displayText, chatId);
    },
    abort: abortTurn,
    release: (item) => releasePreviews(item.payload.files),
    prepare: async (item) => {
      const p = item.payload;
      const text = p.message.trim();
      if (item.displayText || parseBuiltinCommand(text) || matchBuiltinPromptCommand(text) || matchCommand(text, commandsRef.current) || matchModCommand(text, modKey)) return null;
      const out = await outgoingMessage(p);
      if (!out) return null;
      queuedUserMsgs.current.set(item.id, out.userMessage);
      return { id: item.id, text: out.modelText, images: out.modelImages };
    },
  });
  const queuedUserMsgs = useRef(new Map<string, ChatMessage>());
  const queuedAsMessages = (items: { id: string }[]): ChatMessage[] => {
    const now = Date.now();
    return items.flatMap((it) => {
      const m = queuedUserMsgs.current.get(it.id);
      queuedUserMsgs.current.delete(it.id);
      return m ? [{ ...m, createdAt: now }] : [];
    });
  };
  return { queue, queuedAsMessages };
}
