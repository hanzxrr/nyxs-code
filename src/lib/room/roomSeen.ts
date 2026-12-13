import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountScope";
import { sessionBridge } from "@/lib/sessionBridge";
import { ensureRoom, roomKey, roomMessages, subscribeRooms } from "./roomStore";
import { unseenByUser } from "./roomPost";

// Which project's room the window shows, and up to when the user has seen each: the title bar's
// button gets a dot when a session wrote to them and they haven't looked.

const SEEN_KEY = "nyxs.roomSeen.v1";
let current: string | null = null;
const listeners = new Set<() => void>();
const changed = () => {
  for (const l of [...listeners]) l();
};

function seenTimes(): Record<string, number> {
  try {
    return (JSON.parse(localStorage.getItem(accountKey(SEEN_KEY)) ?? "{}") ?? {}) as Record<string, number>;
  } catch {
    return {};
  }
}

/** The folder whose room a chat has: its project's, even when it works in its own worktree. */
export function roomWorkspaceOf(chatId: string | undefined, workspace: string | null): string | null {
  return (chatId && sessionBridge()?.workspaceOf?.(chatId)) || workspace;
}

export function setCurrentRoom(workspace: string | null): void {
  if (current === workspace) return;
  current = workspace;
  if (workspace) void ensureRoom(workspace).then(changed, (e) => console.warn("[room] couldn't read it:", e));
  changed();
}

/** The user has the room on screen. */
export function markRoomSeen(workspace: string): void {
  if (!unseenByUser(workspace, seenTimes()[roomKey(workspace)] ?? 0)) return;
  const latest = roomMessages(workspace).at(-1)?.createdAt ?? Date.now();
  try {
    localStorage.setItem(accountKey(SEEN_KEY), JSON.stringify({ ...seenTimes(), [roomKey(workspace)]: latest }));
  } catch {
    // Storage full or off: the dot comes back, nothing else.
  }
  changed();
}

/** A session wrote to the user in the project's room and they haven't looked. */
export function useRoomUnseen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      const off = subscribeRooms(l);
      return () => {
        listeners.delete(l);
        off();
      };
    },
    () => !!current && unseenByUser(current, seenTimes()[roomKey(current)] ?? 0),
  );
}
