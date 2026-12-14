import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";

// A project's room: the group chat where its sessions and the user write to each other. The
// backend keeps it in the project's data folder (src-tauri/src/room.rs); this module mirrors
// each room once read. Who gets a message and when is roomMail.ts; writing one, roomPost.ts.

/** The user, and the app itself (two sessions editing one file), as senders or recipients. */
export const ROOM_USER = "user";
export const ROOM_APP = "nyxs";

export interface RoomMessage {
  id: string;
  /** A session's id, ROOM_USER or ROOM_APP. */
  from: string;
  /** The sender's name when it wrote, for a session deleted since. */
  fromTitle: string;
  text: string;
  /** Who it is for: the ones it mentions, and whoever wrote what it replies to. */
  to: string[];
  /** Whoever it is for has to answer: an idle session is started for it. */
  needsReply: boolean;
  replyTo?: string;
  /** Something the team agreed on: true while in force, false once dropped. */
  agreement?: boolean;
  /** The sessions whose agent has read it. */
  readBy: string[];
  /** The sessions that read an agreement dropped since, and haven't been told. */
  untold?: string[];
  createdAt: number;
}

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const NONE: RoomMessage[] = [];

/** One room per folder, whichever way its path is written (as `normalized_project_key` in Rust). */
export function roomKey(workspace: string): string {
  const p = workspace.trim().replace(/^\\\\\?\\/, "");
  if (/^[a-z]:/i.test(p) || p.includes("\\")) return p.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return p.replace(/\/+$/, "") || p;
}

const rooms = new Map<string, RoomMessage[]>();
const listeners = new Set<() => void>();
/** Per room, its reads and writes one after the other: a read that overtook a write would show the
 *  room without the message just written. */
const lines = new Map<string, Promise<unknown>>();

function publish(key: string, list: RoomMessage[]): void {
  rooms.set(key, list);
  for (const l of [...listeners]) l();
}

function inLine<T>(key: string, run: () => Promise<T>): Promise<T> {
  const next = (lines.get(key) ?? Promise.resolve()).then(run, run);
  lines.set(key, next.catch(() => undefined));
  return next;
}

/** Reads the room from disk (again: another Nyxs may have written in it). */
export async function loadRoom(workspace: string): Promise<void> {
  const key = roomKey(workspace);
  if (!isTauri) {
    if (!rooms.has(key)) publish(key, NONE);
    return;
  }
  await inLine(key, async () => publish(key, await invoke<RoomMessage[]>("room_list", { workspace })));
}

/** Reads the room again if it was read before: a deleted session's messages went with it, or came
 *  back with it (room.rs). */
export function refreshRoom(workspace: string): void {
  if (rooms.has(roomKey(workspace))) void loadRoom(workspace).catch((e) => console.warn("[room] couldn't read it:", e));
}

/** The room, read from disk the first time. */
export async function ensureRoom(workspace: string): Promise<RoomMessage[]> {
  if (!rooms.has(roomKey(workspace))) await loadRoom(workspace);
  return roomMessages(workspace);
}

/** The room as read so far, oldest first. */
export function roomMessages(workspace: string): RoomMessage[] {
  return rooms.get(roomKey(workspace)) ?? NONE;
}

export async function addRoomMessage(workspace: string, message: RoomMessage): Promise<void> {
  const key = roomKey(workspace);
  await ensureRoom(workspace);
  publish(key, [...roomMessages(workspace), message]);
  if (!isTauri) return;
  try {
    await inLine(key, () => invoke("room_add", { workspace, message }));
  } catch (err) {
    // Not saved, so not sent: it doesn't stay on screen as if it were.
    publish(key, roomMessages(workspace).filter((m) => m.id !== message.id));
    throw err;
  }
}

/** `session`'s agent read these messages (or was told those agreements were dropped). */
export async function markRoomRead(workspace: string, ids: string[], session: string): Promise<void> {
  if (!ids.length) return;
  const set = new Set(ids);
  publish(
    roomKey(workspace),
    roomMessages(workspace).map((m) =>
      set.has(m.id)
        ? { ...m, readBy: m.readBy.includes(session) ? m.readBy : [...m.readBy, session], untold: m.untold?.filter((s) => s !== session) }
        : m,
    ),
  );
  if (isTauri) await inLine(roomKey(workspace), () => invoke("room_mark_read", { workspace, ids, session }));
}

/** Makes a message an agreement in force, or drops it: whoever had read it is then told. */
export async function setRoomAgreement(workspace: string, id: string, on: boolean): Promise<boolean> {
  const message = roomMessages(workspace).find((m) => m.id === id);
  if (!message || (message.agreement ?? false) === on) return false;
  publish(
    roomKey(workspace),
    roomMessages(workspace).map((m) => (m.id === id ? { ...m, agreement: on, untold: on ? [] : [...m.readBy] } : m)),
  );
  if (isTauri) await inLine(roomKey(workspace), () => invoke("room_set_agreement", { workspace, id, on }));
  return true;
}

export function subscribeRooms(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The room's messages for the UI, read from disk when shown and when the window comes back. */
export function useRoom(workspace: string | null): RoomMessage[] {
  const messages = useSyncExternalStore(subscribeRooms, () => (workspace ? roomMessages(workspace) : NONE));
  useEffect(() => {
    if (!workspace) return;
    const read = () => void loadRoom(workspace).catch((e) => console.warn("[room] couldn't read it:", e));
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [workspace]);
  return messages;
}

export function resetRoomsForTests(): void {
  rooms.clear();
  lines.clear();
  for (const l of [...listeners]) l();
}
