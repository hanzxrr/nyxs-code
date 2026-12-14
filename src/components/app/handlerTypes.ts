import type { ComponentProps } from "react";
import { Sidebar } from "@/components/Sidebar";
import { ViewsPanel } from "@/components/ViewsPanel";
import { TitleBar as TitleBarBase } from "@/components/TitleBar";

type HandlersOf<P, K extends keyof P> = Required<Pick<P, K>>;
export type TitleBarHandlers = HandlersOf<ComponentProps<typeof TitleBarBase>, "onWhatsNew" | "onToggleView" | "onTogglePanel" | "onPreparePanel" | "onToggleSidebar" | "onBack" | "onForward">;

export type SidebarHandlers = HandlersOf<
  ComponentProps<typeof Sidebar>,
  | "onOpenSearch" | "onSectionChange" | "onNewChat" | "onSelectChat" | "onDeleteChat" | "onRenameChat" | "onRenameSession"
  | "onOpenSettings" | "onOpenUsage" | "onSelectSession" | "onDeleteSession" | "onRewindSession" | "onArchiveSession" | "onArchiveSessions"
  | "onDeleteSessions" | "onNewSideChat" | "onForkSession" | "onScheduleSession" | "onSkillFromSession" | "onCopySession"
  | "onMoveSession" | "uncommittedFilesOf" | "onOpenHelp" | "onOpenShortcuts" | "onOpenPrivacy" | "onOpenArchived" | "onNewSessionIn" | "onOpenFolder" | "onRemoveProject"
>;

export type ViewsPanelHandlers = HandlersOf<
  ComponentProps<typeof ViewsPanel>,
  "onOpenView" | "onCloseView" | "onPrepareView" | "onMinimizeView" | "onRequestClosed" | "onRequestDevServer" | "onAddServer" | "onPickElement" | "onAttachImage"
>;
