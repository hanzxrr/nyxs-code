import { useSyncExternalStore } from "react";
import { busyChats, subscribeBusyChats } from "@/lib/busyChats";

// Nyxs at work on a design: from a message sent with the design
// open until that chat's turn ends. The design tool reports each artboard it adds or changes, so
// the editor can follow Nyxs to it or say it's new out of view.

export interface NyxsWork {
  /** An ask about this design is running. */
  working: boolean;
  /** The artboards added or changed during it, the latest last. */
  touched: readonly string[];
  /** Goes up on every touch, so the same artboard changed again is news too. */
  seq: number;
  /** When this ask started (0 when idle): tells one ask from the next. */
  since: number;
}

interface Entry {
  chat: string | null;
  since: number;
  /** Its last news, for an entry whose chat never started working. */
  at: number;
  seenBusy: boolean;
  touched: string[];
  seq: number;
  snap: NyxsWork;
}

/** How long a message's chat has to start its turn (a new chat gets its id only then). */
export const START_MS = 10_000;
const IDLE: NyxsWork = { working: false, touched: [], seq: 0, since: 0 };
const touchListeners = new Set<(artifactId: string, board: string) => void>();
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let lastBusy: ReadonlySet<string> = new Set();
let timer: ReturnType<typeof setTimeout> | undefined;

const emit = () => {
  for (const l of [...listeners]) l();
};

/** Nyxs started on this design (a message sent with it open: `chat` is null for a chat that
 *  doesn't exist yet) or changed `board` in it. */
export function noteNyxsWork(artifactId: string, chat: string | null | undefined, board?: string, now = Date.now()): void {
  let e = entries.get(artifactId);
  if (!e || (chat && e.chat && e.chat !== chat)) {
    e = { chat: null, since: now, at: now, seenBusy: false, touched: [], seq: 0, snap: IDLE };
    entries.set(artifactId, e);
  }
  if (chat) e.chat = chat;
  if (e.chat && busyChats().has(e.chat)) e.seenBusy = true;
  if (board) {
    e.touched = [...e.touched.filter((b) => b !== board), board];
    e.seq += 1;
  }
  e.at = now;
  e.snap = { working: true, touched: e.touched, seq: e.seq, since: e.since };
  emit();
  if (board) for (const l of [...touchListeners]) l(artifactId, board);
  clearTimeout(timer);
  timer = setTimeout(() => settle(), START_MS + 50);
}

/** Ends the asks whose turn is over, and gives a new chat's id to the ask it started. */
export function settle(now = Date.now()): void {
  const busy = busyChats();
  const started = [...busy].filter((id) => !lastBusy.has(id));
  lastBusy = busy;
  let changed = false;
  for (const [id, e] of entries) {
    if (!e.chat && started.length && now - e.at < START_MS) e.chat = started[0];
    if (e.chat && busy.has(e.chat)) {
      e.seenBusy = true;
      continue;
    }
    if (e.seenBusy || now - e.at >= START_MS) {
      entries.delete(id);
      changed = true;
    }
  }
  if (changed) emit();
}

subscribeBusyChats(() => settle());

export function nyxsWorkOn(artifactId: string): NyxsWork {
  return entries.get(artifactId)?.snap ?? IDLE;
}

export function useNyxsWork(artifactId: string): NyxsWork {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => nyxsWorkOn(artifactId),
  );
}

/** Each artboard Nyxs adds or changes, as it happens (the editor follows it there). */
export function onNyxsTouch(artifactId: string, listener: (board: string) => void): () => void {
  const l = (id: string, board: string) => id === artifactId && listener(board);
  touchListeners.add(l);
  return () => touchListeners.delete(l);
}

/** For tests. */
export function resetNyxsWork(): void {
  entries.clear();
  lastBusy = new Set();
  clearTimeout(timer);
  emit();
}
