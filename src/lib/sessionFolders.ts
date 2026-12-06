import { useSyncExternalStore } from "react";

/**
 * The folders a session was given besides its project's ("Add folder" in the composer's +
 * menu, as Claude Code's `--add-dir`): the agent may read and change them like the project.
 * Kept by session id, and for a new session not sent yet by its composer's draft key
 * (`new:<folder>`), whose folders the session takes when its first message creates it.
 */

const STORAGE_KEY = "nyxs.sessionFolders.v1";
/** Sessions kept; the oldest go first. */
const MAX_SESSIONS = 300;
const NONE: readonly string[] = Object.freeze([]);

let map: Map<string, readonly string[]> | null = null;
const listeners = new Set<() => void>();

function load(): Map<string, readonly string[]> {
  if (map) return map;
  map = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as unknown;
    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (!Array.isArray(entry) || typeof entry[0] !== "string" || !Array.isArray(entry[1])) continue;
        const folders = (entry[1] as unknown[]).filter((f): f is string => typeof f === "string" && !!f);
        if (folders.length) map.set(entry[0], Object.freeze(folders));
      }
    }
  } catch {
    // Unreadable storage: the sessions start without extra folders.
  }
  return map;
}

function save(): void {
  // A draft's folders live only until its first message: they aren't kept across a restart.
  const kept = [...load()].filter(([key]) => !isDraftKey(key));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(kept.slice(-MAX_SESSIONS)));
  } catch {
    // Storage full or unavailable: the folders still hold for this run.
  }
  for (const l of listeners) l();
}

const isDraftKey = (key: string) => key.startsWith("new:");

/** The draft key of a new session in `workspace`, as the composer has it. */
export const newSessionKey = (workspace: string | null | undefined): string => `new:${workspace ?? ""}`;

const sameFolder = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

/** The extra folders of a session (or a draft), in the order they were added. */
export function sessionFolders(key: string | null | undefined): readonly string[] {
  return (key && load().get(key)) || NONE;
}

/** Adds `folder` to a session; one it already has, or its own project folder, is left out. */
export function addSessionFolder(key: string, folder: string, workspace?: string | null): void {
  const current = sessionFolders(key);
  if (current.some((f) => sameFolder(f, folder)) || (workspace && sameFolder(workspace, folder))) return;
  const m = load();
  m.delete(key);
  m.set(key, Object.freeze([...current, folder]));
  save();
}

export function removeSessionFolder(key: string, folder: string): void {
  const next = sessionFolders(key).filter((f) => f !== folder);
  const m = load();
  if (next.length) m.set(key, Object.freeze(next));
  else m.delete(key);
  save();
}

/** A new session takes the folders added to its draft before its first message. */
export function moveSessionFolders(from: string, to: string): void {
  const folders = sessionFolders(from);
  if (!folders.length) return;
  const m = load();
  m.delete(from);
  m.set(to, folders);
  save();
}

export function useSessionFolders(key: string | null | undefined): readonly string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sessionFolders(key),
  );
}

/** For tests: forget what was read from storage. */
export function resetSessionFoldersForTests(): void {
  map = null;
}
