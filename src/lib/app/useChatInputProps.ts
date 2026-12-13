import { useMemo, type ComponentProps } from "react";
import { ClaudeChatInput } from "@/components/ui/claude-style-chat-input";
import type { AppScope } from "./appScope";

/** What the chat box under a chat and the one of a new session share. */
export function useChatInputProps({
  busy, chatWidth, modelOptions, effectiveModel, h, contextShown, contextTotal, loadContextDetails, loadPlanUsage, cachedPlanUsage, sessionUsage,
  permissionMode, allowPermissionBypass, shownEffort, effortLevels, recommendedEffort, workspace, recentWorkspaces, allCommands, fillInputRef,
  attachElementRef, attachFilesRef,
}: Pick<AppScope, "busy" | "chatWidth" | "modelOptions" | "effectiveModel" | "h" | "contextShown" | "contextTotal" | "loadContextDetails" | "loadPlanUsage" | "cachedPlanUsage" | "sessionUsage" | "permissionMode" | "allowPermissionBypass" | "shownEffort" | "effortLevels" | "recommendedEffort" | "workspace" | "recentWorkspaces" | "allCommands" | "fillInputRef" | "attachElementRef" | "attachFilesRef">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  // The chat box under a chat and the one on the new-chat page differ only in a few props.
  // Primitives the compiler can tell apart from objects it may see mutated later.
  const busyShown = !!busy;
  const chatInputProps = useMemo(() => ({
    widthClass: chatWidth,
    models: modelOptions,
    selectedModel: effectiveModel,
    onModelChange: h.changeModel,
    onSendMessage: h.send,
    onOpenSettings: h.openSettings,
    onManageModels: h.manageModels,
    isStreaming: busyShown,
    onStop: h.stop,
    contextUsed: contextShown,
    contextTotal: contextTotal,
    onLoadContextDetails: loadContextDetails,
    onLoadPlanUsage: loadPlanUsage,
    cachedPlanUsage: cachedPlanUsage,
    sessionUsage: sessionUsage,
    permissionMode: permissionMode,
    onPermissionModeChange: h.changePermissionMode,
    allowPermissionBypass: allowPermissionBypass,
    effort: shownEffort,
    onEffortChange: h.changeEffort,
    effortLevels: effortLevels,
    recommendedEffort: recommendedEffort,
    workspace: workspace,
    onPickWorkspace: h.pickWorkspace,
    recentWorkspaces: recentWorkspaces,
    onSelectWorkspace: h.selectWorkspace,
    onCloseWorkspace: h.closeWorkspace,
    onSearchFiles: h.searchFiles,
    commands: allCommands,
    onSteer: h.steer,
    fillRef: fillInputRef,
    attachRef: attachElementRef,
    attachFilesRef: attachFilesRef,
  }) satisfies Partial<ComponentProps<typeof ClaudeChatInput>>, [
    h, chatWidth, modelOptions, effectiveModel, busyShown, contextShown, contextTotal, loadContextDetails, loadPlanUsage, cachedPlanUsage,
    sessionUsage, permissionMode, allowPermissionBypass, shownEffort, effortLevels, recommendedEffort, workspace,
    recentWorkspaces, allCommands, fillInputRef, attachElementRef, attachFilesRef,
  ]);
  return chatInputProps;
}
