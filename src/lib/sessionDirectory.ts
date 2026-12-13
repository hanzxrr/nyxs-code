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
  /** While it waits: what it asks, the permissions ("Run: git push") or the question with its
   *  options. */
  asks?: string;
  /** Not working, and its last reply ends asking the person something: that question. */
  question?: string;
}

/** What each session waiting on the user asks, by session id: its permission requests (their
 *  labels) and its open question with the options offered. */
export function waitingAsks(
  pending: readonly { chatId: string; label: string }[],
  question: { chatId: string; questions: readonly { question: string; options?: readonly { label: string }[] }[] } | null,
): Map<string, string> {
  const out = new Map<string, string[]>();
  const add = (id: string, text: string) => out.set(id, [...(out.get(id) ?? []), text]);
  for (const p of pending) add(p.chatId, `Permission: ${p.label}`);
  for (const q of question?.questions ?? []) {
    const options = q.options?.map((o) => o.label).filter(Boolean) ?? [];
    add(question!.chatId, `Question: ${q.question}${options.length ? ` (options: ${options.join(" / ")})` : ""}`);
  }
  return new Map([...out].map(([id, list]) => [id, list.join("; ")]));
}

/** The question a finished reply ends with, if its last sentence asks the person something. */
export function questionAtEnd(text: string): string | undefined {
  // Its end only (it runs on every chat as replies stream), without the markers that place the
  // chat's cards (tools, reasoning).
  const plain = text.slice(-3000).replace(/⟦([A-Z_]+)⟧[\s\S]*?⟦\/\1⟧/g, " ").replace(/⟦[^⟧]*⟧/g, " ").replace(/[*_`#>]/g, "").trim();
  if (!/[?？]\s*$/.test(plain)) return undefined;
  const tail = plain.slice(-400);
  const start = Math.max(tail.lastIndexOf(". ", tail.length - 2), tail.lastIndexOf("\n", tail.length - 2), tail.lastIndexOf("! ", tail.length - 2));
  const q = tail.slice(start + 1).trim();
  return q.length > 200 ? `…${q.slice(-200)}` : q || undefined;
}

let entries: DirectoryEntry[] = [];
const listeners = new Set<() => void>();

export function setSessionDirectory(next: DirectoryEntry[]): void {
  const same = next.length === entries.length && next.every((e, i) => {
    const p = entries[i];
    return (
      p.id === e.id && p.title === e.title && p.parentId === e.parentId && p.working === e.working && p.waiting === e.waiting && p.activity === e.activity && p.asks === e.asks && p.question === e.question
    );
  });
  if (same) return;
  entries = next;
  for (const l of [...listeners]) l();
}

/** The sessions as published now, outside React (a voice call's tools read it). */
export function sessionDirectory(): DirectoryEntry[] {
  return entries;
}

export function subscribeSessionDirectory(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSessionDirectory(): DirectoryEntry[] {
  return useSyncExternalStore(subscribeSessionDirectory, () => entries);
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
