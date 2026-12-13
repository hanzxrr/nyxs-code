import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { Chat } from "@/lib/chatStore";
import { onBeforeClose } from "@/lib/beforeClose";
import { saveSession, sessionWritesDone } from "@/lib/sessionStorage";

const SAVE_DELAY_MS = 900;
const MAX_SAVE_WAIT_MS = 5000;

/** Chats exactly as they were read from disk. */
const asOnDisk = new WeakSet<Chat>();

/** Marks a chat just read from its session as already saved: opening a session used to write
 *  it back unchanged, which moved it to the top of Recents as "now" and could write a session
 *  being deleted back to disk. */
export function markChatAsOnDisk(chat: Chat): void {
  asOnDisk.add(chat);
}

/** Sessions shown with only the end of their transcript while the rest is read: a save then
 *  would write the session back without its older messages. */
const partlyLoaded = new Set<string>();

/** Holds the saves of a session shown before its whole transcript is read; the returned
 *  function lets them go again. */
export function holdSessionSaves(sessionId: string): () => void {
  partlyLoaded.add(sessionId);
  return () => partlyLoaded.delete(sessionId);
}

/** A save that failed (a full disk, a remote machine that's off) is tried again after this long. */
const RETRY_MS = 10_000;

interface Waiting {
  /** When the oldest change not saved yet was made. */
  since: number;
  timer: ReturnType<typeof setTimeout>;
}

/** Saves each chat as its project's session a moment after it changes, and at least every few
 *  seconds while it keeps changing: each chunk of a reply is a change, and a long one put the save
 *  off until it ended. Not only the open chat: one left while its reply was running stayed out of
 *  its session until it was opened again. `onSaved` runs after a save, except those in the middle
 *  of a reply. */
export function useSessionAutosave({
  ready,
  chats,
  activeId,
  restorableMsgIds,
  withFileHistory,
  onSaved,
}: {
  ready: boolean;
  chats: Chat[];
  activeId: string | null;
  /** A new restore point changes what's saved with the open chat. */
  restorableMsgIds: Set<string>;
  withFileHistory: (cs: Chat[]) => Chat[];
  onSaved: () => void;
}) {
  const waitingRef = useRef<Map<string, Waiting>>(new Map());
  // Each chat as last sent to its session.
  const sentRef = useRef<Map<string, { chat: Chat; restorable: Set<string> }>>(new Map());
  // Sessions saved in this run, so already listed (or about to be) in Recents.
  const listedRef = useRef<Set<string>>(new Set());
  const latestRef = useRef({ chats, restorableMsgIds, withFileHistory, onSaved });
  // With the commit, not after it: a save in between would take the chats from before it.
  useLayoutEffect(() => {
    latestRef.current = { chats, restorableMsgIds, withFileHistory, onSaved };
  });

  const saveRef = useRef<(id: string) => Promise<void>>(async () => {});
  const save = useCallback(async (id: string): Promise<void> => {
    const { chats: now, restorableMsgIds: restorable, withFileHistory: complete } = latestRef.current;
    const waiting = waitingRef.current.get(id);
    if (waiting) clearTimeout(waiting.timer);
    waitingRef.current.delete(id);
    // As it is now: deleted, or taken out of memory, there's nothing to save.
    const live = now.find((c) => c.id === id);
    if (!live?.workspace || !live.messages.length || partlyLoaded.has(id)) return;
    const sent = { chat: live, restorable };
    sentRef.current.set(id, sent);
    // Here, not on every chunk of a reply: it serializes the whole file history.
    const chat = complete([live])[0];
    // A save mid-reply doesn't list the sessions again (every folder, then the projects' and
    // the PR badges after it): the reply's end does. A new session's first save does, so it
    // shows up in Recents.
    const relist = !live.messages.some((m) => m.streaming) || !listedRef.current.has(id);
    listedRef.current.add(id);
    const saved = await saveSession(live.workspace, chat, Date.now()).then(
      () => true,
      (e: unknown) => {
        console.warn(`[sessions] couldn't save ${id}, trying again:`, e);
        return false;
      },
    );
    if (saved) {
      if (relist) latestRef.current.onSaved();
      return;
    }
    // A newer save already took over, or is about to.
    if (sentRef.current.get(id) !== sent || waitingRef.current.has(id)) return;
    sentRef.current.delete(id);
    waitingRef.current.set(id, { since: Date.now(), timer: setTimeout(() => void saveRef.current(id), RETRY_MS) });
  }, []);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  useEffect(() => {
    if (!ready) return;
    const now = Date.now();
    for (const c of chats) {
      const sent = sentRef.current.get(c.id);
      const waiting = waitingRef.current.get(c.id);
      if (!c.messages.length || !c.workspace || asOnDisk.has(c) || partlyLoaded.has(c.id)) {
        if (waiting) clearTimeout(waiting.timer);
        waitingRef.current.delete(c.id);
        continue;
      }
      if (sent?.chat === c && (c.id !== activeId || sent.restorable === restorableMsgIds)) continue;
      if (waiting) clearTimeout(waiting.timer);
      const since = waiting?.since ?? now;
      const wait = Math.max(0, Math.min(SAVE_DELAY_MS, since + MAX_SAVE_WAIT_MS - now));
      waitingRef.current.set(c.id, { since, timer: setTimeout(() => void save(c.id), wait) });
    }
  }, [ready, chats, activeId, restorableMsgIds, save]);

  useEffect(() => {
    const waiting = waitingRef.current;
    const off = onBeforeClose(async () => {
      await Promise.all([...waiting.keys()].map((id) => save(id)));
      await sessionWritesDone();
    });
    return () => {
      off();
      for (const w of waiting.values()) clearTimeout(w.timer);
      waiting.clear();
    };
  }, [save]);
}
