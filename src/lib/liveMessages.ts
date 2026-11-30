import { useCallback, useSyncExternalStore } from "react";
import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";

/** The replies being written, by chat and message. While a reply streams, its ticks land here
 *  instead of in the chats' state (`useChatStore`'s `patchMessage`): only its row in the
 *  transcript (`useLiveMessage`) re-renders, not the whole app. The store folds them into the
 *  state now and then and before any other change, and its `liveChatsRef` sees them, so every
 *  reader of the chats still gets the latest text. A reply that is here is newer than its copy
 *  in the state. */
export type LiveMessages = ReadonlyMap<string, ChatMessage>;

const live = new Map<string, ChatMessage>();
const listeners = new Map<string, Set<() => void>>();
let version = 0;

const keyOf = (chatId: string, msgId: string) => `${chatId}\n${msgId}`;
const chatOfKey = (key: string) => key.slice(0, key.indexOf("\n"));

function notify(key: string) {
  for (const fn of [...(listeners.get(key) ?? [])]) fn();
}

export function liveMessageOf(chatId: string, msgId: string): ChatMessage | undefined {
  return live.get(keyOf(chatId, msgId));
}

/** Changes a live reply (only one that is still streaming belongs here). */
export function setLiveMessage(chatId: string, msgId: string, message: ChatMessage): void {
  const key = keyOf(chatId, msgId);
  live.set(key, message);
  version++;
  notify(key);
}

/** Changes on every live update: what a cache of `withLiveMessages` is keyed by. */
export function liveMessagesVersion(): number {
  return version;
}

/** The live replies now, for a state update to fold in: taken when the update is asked for, so
 *  the updater stays pure (React may run it more than once). */
export function snapshotLiveMessages(): LiveMessages {
  return live.size ? new Map(live) : EMPTY;
}
const EMPTY: LiveMessages = new Map();

/** `chats` with each reply in `replies` (the live ones by default) in place of its copy there.
 *  The same array, and the same chat objects, where none applies. */
export function withLiveMessages(chats: Chat[], replies: LiveMessages = live): Chat[] {
  if (!replies.size) return chats;
  const byChat = new Map<string, Map<string, ChatMessage>>();
  for (const [key, message] of replies) {
    const chatId = chatOfKey(key);
    let msgs = byChat.get(chatId);
    if (!msgs) byChat.set(chatId, (msgs = new Map()));
    msgs.set(message.id, message);
  }
  let changed = false;
  const out = chats.map((c) => {
    const msgs = byChat.get(c.id);
    if (!msgs) return c;
    let touched = false;
    const messages = c.messages.map((m) => {
      const lm = msgs.get(m.id);
      // A reply the state already holds as finished keeps that: its live copy is a leftover
      // from before it finished. An update asked for in the same moment as the one that ended
      // the turn carries a snapshot taken before the store emptied, and folding that copy in
      // put the reply back to "Working…" for good.
      if (!lm || lm === m || !m.streaming) return m;
      touched = true;
      return lm;
    });
    if (!touched) return c;
    changed = true;
    return { ...c, messages };
  });
  return changed ? out : chats;
}

/** Forgets every live reply, once the state holds them all; their rows go back to it. */
export function clearLiveMessages(): void {
  if (!live.size) return;
  const keys = [...live.keys()];
  live.clear();
  version++;
  for (const key of keys) notify(key);
}

/** `message` as it is now: its live copy while it streams. A transcript row re-renders on each
 *  of its ticks without the app above it. */
export function useLiveMessage(chatId: string | undefined, message: ChatMessage): ChatMessage {
  const key = chatId ? keyOf(chatId, message.id) : "";
  const subscribe = useCallback(
    (fn: () => void) => {
      if (!key) return () => {};
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(fn);
      return () => {
        set.delete(fn);
        if (!set.size) listeners.delete(key);
      };
    },
    [key],
  );
  const current = useSyncExternalStore(subscribe, () => (key ? live.get(key) : undefined));
  // Finished in the state: a live copy left over from before is never shown over it.
  return current && message.streaming ? current : message;
}
