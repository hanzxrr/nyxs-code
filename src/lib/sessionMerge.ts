import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import { messageLine } from "@/lib/messageLine";
import { latestTotals } from "@/lib/projects/projectUsage";
import { withoutOldToolImages } from "@/lib/toolImageHistory";

const hashCache = new WeakMap<ChatMessage, string>();

/** 53-bit hash of a message as saved (cyrb53). */
function messageHash(message: ChatMessage): string {
  let hash = hashCache.get(message);
  if (hash === undefined) {
    const text = messageLine(message);
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    hash = (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
    hashCache.set(message, hash);
  }
  return hash;
}

/** Identifies a conversation as it is saved: two copies with the same one hold the same. */
export function conversationSig(messages: ChatMessage[]): string {
  return withoutOldToolImages(messages).map(messageHash).join(".");
}

/** How many messages two conversations have in common from their start, by their `conversationSig`. */
export function sharedStart(a: string, b: string): number {
  if (!a || !b) return 0;
  const [x, y] = [a.split("."), b.split(".")];
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

const timeOf = (m: ChatMessage | undefined): number => m?.createdAt ?? m?.startedAt ?? 0;

/** The same message in both copies: the one still being written here, or the one that holds more
 *  (a reply saved halfway in one of them). */
function fuller(local: ChatMessage, saved: ChatMessage): ChatMessage {
  if (local.streaming) return local;
  return messageLine(saved).length > messageLine(local).length ? saved : local;
}

/** Every message of both copies. What each one added after a message they share stays together,
 *  the part that started first before the other. */
function unionOf(local: ChatMessage[], saved: ChatMessage[]): ChatMessage[] {
  const savedById = new Map(saved.map((m) => [m.id, m]));
  const localIds = new Set(local.map((m) => m.id));
  const out: ChatMessage[] = [];
  const taken = new Set<string>();
  const take = (m: ChatMessage) => {
    if (taken.has(m.id)) return;
    taken.add(m.id);
    out.push(m);
  };
  let i = 0;
  let j = 0;
  while (i < local.length || j < saved.length) {
    const here: ChatMessage[] = [];
    const there: ChatMessage[] = [];
    while (i < local.length && !savedById.has(local[i].id)) here.push(local[i++]);
    for (; j < saved.length && (!localIds.has(saved[j].id) || taken.has(saved[j].id)); j++) {
      if (!taken.has(saved[j].id)) there.push(saved[j]);
    }
    const hereFirst = there.length > 0 && here.length > 0 && timeOf(here[0]) < timeOf(there[0]);
    for (const m of hereFirst ? [...here, ...there] : [...there, ...here]) take(m);
    if (i < local.length) {
      const m = local[i++];
      take(fuller(m, savedById.get(m.id)!));
    }
  }
  return out;
}

/** The compaction summary that still fits `messages`: it covers the first `compactedUpTo`, so
 *  those must be the same ones. Of two, the one that covers more. */
function summaryFor(messages: ChatMessage[], chats: Chat[]): Pick<Chat, "summary" | "compactedUpTo"> {
  let best: Pick<Chat, "summary" | "compactedUpTo"> | null = null;
  for (const c of chats) {
    const upTo = c.compactedUpTo ?? 0;
    if (!c.summary || upTo > messages.length || upTo <= (best?.compactedUpTo ?? -1)) continue;
    if (c.messages.slice(0, upTo).every((m, k) => m.id === messages[k].id)) best = { summary: c.summary, compactedUpTo: upTo };
  }
  return best ?? (chats.some((c) => c.summary) ? { summary: "", compactedUpTo: 0 } : {});
}

/**
 * One chat out of this PC's copy and the session's saved transcript, which another PC (or another
 * Nyxs) may have gone on with. `base` is the conversation both came from (`conversationSig`), when
 * known: the copy that still matches it only fell behind, so the other one stands whole, with what
 * was removed from it. With changes in both, or no base, every message of both stays.
 * Returns `local` itself when nothing changes.
 */
export function mergeSessionCopies(local: Chat, saved: Chat, base: string | undefined): Chat {
  // An empty transcript isn't a conversation someone emptied.
  if (!saved.messages.length) return local;
  const localSig = conversationSig(local.messages);
  const savedSig = conversationSig(saved.messages);
  if (localSig === savedSig || savedSig === base) return local;
  if (!local.messages.length || localSig === base) {
    const { id: _id, workspace: _ws, title, fileHistory, ...rest } = saved;
    return { ...local, ...rest, title: title || local.title, fileHistory: fileHistory ?? local.fileHistory };
  }
  const messages = unionOf(local.messages, saved.messages);
  const mergedSig = conversationSig(messages);
  if (mergedSig === localSig) return local;
  const marks = local.compactions ?? [];
  const compactions = [...marks, ...(saved.compactions ?? []).filter((c) => !marks.some((m) => m.afterId === c.afterId))];
  return {
    ...local,
    ...summaryFor(messages, [local, saved]),
    ...(compactions.length ? { compactions } : {}),
    fileHistory: local.fileHistory ?? saved.fileHistory,
    usageTotals: latestTotals(local.usageTotals, saved.usageTotals),
    messages,
  };
}
