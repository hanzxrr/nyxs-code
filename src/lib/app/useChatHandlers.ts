import type { ChatMessage } from "@/components/Message";
import type { AttachedFile, PastedSnippet } from "@/components/ui/chat-input/types";
import type { ViewId } from "@/components/ViewsPanel";
import type { EffortLevel } from "@/lib/effort";
import type { PickedElement } from "@/lib/pickedElement";
import { continueCutTurn } from "@/lib/chatWake";
import { useStableHandlers } from "@/lib/stableProps";
import type { AppScope } from "./appScope";

/** Handlers for the memoized panes and composers: stable, and always the latest version. */
export function useChatHandlers({
  handleSend, stop, steer, navigate, navSnapshot, setManageModelsOpen, handleModelChange, handlePermissionModeChange, activeChat, setChats,
  setEffort, chooseWorkspace, selectWorkspace, closeWorkspace, searchProjectFiles, workDir, queue, openView, revertTo, wakeEnv, openReview,
  sendGitCommand, liveChatsRef, effectiveModel, settings, busy, applyPlan, respondPermission, respondQuestion, setActiveId, abortTurn, closePane,
  patchMessage, setFindOpen, fillInputRef, openSessionToSide,
}: Pick<AppScope, "handleSend" | "stop" | "steer" | "navigate" | "navSnapshot" | "setManageModelsOpen" | "handleModelChange" | "handlePermissionModeChange" | "activeChat" | "setChats" | "setEffort" | "chooseWorkspace" | "selectWorkspace" | "closeWorkspace" | "searchProjectFiles" | "workDir" | "queue" | "openView" | "revertTo" | "wakeEnv" | "openReview" | "sendGitCommand" | "liveChatsRef" | "effectiveModel" | "settings" | "busy" | "applyPlan" | "respondPermission" | "respondQuestion" | "setActiveId" | "abortTurn" | "closePane" | "patchMessage" | "setFindOpen" | "fillInputRef" | "openSessionToSide">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  // Handlers for the memoized children below (sidebar, title bar, views panel, chat panes and
  // composers): stable, and always the latest version, so a streaming tick (App re-renders on
  // each one) doesn't re-render them for new arrows alone.
  const h = useStableHandlers({
    send: handleSend,
    stop,
    steer,
    openSettings: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: undefined })),
    manageModels: () => setManageModelsOpen(true),
    changeModel: handleModelChange,
    changePermissionMode: handlePermissionModeChange,
    // In an open session the effort is that session's alone; the app's own, the one new sessions
    // start with, changes from the composer with no session open.
    changeEffort: (level: EffortLevel) => {
      if (activeChat) setChats((prev) => prev.map((c) => (c.id === activeChat.id ? { ...c, effort: level } : c)));
      else setEffort(level);
    },
    pickWorkspace: chooseWorkspace,
    selectWorkspace: (p: string) => void selectWorkspace(p),
    closeWorkspace,
    // The chat's own files: its worktree's when it has one.
    searchFiles: (query: string) => searchProjectFiles(workDir, query),
    enqueue: queue.enqueue,
    openView: (v: string) => openView(v as ViewId),
    revert: revertTo,
    continueTurn: (chatId: string) => void continueCutTurn(chatId, wakeEnv()),
    openReview,
    createPr: () => sendGitCommand("/create-pr"),
    recapInput: (chatId: string) => {
      const chat = liveChatsRef.current.find((c) => c.id === chatId);
      return chat ? { messages: chat.messages, modelId: chat.model ?? effectiveModel, settings } : null;
    },
    replyToSelection: (message: string, { files, pastedContent, elements }: { files: AttachedFile[]; pastedContent: PastedSnippet[]; elements: PickedElement[] }) => {
      const payload = { message, files, pastedContent, model: effectiveModel, isThinkingEnabled: false, elements: elements.length ? elements : undefined };
      if (busy) queue.enqueue(payload);
      else void handleSend(payload);
    },
    applyPlan,
    respondPermission,
    respondQuestion,
    focusChat: (chatId: string) => setActiveId(chatId),
    abortTurn,
    closePane,
    highlightsChange: (chatId: string, messageId: string, next: NonNullable<ChatMessage["highlights"]>) =>
      patchMessage(chatId, messageId, (m) => ({ ...m, highlights: next.length ? next : undefined })),
    closeFind: () => setFindOpen(false),
    editGoal: (text: string) => fillInputRef.current?.(`/goal ${text}`),
    clearGoal: (chatId: string) => setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, goal: undefined } : c))),
    openSessionToSide,
  });
  return h;
}
