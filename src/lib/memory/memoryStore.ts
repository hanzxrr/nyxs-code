import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import { sessionBridge } from "@/lib/sessionBridge";
import { loadWorkspace } from "@/lib/workspace";
import { topicKey } from "./names";

// The project's notes (src-tauri/src/agent/memories.rs) and their latest changes, which the
// chat shows under the work, with Undo.

export type NoteType = "user" | "feedback" | "project" | "reference";
export const NOTE_TYPES: readonly NoteType[] = ["user", "feedback", "project", "reference"];

export interface MemoryChange {
  id: string;
  at: number;
  chat: string | null;
  topic: string;
  title: string;
  action: "saved" | "updated" | "forgotten";
  /** The note's line in the index and its text; those it had, for one removed. */
  description: string;
  text: string;
  /** The notes it took the place of. */
  replaced: { topic: string; title: string }[];
  /** The note's file, while there is one. */
  path: string | null;
  undone: boolean;
}

export interface SimilarNote {
  topic: string;
  description: string;
}

/** A note about the project nobody has checked for a long time. */
export interface DueNote {
  topic: string;
  days: number;
}

export interface MemoryReview {
  similar: SimilarNote[];
  due: DueNote[];
}

export interface NoteInput {
  topic: string;
  title: string;
  description: string;
  type: string;
  text: string;
  replaces: string[];
}

let changes: readonly MemoryChange[] = [];
const loaded = new Set<string>();
const listeners = new Set<() => void>();

function keep(list: readonly MemoryChange[]): void {
  const ids = new Set(list.map((c) => c.id));
  changes = [...changes.filter((c) => !ids.has(c.id)), ...list];
  listeners.forEach((l) => l());
}

async function refresh(workspace: string): Promise<void> {
  keep(await invoke<MemoryChange[]>("nyxs_memory_changes", { workspace }));
}

export async function saveNote(workspace: string, note: NoteInput, chat?: string): Promise<MemoryReview & { change: MemoryChange }> {
  const saved = await invoke<MemoryReview & { change: MemoryChange }>("nyxs_memory_save", { workspace, note, chat: chat ?? null });
  keep([saved.change]);
  return saved;
}

export async function forgetNote(workspace: string, topic: string, chat?: string): Promise<MemoryChange> {
  const change = await invoke<MemoryChange>("nyxs_memory_forget", { workspace, topic, chat: chat ?? null });
  keep([change]);
  return change;
}

/** A note's whole text, or the index without a topic. */
export const recallNote = (workspace: string, topic?: string): Promise<string> => invoke<string>("nyxs_memory_recall", { workspace, topic: topic ?? null });

/** What to look at after Claude Code wrote a note with its own tools; empty for any other file. */
export const reviewNote = (workspace: string, path: string): Promise<MemoryReview> => invoke<MemoryReview>("nyxs_memory_review", { workspace, path });

/** The folder a chat works in, else the one open in the app. */
export function workspaceOfChat(chat: string | undefined): string | null {
  return (chat ? sessionBridge()?.workspaceOf?.(chat) : null) ?? loadWorkspace();
}

/** Undoes a change. False when its notes were changed since, so they stay as they are. */
export async function undoChange(chat: string | undefined, id: string): Promise<boolean> {
  const workspace = workspaceOfChat(chat);
  if (!workspace) return false;
  const done = await invoke<boolean>("nyxs_memory_undo", { workspace, id });
  await refresh(workspace);
  return done;
}

/** The change a call made: the chat's latest one of that kind on that topic. */
export function changeFor(list: readonly MemoryChange[], chat: string | undefined, ref: string): MemoryChange | undefined {
  const at = ref.indexOf(":");
  const forgotten = ref.slice(0, at) === "forget";
  const topic = ref.slice(at + 1);
  return list
    .filter((c) => (c.action === "forgotten") === forgotten && topicKey(c.topic) === topic && (!chat || !c.chat || c.chat === chat))
    .reduce<MemoryChange | undefined>((last, c) => (last && last.at >= c.at ? last : c), undefined);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const snapshot = () => changes;

/** The latest changes to the notes, read from disk the first time a chat's project shows one. */
export function useMemoryChanges(chat: string | undefined): readonly MemoryChange[] {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    const workspace = workspaceOfChat(chat);
    if (!workspace || loaded.has(workspace)) return;
    loaded.add(workspace);
    void refresh(workspace).catch(() => loaded.delete(workspace));
  }, [chat]);
  return list;
}
