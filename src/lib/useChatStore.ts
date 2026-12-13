import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject, type SetStateAction } from "react";
import type { ChatMessage } from "@/components/Message";
import {
  clearLiveMessages,
  liveMessageOf,
  liveMessagesVersion,
  setLiveMessage,
  snapshotLiveMessages,
  withLiveMessages,
  type LiveMessages,
} from "@/lib/liveMessages";
import { onBeforeClose } from "@/lib/beforeClose";
import { chatIndexJson, chatWritesDone, loadChatIndex, loadChatMessages, saveChatFile, saveChatIndex, type Chat } from "@/lib/chatStore";
import {
  deserializeFileHistory,
  emptyFileHistoryState,
  serializeFileHistory,
  type FileHistoryState,
  type SerializedFileHistory,
} from "@/lib/fileHistory";
import { conversationSig, mergeSessionCopies } from "@/lib/sessionMerge";
import { pullSession, readSession } from "@/lib/sessionStorage";
import {
  adoptReadSession,
  mergeApplied,
  noteMerged,
  onSyncedTranscript,
  setSessionMerger,
  setSyncedTranscript,
  syncedTranscript,
  type SyncedTranscript,
} from "@/lib/sessionSync";
import { holdSessionSaves, markChatAsOnDisk } from "@/lib/useSessionAutosave";
import { loadWorkspace } from "@/lib/workspace";

const SAVE_DELAY_MS = 800;
const MAX_SAVE_WAIT_MS = 5000;
/** How often a chat with a reply in progress is saved here. */
const STREAMING_SAVE_EVERY_MS = 15_000;
/** The chats opened last whose messages stay in memory, the open one among them. */
const KEEP_LOADED = 4;
/** How long a chat must be unchanged on disk before its messages leave memory. */
const UNLOAD_IDLE_MS = 2 * 60_000;

/** How often a reply being written reaches the chats' state (its row gets every tick). */
const LIVE_COMMIT_MS = 1000;

/** How long sending to a chat waits for its session's transcript to be compared with this PC's
 *  copy. A remote machine that's off takes longer to fail; the comparison goes on behind. */
const PULL_WAIT_MS = 8000;
/** The open chat is compared again on coming back to it, or to the window, after this long. */
const PULL_AGAIN_MS = 30_000;
/** How soon a chat's file is saved after its session was, to note the version it comes from. */
const SYNCED_SAVE_MS = 3000;

/** A chat as last sent to its file. */
interface SavedChat {
  chat: Chat;
  fh: FileHistoryState | undefined;
  synced: SyncedTranscript | undefined;
  at: number;
}

const NO_REPLIES: LiveMessages = new Map();

/** A ref whose `current` is the chats with the replies being written folded in: what async code
 *  and stable callbacks read. Setting it sets the chats underneath. */
function liveChatsHolder(): RefObject<Chat[]> {
  let base: Chat[] = [];
  let cached: { base: Chat[]; version: number; merged: Chat[] } | null = null;
  return {
    get current() {
      const version = liveMessagesVersion();
      if (!cached || cached.base !== base || cached.version !== version) cached = { base, version, merged: withLiveMessages(base) };
      return cached.merged;
    },
    set current(next: Chat[]) {
      base = next;
    },
  };
}

/** The chats in memory and the open one, saved to disk as they change. A chat's messages are
 *  loaded from disk only when first needed (`ensureHydrated`); until then only its entry in
 *  the index is in memory. Also keeps each chat's file history, which says which messages can
 *  be reverted. */
export function useChatStore() {
  const [chats, setChatsState] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // The latest values, for async code and stable callbacks. The chats one reads the replies
  // being written too (liveMessages.ts), which the state gets only now and then.
  const [liveChatsRef] = useState(liveChatsHolder);
  const liveActiveIdRef = useRef(activeId);

  // Every change to the chats folds the live replies in first, from a snapshot taken now (the
  // updater must stay pure). Each one is numbered: once a commit holds it, the state has every
  // live reply and the live store empties. While some are still to be committed a reply's ticks go
  // through the state too, so none is applied to a copy the state is about to replace, and only
  // the first change of those folds the live replies in: they haven't changed since, and folding
  // them again undid every patch asked for in between (a turn that ended in that moment lost its
  // usage and the point its session resumes from, and any text not yet committed).
  const asked = useRef({ last: 0, held: 0, by: new WeakMap<Chat[], number>() });
  // The merges asked of the state (sessionSync) and not held yet, by session, with their number.
  const mergesRef = useRef<Map<string, number>>(new Map());
  const setChats = useCallback((action: SetStateAction<Chat[]>) => {
    const replies = asked.current.held === asked.current.last ? snapshotLiveMessages() : NO_REPLIES;
    const n = ++asked.current.last;
    const by = asked.current.by;
    setChatsState((prev) => {
      const current = withLiveMessages(prev, replies);
      const next = typeof action === "function" ? action(current) : action;
      by.set(next, n);
      return next;
    });
  }, []);
  useLayoutEffect(() => {
    liveChatsRef.current = chats;
    liveActiveIdRef.current = activeId;
    const n = asked.current.by.get(chats);
    if (n !== undefined && n > asked.current.held) {
      asked.current.held = n;
      clearLiveMessages();
      for (const [id, at] of mergesRef.current) {
        if (at > n) continue;
        mergesRef.current.delete(id);
        mergeApplied(id);
      }
    }
  });

  // While a reply streams, its ticks reach only its row; the app gets them every
  // LIVE_COMMIT_MS, and at once when it stops streaming or anything else changes.
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (commitTimer.current) clearTimeout(commitTimer.current);
  }, []);
  const patchMessage = useCallback((chatId: string, msgId: string, fn: (m: ChatMessage) => ChatMessage) => {
    const settled = asked.current.held === asked.current.last;
    const cur = settled
      ? liveMessageOf(chatId, msgId) ?? liveChatsRef.current.find((c) => c.id === chatId)?.messages.find((m) => m.id === msgId)
      : undefined;
    if (cur?.streaming) {
      const next = fn(cur);
      if (next.streaming) {
        setLiveMessage(chatId, msgId, next);
        if (!commitTimer.current) {
          commitTimer.current = setTimeout(() => {
            commitTimer.current = null;
            if (snapshotLiveMessages().size) setChats((cs) => cs);
          }, LIVE_COMMIT_MS);
        }
        return;
      }
    }
    setChats((prev) =>
      prev.map((c) => (c.id === chatId ? { ...c, messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) } : c)),
    );
  }, [liveChatsRef, setChats]);

  const fhRef = useRef<Map<string, FileHistoryState>>(new Map());
  const [restorableMsgIds, setRestorableMsgIds] = useState<Set<string>>(() => new Set());
  const updateFileHistory = useCallback(
    (chatId: string, updater: (prev: FileHistoryState) => FileHistoryState) => {
      const prev = fhRef.current.get(chatId) ?? emptyFileHistoryState();
      const next = updater(prev);
      if (next === prev) return;
      fhRef.current.set(chatId, next);

      const ids = new Set<string>();
      for (const state of fhRef.current.values()) {
        for (const snap of state.snapshots) ids.add(snap.messageId);
      }
      setRestorableMsgIds(ids);
    },
    [],
  );
  const fhUpdater = useCallback(
    (chatId: string) => (updater: (prev: FileHistoryState) => FileHistoryState) => updateFileHistory(chatId, updater),
    [updateFileHistory],
  );
  /** Takes in the file history saved with a chat read from disk. */
  const adoptFileHistory = useCallback((chatId: string, saved: SerializedFileHistory) => {
    const state = deserializeFileHistory(saved);
    fhRef.current.set(chatId, state);
    if (!state.snapshots.length) return;
    setRestorableMsgIds((prev) => {
      const next = new Set(prev);
      for (const s of state.snapshots) next.add(s.messageId);
      return next;
    });
  }, []);
  const withFileHistory = useCallback(
    (cs: Chat[]): Chat[] =>
      cs.map((c) => {
        const fh = fhRef.current.get(c.id);
        return fh ? { ...c, fileHistory: serializeFileHistory(fh) } : c;
      }),
    [],
  );

  // Chats whose messages are in memory. A chat created in this run is, from the start.
  const hydratedRef = useRef<Set<string>>(new Set());
  const hydratingRef = useRef<Map<string, Promise<ChatMessage[]>>>(new Map());

  // What a session's transcript has that the chat here doesn't, put in the chat (sessionSync).
  useEffect(() => {
    setSessionMerger((id, saved, base) => {
      const before = liveChatsRef.current.find((c) => c.id === id);
      if (!before || !hydratedRef.current.has(id)) return;
      const after = mergeSessionCopies(before, saved, base);
      if (after === before) return;
      noteMerged(id, before.messages);
      const whole = conversationSig(after.messages) === conversationSig(saved.messages);
      if (whole) markChatAsOnDisk(after);
      if (saved.fileHistory && after.fileHistory === saved.fileHistory && (whole || !fhRef.current.has(id))) adoptFileHistory(id, saved.fileHistory);
      setChats((prev) => prev.map((c) => (c.id !== id ? c : c === before ? after : mergeSessionCopies(c, saved, base))));
      mergesRef.current.set(id, asked.current.last);
      liveChatsRef.current = liveChatsRef.current.map((c) => (c.id === id ? after : c));
    });
    return () => setSessionMerger(null);
  }, [adoptFileHistory, liveChatsRef, setChats]);

  const pulledAtRef = useRef<Map<string, number>>(new Map());
  /** Compares the chat with its session's transcript, which another PC may have gone on with, and
   *  has what only this copy holds saved there. Never rejects: the chat stays as it is here when
   *  the transcript can't be read, and its next save compares them again. */
  const pull = useCallback((id: string, workspace: string): Promise<void> => {
    pulledAtRef.current.set(id, Date.now());
    const work = pullSession(workspace, id)
      .catch((e: unknown) => console.warn(`[sessions] ${id} couldn't be compared with its transcript`, e))
      .then(() => {
        const c = liveChatsRef.current.find((x) => x.id === id);
        if (!c?.messages.length || conversationSig(c.messages) === syncedTranscript(id)?.sig) return;
        // A new object: the one shown is marked as already saved.
        setChats((prev) => prev.map((x) => (x.id === id ? { ...x } : x)));
      });
    return Promise.race([work, new Promise<void>((r) => setTimeout(r, PULL_WAIT_MS))]);
  }, [liveChatsRef, setChats]);

  /** The chat's messages, once they are in memory and compared with its session's transcript.
   *  `onShown`: this PC's copy is already on screen. */
  const ensureHydrated = useCallback((id: string, onShown?: () => void): Promise<ChatMessage[]> => {
    const messagesNow = () => liveChatsRef.current.find((x) => x.id === id)?.messages ?? [];
    const existing = hydratingRef.current.get(id);
    if (existing) return existing;
    if (hydratedRef.current.has(id)) return Promise.resolve(messagesNow());
    // Promise chains here, not try/finally: the React Compiler can't compile those yet.
    const p = loadChatMessages(id)
      .then(({ messages, fileHistory, synced, failed }) => {
        // Left unhydrated, its file isn't saved over with no messages; the next open retries.
        if (failed) return [];
        if (fileHistory) adoptFileHistory(id, fileHistory);
        const current = liveChatsRef.current.find((c) => c.id === id);
        const shown = current && { ...current, messages, fileHistory };
        const workspace = current?.workspace;
        // Saved only if the comparison below finds something to save.
        if (shown && workspace) markChatAsOnDisk(shown);
        setSyncedTranscript(id, synced);
        setChats((prev) => prev.map((c) => (c.id !== id ? c : c === current && shown ? shown : { ...c, messages, fileHistory })));
        // Async code that awaited this reads the live list next, before React commits: it must
        // see the messages, or a message added now replaces the whole transcript.
        liveChatsRef.current = liveChatsRef.current.map((c) => (c.id === id && shown ? shown : c));
        hydratedRef.current.add(id);
        onShown?.();
        return workspace ? pull(id, workspace).then(messagesNow) : messages;
      })
      .finally(() => {
        hydratingRef.current.delete(id);
      });
    hydratingRef.current.set(id, p);
    return p;
  }, [adoptFileHistory, liveChatsRef, pull, setChats]);

  // A chat left open here while its session went on in another PC: coming back to it, or to the
  // window, brings what it missed. Sends wait for it like for a chat being loaded.
  useEffect(() => {
    if (!activeId) return;
    const again = () => {
      const c = liveChatsRef.current.find((x) => x.id === activeId);
      if (!c?.workspace || !hydratedRef.current.has(activeId) || hydratingRef.current.has(activeId)) return;
      if (c.messages.some((m) => m.streaming)) return;
      const last = pulledAtRef.current.get(activeId);
      if (last === undefined) pulledAtRef.current.set(activeId, Date.now());
      if (last === undefined || Date.now() - last < PULL_AGAIN_MS) return;
      const p = pull(activeId, c.workspace)
        .then(() => liveChatsRef.current.find((x) => x.id === activeId)?.messages ?? [])
        .finally(() => {
          hydratingRef.current.delete(activeId);
        });
      hydratingRef.current.set(activeId, p);
    };
    again();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [activeId, liveChatsRef, pull]);

  /** Opens a saved session read from disk as the open chat. A long one shows with its last page
   *  as soon as that's read, instead of after the whole transcript; until the rest is in, it isn't
   *  saved (a save would drop its older messages) and `ensureHydrated`, which sends and wakes
   *  await, waits for it. False when there's no such session. */
  const openSession = useCallback(
    async (workspace: string, sessionId: string): Promise<boolean> => {
      const pending = hydratingRef.current.get(sessionId);
      if (pending) {
        await pending;
        if (!liveChatsRef.current.some((c) => c.id === sessionId)) return false;
        setActiveId(sessionId);
        return true;
      }
      const put = (chat: Chat) => {
        const swap = (cs: Chat[]) => (cs.some((c) => c.id === chat.id) ? cs.map((c) => (c.id === chat.id ? chat : c)) : [chat, ...cs]);
        setChats(swap);
        liveChatsRef.current = swap(liveChatsRef.current);
      };
      let shown: Chat | null = null;
      let release = () => {};
      let done!: (messages: ChatMessage[]) => void;
      hydratingRef.current.set(sessionId, new Promise<ChatMessage[]>((r) => { done = r; }));
      const takeBack = () => {
        if (!shown) return;
        setChats((cs) => cs.filter((c) => c.id !== sessionId));
        liveChatsRef.current = liveChatsRef.current.filter((c) => c.id !== sessionId);
        if (liveActiveIdRef.current === sessionId) setActiveId(null);
      };
      return readSession(workspace, sessionId, (tail) => {
        release = holdSessionSaves(sessionId);
        shown = { ...tail, workspace };
        markChatAsOnDisk(shown);
        put(shown);
        setActiveId(sessionId);
      })
        .then((loaded) => {
          if (!loaded) {
            takeBack();
            done([]);
            return false;
          }
          const current = liveChatsRef.current.find((c) => c.id === sessionId);
          // What changed while the rest was read (its model, its mode) stays, and is saved now.
          const changed = !!current && current !== shown;
          const chat: Chat = changed ? { ...current, messages: loaded.messages, fileHistory: loaded.fileHistory } : { ...loaded, workspace };
          if (!changed) markChatAsOnDisk(chat);
          adoptReadSession(loaded);
          pulledAtRef.current.set(sessionId, Date.now());
          if (chat.fileHistory) adoptFileHistory(sessionId, chat.fileHistory);
          hydratedRef.current.add(sessionId);
          put(chat);
          done(chat.messages);
          setActiveId(sessionId);
          return true;
        })
        .catch((e: unknown) => {
          takeBack();
          done([]);
          throw e;
        })
        .finally(() => {
          release();
          hydratingRef.current.delete(sessionId);
        });
    },
    [adoptFileHistory, liveChatsRef, setChats],
  );

  // The chats shown in a pane (both of a split view), which keep their messages in memory.
  const shownRef = useRef<string[]>([]);
  const keepShown = useCallback((ids: string[]) => {
    shownRef.current = ids;
  }, []);

  // The saved chats, and the open one if it belongs to the open folder.
  const [chatsReady, setChatsReady] = useState(false);
  // The index on disk couldn't be read: this run doesn't save one, or the list would be lost.
  const indexLoadFailedRef = useRef(false);
  useEffect(() => {
    (async () => {
      const { chats: saved, activeId: savedActive, failed } = await loadChatIndex();
      if (failed) indexLoadFailedRef.current = true;
      if (saved.length) {
        setChats(saved);
        // Now, not at the next commit: loading the open chat below reads its folder here.
        liveChatsRef.current = saved;
        const ws = loadWorkspace();
        const active = savedActive ? saved.find((c) => c.id === savedActive) : undefined;
        if (active && (active.workspace ?? null) === (ws ?? null)) {
          setActiveId(savedActive);
          // Not for the comparison with its transcript: a remote machine may be off.
          await new Promise<void>((shown) => void ensureHydrated(savedActive!, shown).finally(shown));
        }
      }
      setChatsReady(true);
    })();
  }, [ensureHydrated, liveChatsRef, setChats]);

  // What was last sent to disk: a chat (the object, its file history and the transcript version it
  // comes from, all replaced on every change) and the index. Writing every loaded chat on each
  // change rewrote them all.
  const savedChatsRef = useRef<Map<string, SavedChat>>(new Map());
  const savedIndexRef = useRef<string | null>(null);
  // The last save of each chat known to have reached the disk.
  const writtenChatsRef = useRef<Map<string, SavedChat>>(new Map());
  // A chat put off because it's streaming is saved by this timer if no change comes to save it.
  const streamingRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const persistChatsRef = useRef<(cs: Chat[], aid: string | null) => void>(() => {});
  const persistChats = useCallback(
    (cs: Chat[], aid: string | null, force = false) => {
      if (!indexLoadFailedRef.current) {
        const json = chatIndexJson(cs, aid);
        if (json !== savedIndexRef.current) {
          savedIndexRef.current = json;
          void saveChatIndex(cs, aid, json).then((ok) => {
            if (!ok && savedIndexRef.current === json) savedIndexRef.current = null;
          });
        }
      }
      const now = Date.now();
      let retryIn = Infinity;
      for (const c of cs) {
        if (!hydratedRef.current.has(c.id)) continue;
        const fh = fhRef.current.get(c.id);
        const last = savedChatsRef.current.get(c.id);
        const synced = syncedTranscript(c.id);
        if (last && last.chat === c && last.fh === fh && last.synced === synced) continue;
        // A reply in progress changes the chat with every chunk, and its session is saved too
        // (useSessionAutosave): this copy goes less often until the reply ends.
        if (!force && last && c.messages.some((m) => m.streaming)) {
          const wait = last.at + STREAMING_SAVE_EVERY_MS - now;
          if (wait > 0) {
            retryIn = Math.min(retryIn, wait);
            continue;
          }
        }
        const sent = { chat: c, fh, synced, at: now };
        savedChatsRef.current.set(c.id, sent);
        // A write that failed is tried again on the next save.
        void saveChatFile(withFileHistory([c])[0], synced).then((ok) => {
          if (ok) writtenChatsRef.current.set(c.id, sent);
          else if (savedChatsRef.current.get(c.id) === sent) savedChatsRef.current.delete(c.id);
        });
      }
      if (streamingRetryRef.current) clearTimeout(streamingRetryRef.current);
      streamingRetryRef.current = Number.isFinite(retryIn)
        ? setTimeout(() => {
            streamingRetryRef.current = null;
            persistChatsRef.current(liveChatsRef.current, liveActiveIdRef.current);
          }, retryIn)
        : null;
    },
    [withFileHistory, liveChatsRef],
  );
  useLayoutEffect(() => { persistChatsRef.current = persistChats; }, [persistChats]);
  // The version a chat comes from is known once its session is saved, after its own file was.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = onSyncedTranscript(() => {
      t ??= setTimeout(() => {
        t = null;
        persistChatsRef.current(liveChatsRef.current, liveActiveIdRef.current);
      }, SYNCED_SAVE_MS);
    });
    return () => {
      off();
      if (t) clearTimeout(t);
    };
  }, [liveChatsRef]);

  // Open chats used to stay in memory with every message until the app closed. Those not among
  // the last few opened go back to their state at start-up (only their entry in the index), and
  // `ensureHydrated` reads them again when something needs them. Only a chat exactly as last
  // written to disk, a while ago, goes: not one being changed, streaming, or just loaded (a turn
  // the session bridge starts loads the chat and adds to it right after). Project chats stay:
  // their cloud threads add events to them while they're closed.
  const recentRef = useRef<string[]>([]);
  useEffect(() => {
    if (!activeId) return;
    recentRef.current = [activeId, ...recentRef.current.filter((id) => id !== activeId)].slice(0, KEEP_LOADED);
    const t = setTimeout(() => {
      const keep = new Set([...recentRef.current, ...shownRef.current]);
      const now = Date.now();
      const drop = new Set<string>();
      for (const c of liveChatsRef.current) {
        if (keep.has(c.id) || c.projectId || !hydratedRef.current.has(c.id)) continue;
        if (c.messages.some((m) => m.streaming)) continue;
        const written = writtenChatsRef.current.get(c.id);
        if (!written || written.chat !== c || written.fh !== fhRef.current.get(c.id)) continue;
        if (savedChatsRef.current.get(c.id) !== written || now - written.at < UNLOAD_IDLE_MS) continue;
        drop.add(c.id);
      }
      if (!drop.size) return;
      for (const id of drop) {
        hydratedRef.current.delete(id);
        savedChatsRef.current.delete(id);
        writtenChatsRef.current.delete(id);
      }
      // Its file history stays (fhRef): it's what says which messages can be reverted.
      const unload = (c: Chat): Chat => (drop.has(c.id) ? { ...c, messages: [], fileHistory: undefined } : c);
      setChats((prev) => prev.map(unload));
      liveChatsRef.current = liveChatsRef.current.map(unload);
    }, 1000);
    return () => clearTimeout(t);
  }, [activeId, liveChatsRef, setChats]);
  // Saved once changes stop for a moment, and at least every few seconds while they don't: each
  // chunk of a reply is a change, and a long one put the save off until it ended.
  const pendingSinceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!chatsReady) return;
    const now = Date.now();
    if (pendingSinceRef.current === null) pendingSinceRef.current = now;
    const wait = Math.max(0, Math.min(SAVE_DELAY_MS, pendingSinceRef.current + MAX_SAVE_WAIT_MS - now));
    const t = setTimeout(() => {
      pendingSinceRef.current = null;
      persistChats(liveChatsRef.current, liveActiveIdRef.current);
    }, wait);
    return () => clearTimeout(t);
  }, [chatsReady, chats, activeId, restorableMsgIds, persistChats, liveChatsRef]);
  const chatsReadyRef = useRef(chatsReady);
  useLayoutEffect(() => { chatsReadyRef.current = chatsReady; }, [chatsReady]);
  useEffect(() => {
    const flush = () => {
      if (!chatsReadyRef.current) return;
      persistChats(liveChatsRef.current, liveActiveIdRef.current, true);
    };
    window.addEventListener("beforeunload", flush);
    // Closing waits for this one; a reload only has the one above, which can't wait.
    const off = onBeforeClose(() => {
      flush();
      return chatWritesDone();
    });
    return () => {
      window.removeEventListener("beforeunload", flush);
      off();
    };
  }, [persistChats, liveChatsRef]);

  return {
    chats,
    setChats,
    activeId,
    setActiveId,
    liveChatsRef,
    liveActiveIdRef,
    patchMessage,
    chatsReady,
    hydratedRef,
    ensureHydrated,
    openSession,
    keepShown,
    fhRef,
    restorableMsgIds,
    fhUpdater,
    adoptFileHistory,
    withFileHistory,
  };
}
