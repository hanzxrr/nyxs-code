import { resendOf, userMessageBefore } from "@/lib/chatMessages";
import * as sessionActions from "@/lib/sessionActions";
import { useStableHandlers } from "@/lib/stableProps";
import type { AppScope } from "./appScope";

/** Sending a message again, edited or not, and forking the chat at one. */
export function useResend({ activeId, streaming, liveChatsRef, effectiveModel, setChats, handleSendRef, sessionActionsEnv, liveActiveIdRef }: Pick<AppScope, "activeId" | "streaming" | "liveChatsRef" | "effectiveModel" | "setChats" | "handleSendRef" | "sessionActionsEnv" | "liveActiveIdRef">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const resendFrom = (userMessageId: string, text?: string) => {
    if (!activeId || streaming) return;
    const chatId = activeId;
    const chat = liveChatsRef.current.find((c) => c.id === chatId);
    const resend = chat && resendOf(chat.messages, userMessageId, text, effectiveModel);
    if (!resend) return;
    liveChatsRef.current = liveChatsRef.current.map((c) => (c.id === chatId ? { ...c, messages: resend.messages } : c));
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, messages: resend.messages } : c)));
    setTimeout(() => handleSendRef.current?.(resend.payload), 0);
  };
  const forkFrom = (messageId: string) => sessionActions.forkOpenChat(messageId, sessionActionsEnv());
  // Stable: the panes get these inside an object prop, which the React Compiler would otherwise
  // follow into the Date.now above as if it ran during render.
  const { retryAssistant, editUserMessage, forkMessage } = useStableHandlers({
    retryAssistant: (assistantId: string) => {
      const chat = liveChatsRef.current.find((c) => c.id === liveActiveIdRef.current);
      const asked = chat && userMessageBefore(chat.messages, assistantId);
      if (asked) resendFrom(asked.id);
    },
    editUserMessage: (userId: string, text: string) => resendFrom(userId, text),
    forkMessage: forkFrom,
  });
  return { retryAssistant, editUserMessage, forkMessage };
}
