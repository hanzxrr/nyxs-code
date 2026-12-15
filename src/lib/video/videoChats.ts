// What the app tells the video tools about its chats: which one is on screen, each one's folder,
// its permission mode and the user's Stop. Kept apart from videoControl.ts, which brings the
// editor's engine with it, so the app can say this from its start without loading that.

let activeChat: () => string | undefined = () => undefined;
let workspaceOfChat: (chat: string) => string | null | undefined = () => undefined;
let abortChat: (chat: string) => void = () => undefined;

const planChats = new Set<string>();
const stoppedChats = new Set<string>();

/** useChatViews says which chat is on screen and what folder each one has. */
export function setVideoChatContext(ctx: { active: () => string | undefined; workspaceOf: (chat: string) => string | null | undefined }): void {
  activeChat = ctx.active;
  workspaceOfChat = ctx.workspaceOf;
}

/** The app says how to stop a chat's turn, for the editor's Stop button. */
export function setVideoAgentStopper(stop: (chat: string) => void): void {
  abortChat = stop;
}

/** A turn starts in `chat`: the user's Stop lasts until they send something, and the MCP path
 *  has no other way to learn the chat's permission mode. */
export function noteVideoChatTurn(chat: string | undefined, permissionMode: string): void {
  if (!chat) return;
  stoppedChats.delete(chat);
  if (permissionMode === "plan") planChats.add(chat);
  else planChats.delete(chat);
}

export function chatInPlanMode(chat: string | undefined): boolean {
  return !!chat && planChats.has(chat);
}

/** The chat an agent works in is the one the user is looking at (or it names none). */
export function isVideoChatOnScreen(chat: string | undefined): boolean {
  return !chat || chat === activeChat();
}

/** The folder `chat` works in, as the app knows it. */
export function workspaceOfVideoChat(chat: string): string | null | undefined {
  return workspaceOfChat(chat);
}

/** Ends `chat`'s turn, and refuses its video edits until the user writes to it again. */
export function stopVideoChat(chat: string): void {
  stoppedChats.add(chat);
  abortChat(chat);
}

export function videoChatStopped(chat: string | undefined): boolean {
  return !!chat && stoppedChats.has(chat);
}

/** Test hook: forgets every chat. */
export function resetVideoChatsForTests(): void {
  planChats.clear();
  stoppedChats.clear();
  activeChat = () => undefined;
  workspaceOfChat = () => undefined;
}
