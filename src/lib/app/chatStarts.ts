import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import { chatFromCliSession, type CliMessage, type CliSessionSummary } from "@/lib/cliSessions";
import { createSessionWorktree, worktreeSupported } from "@/lib/worktree";
import { worktreeBaseOf } from "@/lib/worktreeBase";
import { allowWorkspaceAccess } from "@/lib/workspace";
import { localizedError } from "@/lib/i18n";
import { saveSession } from "@/lib/sessionStorage";
import { newChatId } from "@/lib/sendMessage";
import type { AppScope } from "./appScope";

const uid = () => Math.random().toString(36).slice(2, 11);

/** The worktree a new session starts in when the composer's switch is on. Undefined: no
 *  worktree (not a git project, or the user goes on without one after it failed). Null: the
 *  user gave up sending. */
export async function worktreeForNewSession(ws: string | null, id: string, env: Pick<AppScope, "confirm" | "t">) {
  const { confirm, t } = env;
  if (!ws || !(await worktreeSupported(ws))) return undefined;
  try {
    const wt = await createSessionWorktree(ws, id, undefined, worktreeBaseOf(ws));
    await allowWorkspaceAccess(wt.path);
    return wt;
  } catch (e) {
    const goOn = await confirm({
      title: t.worktree.failedTitle,
      message: t.worktree.failedBody.replace("{error}", localizedError(e)),
      confirmLabel: t.worktree.continueWithout,
      cancelLabel: t.modals.cancel,
    });
    return goOn ? undefined : null;
  }
}

/** /resume: a Claude Code CLI session continues here as a saved chat of the project. */
export function continueCliSession(session: CliSessionSummary, messages: CliMessage[], env: Pick<AppScope, "workspace" | "chats" | "effectiveModel" | "modeRef" | "hydratedRef" | "setChats" | "setActiveId" | "setSection" | "refreshSessions">) {
  const { workspace, chats, effectiveModel, modeRef, hydratedRef, setChats, setActiveId, setSection, refreshSessions } = env;
  if (!workspace) return;
  const chat = chatFromCliSession({
    chatId: newChatId(chats),
    workspace,
    session,
    messages,
    model: effectiveModel.startsWith("claude-code:") ? effectiveModel : "claude-code:opus",
    permissionMode: modeRef.current,
  });
  hydratedRef.current.add(chat.id);
  setChats((prev) => [chat, ...prev]);
  setActiveId(chat.id);
  setSection("code");
  void saveSession(workspace, chat, Date.now()).then(refreshSessions);
}

/** A message from Nyxs in `chatId`, or in a new chat when there is none. */
export function replyFromNyxs(content: string, chatId: string | null, env: Pick<AppScope, "chats" | "workspace" | "effectiveModel" | "modeRef" | "hydratedRef" | "setChats" | "claimDraftViews" | "setActiveId">) {
  const { chats, workspace, effectiveModel, modeRef, hydratedRef, setChats, claimDraftViews, setActiveId } = env;
  let id = chatId;
  if (!id) {
    id = newChatId(chats);
    const chat: Chat = { id, title: "Comandos", workspace, messages: [], model: effectiveModel, permissionMode: modeRef.current };
    hydratedRef.current.add(id);
    setChats((prev) => [chat, ...prev]);
    claimDraftViews(id);
    setActiveId(id);
  }
  const msg: ChatMessage = { id: uid(), role: "assistant", content, createdAt: Date.now() };
  setChats((prev) => prev.map((c) => (c.id === id ? { ...c, messages: [...c.messages, msg] } : c)));
}
