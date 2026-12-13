import { invoke } from "@/lib/ipc";
import { openSideChatFor } from "@/lib/sideChat";
import { SKILL_FROM_SESSION_PROMPT } from "@/lib/skillFromSession";
import { startRoutineDraft } from "@/lib/scheduledTasks";
import { textPayload } from "@/lib/chatMessages";
import * as sessionActions from "@/lib/sessionActions";
import { useStableHandlers } from "@/lib/stableProps";
import type { SidebarHandlers } from "@/components/app/handlerTypes";
import type { AppScope } from "./appScope";

/** What the sidebar and its sessions' menus do. */
export function useSidebarHandlers({
  setSessionSearchOpen, navigate, navSnapshot, newChat, setActiveId, navToCode, deleteChat, renameChat, renameSavedSession, resumeSession, sessions,
  sessionActionsEnv, chats, workspace, setSection, turnDoneRef, t, handleSendRef, effectiveModel, uncommittedFilesOf, setHelpOpen, setShortcutsOpen,
  refreshSessions, ensureWorkspaceActive, forgetWorkspace,
}: Pick<AppScope, "setSessionSearchOpen" | "navigate" | "navSnapshot" | "newChat" | "setActiveId" | "navToCode" | "deleteChat" | "renameChat" | "renameSavedSession" | "resumeSession" | "sessions" | "sessionActionsEnv" | "chats" | "workspace" | "setSection" | "turnDoneRef" | "t" | "handleSendRef" | "effectiveModel" | "uncommittedFilesOf" | "setHelpOpen" | "setShortcutsOpen" | "refreshSessions" | "ensureWorkspaceActive" | "forgetWorkspace">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const sidebarHandlers = useStableHandlers<SidebarHandlers>({
    onOpenSearch: () => setSessionSearchOpen(true),
    onSectionChange: (s) => navigate(navSnapshot({ section: s, settingsOpen: false, settingsSection: undefined })),
    onNewChat: newChat,
    onSelectChat: (id) => {
      setActiveId(id);
      navToCode();
    },
    onDeleteChat: deleteChat,
    onRenameChat: renameChat,
    onRenameSession: (id, title) => { void renameSavedSession(id, title); },
    onOpenSettings: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: undefined })),
    onOpenUsage: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: "uso" })),
    onSelectSession: (id) => { void resumeSession(id, sessions.find((s) => s.id === id)?.workspace); },
    onDeleteSession: (id, withNested) => {
      void sessionActions.deleteSessionsWithUndo([id], !!withNested, sessionActionsEnv).catch((e) => console.error("deleting session failed", e));
    },
    onRewindSession: (id) => { void sessionActions.rewindSavedSession(id, sessionActionsEnv()); },
    onArchiveSession: (id) => { void sessionActions.archiveSession(id, sessionActionsEnv()); },
    onArchiveSessions: (ids) => {
      // One after the other: each may ask about its uncommitted files.
      void (async () => {
        for (const id of ids) await sessionActions.archiveSession(id, sessionActionsEnv());
      })();
    },
    onDeleteSessions: (ids) => {
      void sessionActions.deleteSessionsWithUndo(ids, false, sessionActionsEnv).catch((e) => console.error("deleting sessions failed", e));
    },
    onNewSideChat: (id) => {
      openSideChatFor(id);
      void resumeSession(id, sessions.find((s) => s.id === id)?.workspace);
    },
    onForkSession: (id) => {
      void sessionActions.forkSession(id, sessionActionsEnv()).then((fork) => fork && resumeSession(fork.id, fork.workspace));
    },
    onScheduleSession: (id) => {
      const session = sessions.find((s) => s.id === id);
      startRoutineDraft({ name: session?.title || chats.find((c) => c.id === id)?.title || "", prompt: "", workspace: session?.workspace ?? workspace ?? undefined });
      setSection("routines");
    },
    onSkillFromSession: (id) => {
      // Opens the session, then its agent writes the skill from what it did there.
      // A turn running there ends first, as for a queued message.
      void (async () => {
        await resumeSession(id, sessions.find((s) => s.id === id)?.workspace);
        await turnDoneRef.current.get(id);
        const shown = t.sidebarMenu.turnIntoSkillMessage;
        await handleSendRef.current?.(textPayload(SKILL_FROM_SESSION_PROMPT, effectiveModel), shown, id);
      })();
    },
    onCopySession: (id, what) => {
      void sessionActions.sessionCopyText(id, what, sessionActionsEnv()).then((text) => {
        if (text) void navigator.clipboard.writeText(text);
      });
    },
    onMoveSession: (id, ws) => {
      void sessionActions.moveSession(id, ws, sessionActionsEnv()).then((moved) => {
        if (moved?.wasActive) void resumeSession(moved.id, moved.workspace);
      });
    },
    uncommittedFilesOf,
    onOpenHelp: () => setHelpOpen(true),
    onOpenShortcuts: () => setShortcutsOpen(true),
    onOpenPrivacy: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: "privacidad" })),
    // "View all" in the organize menu: every session, archived ones included, on their own page.
    onOpenArchived: () => { refreshSessions(); navigate(navSnapshot({ section: "sessions", settingsOpen: false, settingsSection: undefined })); },
    onNewSessionIn: (ws) => {
      void ensureWorkspaceActive(ws).then((ok) => {
        if (!ok) return;
        newChat();
        navToCode();
      });
    },
    onOpenFolder: (ws) => { void invoke("agent_open_path", { path: ws }).catch(() => {}); },
    onRemoveProject: (ws) => {
      forgetWorkspace(ws);
      refreshSessions();
    },
  });
  return sidebarHandlers;
}
