import { useEffect } from "react";
import { claudeCodeSessionOf, onClaudeCodeWake, onClaudeCodeUnattendedPermission, reattachClaudeCodeRuns } from "@/lib/claudeCode";
import type { AppScope } from "./appScope";

/** Claude Code starting again on its own, or asking with no turn running. */
export function useClaudeCodeWakes({ latestWake, chatsReady, liveChatsRef, isAllowed }: Pick<AppScope, "latestWake" | "chatsReady" | "liveChatsRef" | "isAllowed">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  useEffect(() => onClaudeCodeWake(latestWake.wakeClaudeCode), [latestWake]);
  useEffect(() => {
    if (!chatsReady) return;
    void reattachClaudeCodeRuns();
    void latestWake.resumeInterrupted();
  }, [chatsReady, latestWake]);
  useEffect(
    () =>
      onClaudeCodeUnattendedPermission(async (sessionId, toolName, input) => {
        const chat = liveChatsRef.current.find(
          (c) => claudeCodeSessionOf(c.messages.map((m) => m.responseMessages)) === sessionId,
        );
        return isAllowed(chat?.id, toolName, input);
      }),
    [isAllowed, liveChatsRef],
  );
}
