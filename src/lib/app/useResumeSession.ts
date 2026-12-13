import { useCallback } from "react";
import { loadWorkspace } from "@/lib/workspace";
import type { AppScope } from "./appScope";

/** Opening a session: the one in memory, or its saved copy. */
export function useResumeSession({ setSection, ensureWorkspaceActive, liveChatsRef, setActiveId, openSession }: Pick<AppScope, "setSection" | "ensureWorkspaceActive" | "liveChatsRef" | "setActiveId" | "openSession">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const resumeSession = useCallback(
    async (sessionId: string, sessionWorkspace?: string | null) => {
      setSection("code");

      const target = sessionWorkspace ?? loadWorkspace();
      if (target && target !== loadWorkspace()) {
        if (!(await ensureWorkspaceActive(target))) return;
      }

      if (liveChatsRef.current.some((c) => c.id === sessionId)) {
        setActiveId(sessionId);
        return;
      }
      // A long session shows its last page first; it isn't saved or sent to until it's all in.
      if (target) await openSession(target, sessionId);
    },
    [ensureWorkspaceActive, openSession, liveChatsRef, setActiveId, setSection],
  );
  const showSession = useCallback(
    (id: string) => void resumeSession(id, liveChatsRef.current.find((c) => c.id === id)?.workspace),
    [resumeSession, liveChatsRef],
  );
  return { resumeSession, showSession };
}
