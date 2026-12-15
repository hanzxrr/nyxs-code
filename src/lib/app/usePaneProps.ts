import { useMemo } from "react";
import { transcriptZoom } from "@/lib/appearance";
import { stopDetachedAgents } from "@/lib/detachedAgents";
import type { AppScope } from "./appScope";

/** What the panes of a split view share. */
export function usePaneProps({
  appearance, queue, chatWidth, commandRunEnv, restorableMsgIds, h, retryAssistant, editUserMessage, forkMessage, permissionMode, streaming, tChat,
  chatInputProps, shownSuggestion, t, projectsApi, modelOptions, effectiveModel, shownIds, pending,
}: Pick<AppScope, "appearance" | "queue" | "chatWidth" | "commandRunEnv" | "restorableMsgIds" | "h" | "retryAssistant" | "editUserMessage" | "forkMessage" | "permissionMode" | "streaming" | "tChat" | "chatInputProps" | "shownSuggestion" | "t" | "projectsApi" | "modelOptions" | "effectiveModel" | "shownIds" | "pending">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  // What both panes of a split view share; the per-chat state goes to each ChatPane.
  const zoom = transcriptZoom(appearance.transcriptTextSize);
  const { items: queueItems, delivering: queueDelivering, paused: queuePaused, edit: queueEdit, remove: queueRemove, move: queueMove, sendNow: queueSendNow, resume: queueResume } = queue;
  const paneTranscript = useMemo(() => ({
    zoom,
    widthClass: chatWidth,
    commandRunEnv,
    restorableMsgIds,
    onOpenView: h.openView,
    onRevert: h.revert,
    onRetry: retryAssistant,
    onContinue: h.continueTurn,
    onEdit: editUserMessage,
    onFork: forkMessage,
    onReviewChanges: h.openReview,
    queue: { items: queueItems, delivering: queueDelivering, paused: queuePaused, onEdit: queueEdit, onRemove: queueRemove, onMove: queueMove, onSendNow: queueSendNow, onResume: queueResume },
    onReplyToSelection: h.replyToSelection,
  }), [
    h, zoom, chatWidth, commandRunEnv, restorableMsgIds, retryAssistant, editUserMessage, forkMessage, queueItems,
    queueDelivering, queuePaused, queueEdit, queueRemove, queueMove, queueSendNow, queueResume,
  ]);
  const planReady = permissionMode === "plan" && !streaming;
  const panePrompts = useMemo(() => ({
    widthClass: chatWidth,
    planReady,
    onApplyPlan: h.applyPlan,
    onRespondPermission: h.respondPermission,
    onAnswerQuestion: h.respondQuestion,
  }), [h, chatWidth, planReady]);
  const slashPlaceholder = tChat.slashCommandsPlaceholder;
  const paneInput = useMemo(
    () => ({ ...chatInputProps, placeholder: slashPlaceholder, suggestion: shownSuggestion, onQueue: h.enqueue }),
    [h, chatInputProps, slashPlaceholder, shownSuggestion],
  );
  const coordinatorPlaceholder = t.projects.composerPlaceholder;
  const coordinatorInput = useMemo(() => ({ ...paneInput, placeholder: coordinatorPlaceholder }), [paneInput, coordinatorPlaceholder]);
  // A project row's menu in the sidebar: the same object while nothing in it changes.
  const projectRowActions = useMemo(
    () => ({ onSave: projectsApi.updateProject, onDelete: projectsApi.removeProject, models: modelOptions, defaultModel: effectiveModel }),
    [projectsApi.updateProject, projectsApi.removeProject, modelOptions, effectiveModel],
  );
  const threadPlaceholder = t.projects.threadComposerPlaceholder;
  const threadInput = useMemo(() => ({ ...paneInput, placeholder: threadPlaceholder }), [paneInput, threadPlaceholder]);
  // Each pane's own handlers and prompts: the same objects while its chat stays in it.
  const paneHandlers = useMemo(
    () => new Map((shownIds ? shownIds.split("\n") : []).map((id) => [id, {
      onFocus: () => h.focusChat(id),
      onStop: () => {
        h.abortTurn(id);
        stopDetachedAgents(id);
      },
      onClose: () => h.closePane(id),
    }])),
    [h, shownIds],
  );
  const pendingByChat = useMemo(() => {
    const out = new Map<string, typeof pending>();
    for (const p of pending) out.set(p.chatId, [...(out.get(p.chatId) ?? []), p]);
    return out;
  }, [pending]);
  return { paneTranscript, panePrompts, paneInput, coordinatorInput, projectRowActions, threadInput, paneHandlers, pendingByChat };
}
