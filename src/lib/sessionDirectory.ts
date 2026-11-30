import { useEffect, useRef, useSyncExternalStore } from "react";

/** The user's sessions as the chat's cards show them (a session an agent created, a message
 *  from another session): their titles, which one started which, and which are at work. The
 *  app publishes it; cards read it and open a session through openSession. */
export interface DirectoryEntry {
  id: string;
  title: string;
  parentId?: string;
  working: boolean;
  /** Waiting on the user: a permission or a question. */
  waiting?: boolean;
  /** What it is doing now, while it works: its latest step. */
  activity?: string;
}

let entries: DirectoryEntry[] = [];
const listeners = new Set<() => void>();

export function setSessionDirectory(next: DirectoryEntry[]): void {
  const same = next.length === entries.length && next.every((e, i) => {
    const p = entries[i];
    return p.id === e.id && p.title === e.title && p.parentId === e.parentId && p.working === e.working && p.waiting === e.waiting && p.activity === e.activity;
  });
  if (same) return;
  entries = next;
  for (const l of [...listeners]) l();
}

export function useSessionDirectory(): DirectoryEntry[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => entries,
  );
}

const TOOL_RE = /^⟦TOOL⟧[^⟦]*⟦SEP⟧([^⟦]*)⟦SEP⟧([^⟦]*)⟦\/TOOL⟧/;

/** A reply's latest step, from the tool markers in its text: "Read src/App.tsx". */
export function latestStep(content: string): string | undefined {
  const at = content.lastIndexOf("⟦TOOL⟧");
  if (at < 0) return undefined;
  const m = TOOL_RE.exec(content.slice(at));
  if (!m) return undefined;
  const step = `${m[1].trim()} ${m[2].replace(/\s+/g, " ").trim()}`.trim();
  return step.length > 120 ? `${step.slice(0, 119)}…` : step || undefined;
}

/** The session `parentId` created with this title (the newest, if there are several). */
export function findCreatedSession(list: DirectoryEntry[], parentId: string | undefined, title: string): DirectoryEntry | undefined {
  if (!parentId) return undefined;
  const wanted = title.trim().toLowerCase();
  return list.find((e) => e.parentId === parentId && e.title.trim().toLowerCase() === wanted);
}

export const OPEN_SESSION_EVENT = "nyxs:open-session";

/** Opens a session, as a click on it in Recents does. */
export function openSession(id: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_SESSION_EVENT, { detail: id }));
}

/** The app's side: publishes its sessions and opens the one a card asks for. */
export function useSessionDirectoryHost(list: DirectoryEntry[], open: (id: string) => void): void {
  useEffect(() => setSessionDirectory(list), [list]);
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; });
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id) openRef.current(id);
    };
    window.addEventListener(OPEN_SESSION_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SESSION_EVENT, onOpen);
  }, []);
}
