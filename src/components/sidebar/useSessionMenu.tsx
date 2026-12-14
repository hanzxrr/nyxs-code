import { useState } from "react";
import { Layers } from "lucide-react";
import type { ChatSummary } from "@/components/Sidebar";
import { SessionMenu, type SessionCopy, type SessionMenuAction, type SessionMenuTarget } from "@/components/sidebar/SessionMenu";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { shortFileList } from "@/lib/archiveGuard";
import { useTranslations } from "@/lib/i18n";
import { stripKeyChars } from "@/lib/macKeyGuard";
import { createSection, moveToSection, setPinned, setUnread, useSessionMarks } from "@/lib/sessionMarks";
import type { SessionSummary } from "@/lib/sessionStorage";
import { deleteTargetOf } from "@/lib/sessionTree";
import { useCloseOnBlur } from "@/lib/useCloseOnBlur";

/** The sessions a menu can be opened for, and what its items do. */
export interface SessionMenuProps {
  chats: ChatSummary[];
  activeChatId: string | null;
  streamingChatIds?: ReadonlySet<string>;
  sessions?: SessionSummary[];
  archivedSessions?: SessionSummary[];
  /** The project folders the user works in, listed even before they have a session. */
  projects?: string[];
  /** The folder the app is working in right now, marked in the list. */
  currentWorkspace?: string | null;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  /** `withNested` also deletes the sessions nested under it; otherwise they move up a level. */
  onDeleteSession?: (id: string, withNested?: boolean) => void;
  onRenameSession?: (id: string, title: string) => void;
  onRewindSession?: (id: string) => void;
  onArchiveSession?: (id: string) => void;
  /** Split view: shows the session next to the open one. Unset hides "Open to the side" and
   *  dragging rows onto the chat. */
  onOpenToSide?: (id: string) => void;
  /** Opens the session with its side chat. */
  onNewSideChat?: (id: string) => void;
  /** A copy of the whole session, opened. */
  onForkSession?: (id: string) => void;
  /** The Routines form, filled in from the session. */
  onScheduleSession?: (id: string) => void;
  /** Asks the session's agent to write a skill from what it did there. */
  onSkillFromSession?: (id: string) => void;
  onCopySession?: (id: string, what: SessionCopy) => void;
  onMoveSession?: (id: string, workspace: string) => void;
  /** Files the session changed that aren't committed, named in the delete confirmation. */
  uncommittedFilesOf?: (id: string) => Promise<string[]>;
}

/** A session's menu with what its items ask next (the name of a new section, confirming a
 *  delete): the sidebar's rows and the title in the title bar open the same one. `onRename`
 *  starts editing the name where it was opened; without `onSelect` there is no selection mode. */
export function useSessionMenu({
  chats, activeChatId, streamingChatIds, sessions = [], archivedSessions = [], projects = [], currentWorkspace, onDeleteChat, onRenameChat,
  onDeleteSession, onRenameSession, onRewindSession, onArchiveSession, onOpenToSide, onNewSideChat, onForkSession, onScheduleSession,
  onSkillFromSession, onCopySession, onMoveSession, uncommittedFilesOf, onRename, onSelect,
}: SessionMenuProps & { onRename: (id: string) => void; onSelect?: (id: string) => void }) {
  const t = useTranslations().sidebar;
  const tm = useTranslations().sidebarMenu;
  const marks = useSessionMarks();
  // `y` is just under the ⋮ button and `above` just over it, where the menu goes when it doesn't
  // fit below (the last sessions of the list).
  const [chatMenu, setChatMenu] = useState<{ id: string; x: number; y: number; above: number } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string; isSession: boolean; dirty?: string[]; nested: number } | null>(null);
  const tGuard = useTranslations().archiveGuard;
  // "New section…": the sessions it will hold and the name being typed.
  const [newSection, setNewSection] = useState<{ ids: string[]; name: string } | null>(null);
  useCloseOnBlur(!!chatMenu, () => setChatMenu(null));

  const renameSessionTitle = (id: string, typed: string) => {
    const title = stripKeyChars(typed);
    if (!title.trim()) return;
    if (sessions.some((s) => s.id === id)) onRenameSession?.(id, title);
    else onRenameChat(id, title);
  };

  /** What the session menu needs to know of a row. */
  const menuTarget = (id: string): SessionMenuTarget => {
    const session = sessions.find((s) => s.id === id) ?? archivedSessions.find((s) => s.id === id);
    return {
      id,
      saved: !!session,
      isActive: id === activeChatId,
      working: streamingChatIds?.has(id) ?? false,
      hasMessages: (session?.messageCount ?? 0) > 0,
      workspace: session?.workspace ?? currentWorkspace ?? null,
      worktree: !!session?.worktree,
      pinned: marks.pinned.includes(id),
      unread: marks.unread.includes(id),
      sectionId: marks.sections.find((s) => s.ids.includes(id))?.id ?? null,
    };
  };

  const askDelete = (id: string) => {
    const target = deleteTargetOf(id, [...sessions, ...archivedSessions], chats);
    setPendingDelete(target);
    if (target.isSession && uncommittedFilesOf) {
      void uncommittedFilesOf(id).then((dirty) => {
        if (dirty.length) setPendingDelete((p) => (p?.id === id ? { ...p, dirty } : p));
      });
    }
  };

  const runMenuAction = (id: string, a: SessionMenuAction) => {
    if (typeof a === "object") {
      if ("copy" in a) onCopySession?.(id, a.copy);
      else if ("moveTo" in a) onMoveSession?.(id, a.moveTo);
      else moveToSection([id], a.section);
      return;
    }
    switch (a) {
      case "split": onOpenToSide?.(id); break;
      case "sideChat": onNewSideChat?.(id); break;
      case "fork": onForkSession?.(id); break;
      case "schedule": onScheduleSession?.(id); break;
      case "skill": onSkillFromSession?.(id); break;
      case "select": onSelect?.(id); break;
      case "rename": onRename(id); break;
      case "rewind": onRewindSession?.(id); break;
      case "pin": setPinned(id, true); break;
      case "unpin": setPinned(id, false); break;
      case "markUnread": setUnread(id, true); break;
      case "markRead": setUnread(id, false); break;
      case "archive": onArchiveSession?.(id); break;
      case "delete": askDelete(id); break;
      case "newSection": setNewSection({ ids: [id], name: "" }); break;
    }
  };

  const sessionMenu = (
    <>
      {chatMenu && (
        <SessionMenu
          key={`${chatMenu.id}:${chatMenu.x}:${chatMenu.y}`}
          target={menuTarget(chatMenu.id)}
          x={chatMenu.x}
          y={chatMenu.y}
          above={chatMenu.above}
          canSplit={!!onOpenToSide && chatMenu.id !== activeChatId}
          canRewind={!!onRewindSession}
          canSelect={!!onSelect}
          projects={projects}
          sections={marks.sections}
          onAction={(a) => runMenuAction(chatMenu.id, a)}
          onClose={() => setChatMenu(null)}
        />
      )}

      <Dialog open={!!newSection} onClose={() => setNewSection(null)} className="max-w-sm">
        <DialogHeader>
          <Layers className="w-4 h-4 text-accent" />
          <DialogTitle>{tm.newSectionTitle}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = stripKeyChars(newSection?.name ?? "").trim();
            if (!newSection || !name) return;
            createSection(name, newSection.ids);
            setNewSection(null);
          }}
        >
          <div className="px-4">
            <input
              autoFocus
              aria-label={tm.sectionName}
              value={newSection?.name ?? ""}
              onChange={(e) => setNewSection((s) => (s ? { ...s, name: e.target.value } : s))}
              placeholder={tm.sectionName}
              maxLength={60}
              className="w-full bg-bg-0 border border-bg-300 rounded-[6px] px-2.5 py-1.5 text-[13px] text-text-100 outline-none focus:border-accent"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setNewSection(null)}>{tm.cancelSelection}</Button>
            <Button type="submit" variant="primary" disabled={!newSection?.name.trim()}>{tm.createSection}</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {pendingDelete && (
        <ConfirmDialog
          title={t.deleteSessionTitle}
          message={
            (pendingDelete.nested
              ? (pendingDelete.nested === 1 ? t.deleteNestedDescOne : t.deleteNestedDesc)
                  .replace("{title}", pendingDelete.title)
                  .replace("{count}", String(pendingDelete.nested))
              : (pendingDelete.isSession ? t.deleteSessionDesc : t.deleteUnsavedDesc).replace("{title}", pendingDelete.title)) +
            (pendingDelete.dirty?.length
              ? " " + tGuard.deleteNote.replace("{count}", String(pendingDelete.dirty.length)).replace("{files}", shortFileList(pendingDelete.dirty))
              : "")
          }
          cancelLabel={t.deleteSessionCancel}
          confirmLabel={pendingDelete.nested ? t.deleteOnlyThis : t.deleteSessionConfirm}
          alternative={
            pendingDelete.nested
              ? {
                  label: t.deleteWithNested.replace("{count}", String(pendingDelete.nested + 1)),
                  onClick: () => {
                    onDeleteSession?.(pendingDelete.id, true);
                    setPendingDelete(null);
                  },
                }
              : undefined
          }
          danger
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            if (pendingDelete.isSession) onDeleteSession?.(pendingDelete.id);
            else onDeleteChat(pendingDelete.id);
            setPendingDelete(null);
          }}
        />
      )}
    </>
  );

  return { chatMenu, setChatMenu, pendingDelete, setNewSection, renameSessionTitle, sessionMenu };
}
