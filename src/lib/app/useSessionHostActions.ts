import { useEffect, useRef } from "react";
import { clampTitle } from "@/lib/titles";
import { useSessionHost, type SessionHost } from "@/lib/sessionHost";
import { continueCutTurn, markCutBySleep } from "@/lib/chatWake";
import { claudeCodeJobs } from "@/lib/goalMode";
import type { AppScope } from "./appScope";

/** What the cards, the notifications and the goals ask of a session. */
export function useSessionHostActions({ liveChatsRef, effectiveModel, busyIds, queue, handleSendRef, wakeEnv, startChatWithPrompt, goalEnvRef, backgroundWakerRef }: Pick<AppScope, "liveChatsRef" | "effectiveModel" | "busyIds" | "queue" | "handleSendRef" | "wakeEnv" | "startChatWithPrompt" | "goalEnvRef" | "backgroundWakerRef">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  // A wrap-up card's or a notification's button: sent to its own session, open or not.
  const sessionHostRef = useRef<SessionHost | null>(null);
  useEffect(() => {
    sessionHostRef.current = {
      sendAsUser: (chatId, text, shown) => {
        const model = liveChatsRef.current.find((c) => c.id === chatId)?.model ?? effectiveModel;
        const payload = { message: text, files: [], pastedContent: [], model, isThinkingEnabled: false };
        if (busyIds.has(chatId)) queue.enqueue(payload, shown, chatId);
        else void handleSendRef.current?.(payload, shown, chatId);
      },
      markCutBySleep: (chatId, turn) => markCutBySleep(chatId, turn, wakeEnv()),
      continueCut: (chatId) => void continueCutTurn(chatId, wakeEnv()),
      startSession: (title, prompt) => startChatWithPrompt(clampTitle(title), prompt),
    };
  });
  useSessionHost(sessionHostRef);
  useEffect(() => {
    goalEnvRef.current = () => ({
      ...wakeEnv(),
      liveChat: (chatId) => liveChatsRef.current.find((c) => c.id === chatId),
      queued: (chatId) => queue.hasQueued(chatId),
      backgroundJobs: (chatId) => [...claudeCodeJobs(chatId), ...(backgroundWakerRef.current?.running(chatId) ?? [])],
    });
  });
}
