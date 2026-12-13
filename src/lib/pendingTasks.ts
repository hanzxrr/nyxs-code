import { useEffect, useMemo, useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";

// The tasks an agent proposed instead of starting them (ProposeTask), per folder. The chat shows
// each as a card (ProposedTaskCard) and the ones still pending wait in the sidebar's list
// (PendingTasksList). The backend keeps them in the project's data folder for 30 days
// (src-tauri/src/pending_tasks.rs); this module mirrors each folder's list once read.

/** `here`: sent to the open session (`takenBy`). `done`: an agent found it solved (ResolveTask). */
export type PendingTaskStatus = "pending" | "started" | "here" | "dismissed" | "done";

export interface PendingTask {
  id: string;
  title: string;
  /** What the session that takes it is told. */
  message: string;
  /** The session that proposed it. */
  fromSession?: string;
  createdAt: number;
  status: PendingTaskStatus;
  /** The session it was sent to, or the one that marked it done. */
  takenBy?: string;
  handledAt?: number;
}

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const NO_TASKS: PendingTask[] = [];

const lists = new Map<string, PendingTask[]>();
const loading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function publish(workspace: string, list: PendingTask[]): void {
  lists.set(workspace, list);
  for (const l of [...listeners]) l();
}

/** Reads the folder's list from disk (again). */
export function loadPendingTasks(workspace: string): Promise<void> {
  if (!isTauri) return Promise.resolve();
  const running = loading.get(workspace);
  if (running) return running;
  const next = invoke<PendingTask[]>("pending_tasks_list", { workspace })
    .then((list) => publish(workspace, list))
    .catch(() => undefined)
    .finally(() => loading.delete(workspace));
  loading.set(workspace, next);
  return next;
}

/** Adds a proposal to the folder's list, pending. */
export async function addPendingTask(workspace: string, task: Omit<PendingTask, "status" | "handledAt" | "takenBy">): Promise<void> {
  const added: PendingTask = { ...task, status: "pending" };
  publish(workspace, [added, ...(lists.get(workspace) ?? []).filter((t) => t.id !== task.id)]);
  if (isTauri) await invoke("pending_tasks_add", { workspace, task: added });
}

/** Marks how a proposal was handled, and by which session when it was one. */
export async function setPendingTaskStatus(workspace: string, id: string, status: PendingTaskStatus, by?: string): Promise<void> {
  const list = lists.get(workspace);
  const handled = status === "pending" ? { handledAt: undefined, takenBy: undefined } : { handledAt: Date.now(), takenBy: by };
  if (list) publish(workspace, list.map((t) => (t.id === id ? { ...t, status, ...handled } : t)));
  if (isTauri) await invoke("pending_tasks_set_status", { workspace, id, status, by: by ?? null }).catch(() => undefined);
}

/** The folder's tasks nobody has taken, as last read. */
export function pendingTasksOf(workspace: string): PendingTask[] {
  return (lists.get(workspace) ?? NO_TASKS).filter((t) => t.status === "pending");
}

/** A task's title by its id, in any folder read so far. */
export function taskTitleOf(id: string): string | undefined {
  for (const list of lists.values()) {
    const task = list.find((t) => t.id === id);
    if (task) return task.title;
  }
  return undefined;
}

/** The proposal a session made under this title, in any folder read so far (the newest). */
export function findProposal(fromSession: string | undefined, title: string): { workspace: string; task: PendingTask } | null {
  const wanted = title.trim().toLowerCase();
  let found: { workspace: string; task: PendingTask } | null = null;
  for (const [workspace, list] of lists) {
    for (const task of list) {
      if (task.fromSession !== fromSession || task.title.trim().toLowerCase() !== wanted) continue;
      if (!found || task.createdAt > found.task.createdAt) found = { workspace, task };
    }
  }
  return found;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `findProposal`, kept up to date. The task and its folder are the snapshots (a task is replaced
 *  when it changes), since the React Compiler would keep a plain call's first answer. */
export function useProposal(fromSession: string | undefined, title: string): { workspace: string; task: PendingTask } | null {
  const task = useSyncExternalStore(subscribe, () => findProposal(fromSession, title)?.task ?? null);
  const workspace = useSyncExternalStore(subscribe, () => findProposal(fromSession, title)?.workspace ?? null);
  return useMemo(() => (task && workspace !== null ? { workspace, task } : null), [task, workspace]);
}

/** The folder's proposals, newest first, read from disk when the folder changes. */
export function usePendingTasks(workspace: string | null): PendingTask[] {
  useEffect(() => {
    if (workspace) void loadPendingTasks(workspace);
  }, [workspace]);
  return useSyncExternalStore(subscribe, () => (workspace ? lists.get(workspace) ?? NO_TASKS : NO_TASKS));
}
