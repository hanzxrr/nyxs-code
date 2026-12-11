import { settingsSnapshotFor } from "@/lib/settingsRuntime";

/** Settings › Your Nyxs › Memory, kept in settings.json under `memory` (beside `memory.paths`). */
export interface MemorySettings {
  /** The agent may search earlier sessions (`search_history`). */
  searchChats?: boolean;
  /** The agent offers to save what's worth remembering to NYXS.md / NYXS.local.md. */
  offerToSave?: boolean;
  /** Claude Code keeps and reads its own notes of each project (its auto memory). */
  autoMemory?: boolean;
}

const memoryOf = (ws: string | null | undefined): MemorySettings =>
  ((settingsSnapshotFor(ws).merged as { memory?: MemorySettings }).memory ?? {}) as MemorySettings;

/** Whether the agents of `ws` get the earlier sessions' search. On unless turned off. */
export const chatSearchEnabled = (ws: string | null | undefined): boolean => memoryOf(ws).searchChats ?? true;

/** Whether the agent of `ws` offers to save memories by itself. On unless turned off. */
export const offerToSaveEnabled = (ws: string | null | undefined): boolean => memoryOf(ws).offerToSave ?? true;

/** Whether Claude Code sessions of `ws` keep their auto memory. On unless turned off. */
export const autoMemoryEnabled = (ws: string | null | undefined): boolean => memoryOf(ws).autoMemory ?? true;
