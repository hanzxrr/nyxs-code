import type { Chat } from "@/lib/chatStore";
import type { ChatMessage } from "@/components/Message";

/** What the agent can do with the user's other sessions: list, read,
 *  message, rename and archive them. The app fills this in (it holds the sessions); the tools in
 *  src/tools/Sessions use it. */
export interface SessionInfo {
  id: string;
  title: string;
  /** The project folder's name. */
  project: string;
  modifiedAt: number;
  /** It's the session the agent is running in. */
  current: boolean;
  /** A turn is running there right now. */
  working: boolean;
}

export type SendOutcome = "sent" | "queued" | "missing" | "unsupported";

export interface CreateSessionRequest {
  title: string;
  /** Its first message, which starts its first turn. */
  message: string;
  /** A model, by id or name; the parent's model when unset. */
  model?: string;
  /** An effort level; the parent's effort when unset. */
  effort?: string;
  /** Hand its first reply back to the session that created it, as a message there. */
  reportBack: boolean;
  /** Fields of the new session worked out once its id is known, before it's saved and its first
   *  turn starts (a project thread's worktree and project fields). */
  prepare?: (id: string, workspace: string) => Promise<Partial<Chat>>;
  /** The folder it works in, instead of its parent's (a project's folder, when its coordinator
   *  works elsewhere). */
  workspace?: string;
  /** No first message and no turn: the session starts empty (a voice call's conversation). */
  empty?: boolean;
  /** The first message goes as written, with these fields, instead of as a message from its
   *  parent (a request Claude's voice handed over in a call). */
  firstMessage?: Partial<ChatMessage>;
}

export interface SendOptions {
  /** The line above the quoted text, instead of "Message from the session …". */
  header?: string;
  /** More fields of the message (how its card shows). */
  message?: Partial<ChatMessage>;
  /** Only adds the message to the conversation: no turn runs on it. */
  quiet?: boolean;
  /** Hand the final reply of the turn that takes the message back to the sender, as a message
   *  there (SendToSession's report_back). */
  reportBack?: boolean;
}

export type CreateOutcome =
  | { id: string; model: string; effort: string }
  | "unsupported"
  | "no-project"
  /** No model fits the name asked for: these are the ones it can run on. */
  | { unknownModel: string[] }
  | { unknownEffort: string[] };

export interface SessionBridge {
  /** Starts a new session nested under `fromId` (in its project, with its model unless told
   *  otherwise) and sends it its first message. */
  create(fromId: string | undefined, request: CreateSessionRequest): Promise<CreateOutcome>;
  list(currentId: string | undefined): SessionInfo[];
  /** Its last messages; `fromSession` marks one another session delivered (not the user's). */
  read(id: string, last: number): Promise<{ title: string; messages: { role: string; content: string; fromSession?: boolean }[] } | null>;
  /** Delivers `text` as a message in the session, attributed to `fromId`, and starts its turn
   *  (right away, or once its running turn ends). */
  send(fromId: string | undefined, id: string, text: string, opts?: SendOptions): Promise<SendOutcome>;
  rename(id: string, title: string): Promise<boolean>;
  archive(id: string): Promise<boolean>;
  /** The sessions of a project folder (not archived, with or without a turn running). */
  members?(workspace: string): { id: string; title: string; working: boolean; modifiedAt: number }[];
  /** Whether a session can be started from here now: "working" while a turn runs or is about to,
   *  "unreachable" when its model can't be driven. */
  reach?(id: string): "working" | "idle" | "unreachable";
  /** The folder a loaded session works in (its project's, not its worktree). */
  workspaceOf?(id: string): string | null;
  /** The agent of session `id` proposes a goal for it (ProposeGoal): with `ask`, the user approves
   *  it first. "busy" when the session already has one. */
  proposeGoal?(id: string, condition: string, ask: boolean): Promise<"set" | "declined" | "busy">;
}

let bridge: SessionBridge | null = null;
export const setSessionBridge = (b: SessionBridge | null) => {
  bridge = b;
};
export const sessionBridge = () => bridge;

/** How a message from another session shows in the one it's sent to: who sent it, then the
 *  text quoted. */
export function attributedMessage(header: string, text: string): string {
  return `${header}\n\n${text.trim().split("\n").map((l) => `> ${l}`).join("\n")}`;
}

const MAX_REPORT = 6000;

/** What a session hands back after the turn that took a message asking for its reply: its
 *  first turn, for one created with CreateSession, or the turn on a SendToSession message. */
export function reportMessage(title: string, id: string, reply: string, kind: "created" | "messaged" = "created"): string {
  const text = reply.trim() || "(it ended its turn without a reply)";
  const clipped = text.length > MAX_REPORT ? `${text.slice(0, MAX_REPORT)}\n… (cut; read the session for the rest)` : text;
  const which = kind === "created" ? "which you created" : "to the message you sent it";
  return attributedMessage(`Reply from the session "${title}" (${id}), ${which}:`, clipped);
}

/** Sessions whose last turn the user stopped. A reply coming back to one of them waits for its
 *  next turn instead of starting one, as the room's mail does (roomTurnEnded). */
const stoppedByUser = new Set<string>();

/** Called when a session's turn ends (assistantTurn.ts). */
export function noteTurnEnded(chatId: string, outcome: "done" | "stopped" | "error"): void {
  if (outcome === "stopped") stoppedByUser.add(chatId);
  else stoppedByUser.delete(chatId);
}

export const lastTurnStopped = (chatId: string): boolean => stoppedByUser.has(chatId);
