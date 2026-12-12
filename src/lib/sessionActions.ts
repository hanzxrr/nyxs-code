import type { Dispatch, SetStateAction } from "react";
import type { ConfirmOptions } from "@/components/ConfirmDialog";
import { shortFileList, uncommittedSessionFiles, uncommittedWorktreeFiles } from "@/lib/archiveGuard";
import { forkChat } from "@/lib/chatMessages";
import { deleteChatFile, type Chat } from "@/lib/chatStore";
import { closeClaudeCodeChat } from "@/lib/claudeCode";
import { warnUncommittedArchive } from "@/lib/featureSettings";
import { showDeletedNotice } from "@/lib/deletedNotices";
import type { FileHistoryState } from "@/lib/fileHistory";
import { newChatId } from "@/lib/sendMessage";
import { carryMarks, forgetSessions, marksOf, restoreMarks } from "@/lib/sessionMarks";
import { sessionHandoff, sessionMarkdown, type SessionCopy } from "@/lib/sessionExport";
import {
  canRewindSession,
  deleteSessionFamily,
  readSession,
  restoreSession,
  rewindSessionFiles,
  saveSession,
  sessionFamilyIds,
  sessionFileHistory,
  sessionRewindPoints,
  setSessionArchived,
  setSessionParent,
  type SessionSummary,
} from "@/lib/sessionStorage";
import type { Translations } from "@/locales/types";
import { deleteCloudCopies } from "@/lib/projects/cloudDelete";

/** What the sidebar's and the transcript's session actions read and change in the app; built
 *  when an action runs. */
export interface SessionActionsEnv {
  t: Translations;
  workspace: string | null;
  sessions: SessionSummary[];
  chats: Chat[];
  /** The chats as they are right now. */
  liveChats: () => Chat[];
  activeId: string | null;
  /** An open chat's file history in memory, which can be ahead of what's saved. */
  liveFileHistory: (chatId: string) => FileHistoryState | undefined;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  setChats: Dispatch<SetStateAction<Chat[]>>;
  setActiveId: (id: string | null) => void;
  refreshSessions: () => void;
  /** Takes deleted sessions off the lists without waiting for a refresh (see useSessionList). */
  dropSessions: (ids: string[], parentId: string, newParent: string | undefined) => void;
  /** Chats whose messages are in memory. */
  hydrated: Set<string>;
  dropChatViews: (chatId: string) => void;
  streaming: (chatId: string) => boolean;
  abortTurn: (chatId: string) => void;
}

const workspaceOf = (id: string, env: SessionActionsEnv) => env.sessions.find((s) => s.id === id)?.workspace ?? env.workspace ?? null;

/** Files a session changed that are still uncommitted, when archiving or deleting it should
 *  warn about them (none when that warning is off). */
export async function uncommittedFilesOf(id: string, env: SessionActionsEnv): Promise<string[]> {
  const sessionWs = workspaceOf(id, env);
  if (!sessionWs || !warnUncommittedArchive()) return [];
  const chat = env.chats.find((c) => c.id === id);
  const live = [...(env.liveFileHistory(id)?.trackedFiles ?? []), ...(chat?.fileHistory?.trackedFiles ?? [])];
  const ownTree = chat?.worktree?.path ?? env.sessions.find((s) => s.id === id)?.worktree?.path;
  return (ownTree ? uncommittedWorktreeFiles(ownTree) : uncommittedSessionFiles(sessionWs, id, live)).catch(() => []);
}

/** Archives a session, first asking when files it changed are still uncommitted. */
export async function archiveSession(id: string, env: SessionActionsEnv): Promise<void> {
  const { t } = env;
  const dirty = await uncommittedFilesOf(id, env);
  if (dirty.length) {
    const ok = await env.confirm({
      title: t.archiveGuard.title,
      message: t.archiveGuard.body.replace("{count}", String(dirty.length)).replace("{files}", shortFileList(dirty)),
      confirmLabel: t.archiveGuard.confirm,
      cancelLabel: t.modals.cancel,
    });
    if (!ok) return;
  }
  await setSessionArchived(workspaceOf(id, env), id, true, Date.now());
  env.refreshSessions();
}

/** Brings an archived session back to the sidebar. */
export async function unarchiveSession(session: SessionSummary, env: Pick<SessionActionsEnv, "refreshSessions">): Promise<void> {
  await setSessionArchived(session.workspace ?? null, session.id, false);
  env.refreshSessions();
}

/** Puts back the files a saved session changed, after asking, and says how it went. */
export async function rewindSavedSession(sessionId: string, env: SessionActionsEnv): Promise<void> {
  const tApp = env.t.app;
  const ws = env.sessions.find((s) => s.id === sessionId)?.workspace ?? env.workspace;
  if (!ws) return;
  // Only the meta: the file history is there, and a long transcript took seconds to read.
  const fh = await sessionFileHistory(ws, sessionId);
  if (!canRewindSession(fh)) {
    await env.confirm({ title: tApp.revertSessionNone, confirmLabel: tApp.ok });
    return;
  }
  const files = sessionRewindPoints(fh)[0]?.fileCount ?? 0;
  const ok = await env.confirm({
    title: tApp.revertSessionTitle,
    message: tApp.revertSessionDesc.replace("{count}", String(files)),
    confirmLabel: tApp.revertSessionConfirm,
    cancelLabel: env.t.modals.cancel,
    danger: true,
  });
  if (!ok) return;
  const res = await rewindSessionFiles(ws, sessionId, fh);
  await env.confirm({
    title: res ? tApp.revertSessionDone.replace("{count}", String(res.changed)) : tApp.revertSessionNothing,
    // The same rule and words as the rewind dialog: what someone else changed stays.
    message: res?.kept.length ? `${env.t.message.rewindKept} ${shortFileList(res.kept)}` : undefined,
    confirmLabel: tApp.ok,
  });
}

/** A chat that's gone takes its turn and its Claude Code process with it (the process ends
 *  once a stopped turn has wound down). */
export function endChatAgent(id: string, env: SessionActionsEnv): void {
  if (env.streaming(id)) env.abortTurn(id);
  closeClaudeCodeChat(id, (env.chats.find((c) => c.id === id)?.messages ?? []).map((m) => m.responseMessages));
}

/** Deletes a chat that isn't saved as a session. */
export function deleteChat(id: string, env: SessionActionsEnv): void {
  endChatAgent(id, env);
  env.setChats((prev) => prev.filter((c) => c.id !== id));
  if (env.activeId === id) env.setActiveId(null);
  env.dropChatViews(id);
  env.hydrated.delete(id);
  void deleteChatFile(id);
}

/** Takes a delete back; how many sessions returned. */
export type UndoDelete = () => Promise<number>;

/** Deletes a saved session, with the sessions nested under it or handing them to its parent.
 *  Returns how to undo it, null when nothing was deleted. */
export async function deleteSession(id: string, withNested: boolean, env: SessionActionsEnv): Promise<UndoDelete | null> {
  const places = new Map(sessionFamilyIds(id, withNested, env.sessions).map((sid) => [sid, workspaceOf(sid, env)]));
  const children = withNested ? [] : env.sessions.filter((s) => s.parentId === id).map((s) => ({ id: s.id, workspace: workspaceOf(s.id, env) }));
  const marks = marksOf([...places.keys()]);
  const removed = sessionFamilyIds(id, withNested, env.sessions);
  const newParent = env.sessions.find((s) => s.id === id)?.parentId;
  // A project's cloud thread goes from the cloud first, with its data: if the cloud refuses,
  // the session stays, so the user can still delete it from here later.
  const live = env.liveChats();
  const cloudFailed = await deleteCloudCopies(removed.map((sid) => live.find((c) => c.id === sid) ?? env.sessions.find((s) => s.id === sid) ?? {}));
  if (cloudFailed) {
    const tp = env.t.projects;
    await env.confirm({ title: tp.cloudDeleteFailedTitle, message: tp.cloudDeleteFailed.replace("{error}", cloudFailed), confirmLabel: tp.ok });
    return null;
  }
  // Started first: it marks the sessions deleted before it awaits anything, so the save a
  // stopped turn makes below writes nothing back.
  const deleting = deleteSessionFamily(id, withNested, env.sessions, env.workspace);
  // Off the screen right away: deleting waits for saves already queued for the session, and the
  // row used to stay until every folder was listed again.
  env.dropSessions(removed, id, newParent);
  forgetSessions(removed);
  for (const sid of removed) {
    // An agent that fails to close must not keep the session around.
    try {
      endChatAgent(sid, env);
    } catch (e) {
      console.warn("closing a deleted session's agent failed", e);
    }
  }
  if (env.activeId && removed.includes(env.activeId)) env.setActiveId(null);
  env.setChats((prev) =>
    prev.filter((c) => !removed.includes(c.id)).map((c) => (c.parentId === id ? { ...c, parentId: newParent } : c)),
  );
  try {
    await deleting;
  } finally {
    env.refreshSessions();
  }
  return async () => {
    let back = 0;
    try {
      for (const [sid, ws] of places) {
        if (!(await restoreSession(ws, sid))) continue;
        back++;
        // Opened again, it's read from disk: the copy in memory went with the delete.
        env.hydrated.delete(sid);
      }
      if (!back) return 0;
      for (const child of children) await setSessionParent(child.workspace, child.id, id).catch(() => undefined);
      if (children.length) {
        const ids = new Set(children.map((c) => c.id));
        env.setChats((prev) => prev.map((c) => (ids.has(c.id) ? { ...c, parentId: id } : c)));
      }
      restoreMarks(marks);
      return back;
    } finally {
      env.refreshSessions();
    }
  };
}

/** Deletes the sessions the user chose, one after the other, and offers to undo it all at once.
 *  `env` is read again for each: the one before changed the lists. */
export async function deleteSessionsWithUndo(ids: string[], withNested: boolean, env: () => SessionActionsEnv): Promise<void> {
  const undos: UndoDelete[] = [];
  let count = 0;
  let title = "";
  try {
    for (const id of ids) {
      const now = env();
      const size = sessionFamilyIds(id, withNested, now.sessions).length;
      const name = now.sessions.find((s) => s.id === id)?.title || now.liveChats().find((c) => c.id === id)?.title || id;
      const undo = await deleteSession(id, withNested, now);
      if (!undo) continue;
      undos.push(undo);
      count += size;
      title ||= name;
    }
  } finally {
    // One that failed midway doesn't take the undo of the others.
    if (count) {
      showDeletedNotice({
        title,
        count,
        undo: async () => {
          let back = 0;
          // Backwards, so a session finds its parent as it was when it was deleted.
          for (const undo of undos.reverse()) back += await undo();
          return back === count;
        },
      });
    }
  }
}

/** A session's chat with its messages: the one in memory when it's loaded, else read from disk. */
async function chatOf(id: string, ws: string, env: SessionActionsEnv): Promise<Chat | null> {
  const live = env.liveChats().find((c) => c.id === id);
  if (live && env.hydrated.has(id)) return live;
  return readSession(ws, id);
}

/** A copy of a whole session, saved next to it; where it is, for the caller to open. */
export async function forkSession(id: string, env: SessionActionsEnv): Promise<{ id: string; workspace: string } | null> {
  const ws = workspaceOf(id, env);
  if (!ws) return null;
  const chat = await chatOf(id, ws, env);
  const last = chat?.messages.at(-1);
  if (!chat || !last) return null;
  const fork = forkChat({ ...chat, workspace: ws }, last.id, newChatId(env.liveChats()), `${chat.title} (${env.t.chatUi.forkSuffix})`);
  if (!fork) return null;
  await saveSession(ws, fork, Date.now());
  env.refreshSessions();
  return { id: fork.id, workspace: ws };
}

/**
 * Moves a session to another project: saved there under a new id, then deleted here (a deleted
 * id stays deleted, so it can't be reused). Its worktree, file-history backups and nesting belong
 * to the old project and stay behind; a Claude Code session started there starts afresh with the
 * whole conversation. Its sidebar marks go with it.
 */
export async function moveSession(id: string, to: string, env: SessionActionsEnv): Promise<{ id: string; workspace: string; wasActive: boolean } | null> {
  const from = workspaceOf(id, env);
  if (!from || from === to || env.streaming(id)) return null;
  const chat = await chatOf(id, from, env);
  if (!chat) return null;
  const newId = newChatId(env.liveChats());
  const moved: Chat = { ...chat, id: newId, workspace: to, worktree: undefined, fileHistory: undefined, parentId: undefined };
  await saveSession(to, moved, Date.now());
  carryMarks(id, newId);
  const wasActive = env.activeId === id;
  await deleteSession(id, false, env);
  return { id: newId, workspace: to, wasActive };
}

/** What "Copy ▸" in a session's menu puts on the clipboard; null when the session has none. */
export async function sessionCopyText(id: string, what: SessionCopy, env: SessionActionsEnv): Promise<string | null> {
  const session = env.sessions.find((s) => s.id === id);
  const live = env.liveChats().find((c) => c.id === id);
  const ws = workspaceOf(id, env);
  if (what === "id") return session ? id : null;
  // Where its turns run: its worktree when it has one.
  if (what === "dir") return live?.worktree?.path ?? session?.worktree?.path ?? ws;
  const chat = ws ? await chatOf(id, ws, env) : (live ?? null);
  if (!chat) return null;
  const tm = env.t.sidebarMenu;
  const labels = { user: tm.mdUser, assistant: tm.mdAssistant, handoffIntro: tm.handoffIntro, handoffProject: tm.handoffProject };
  return what === "markdown"
    ? sessionMarkdown(chat.title, chat.messages, labels)
    : sessionHandoff(chat.title, chat.worktree?.path ?? ws, chat.messages, labels);
}

/** A new session with the open chat's conversation up to `messageId`, opened and saved. */
export function forkOpenChat(messageId: string, env: SessionActionsEnv): void {
  const chats = env.liveChats();
  const chat = chats.find((c) => c.id === env.activeId);
  const fork = chat && forkChat(chat, messageId, newChatId(chats), `${chat.title} (${env.t.chatUi.forkSuffix})`);
  if (!chat || !fork) return;
  env.hydrated.add(fork.id);
  env.setChats((prev) => [fork, ...prev]);
  env.setActiveId(fork.id);
  const ws = chat.workspace ?? env.workspace;
  if (ws) void saveSession(ws, fork, Date.now()).then(env.refreshSessions);
}
