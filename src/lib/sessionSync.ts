import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import { conversationSig } from "@/lib/sessionMerge";

/** A transcript's size and time on disk. */
export interface TranscriptStamp {
  len: number;
  mtime: number;
}

/** The version of a session's transcript that a chat here comes from. Kept in the chat's own file
 *  with its messages, so on the next start it still tells which of the two copies moved on. */
export interface SyncedTranscript extends TranscriptStamp {
  /** What the transcript held (`conversationSig`). */
  sig: string;
}

export const sameStamp = (a: TranscriptStamp | null | undefined, b: TranscriptStamp | null | undefined): boolean =>
  !!a && !!b && a.len === b.len && a.mtime === b.mtime;

const synced = new Map<string, SyncedTranscript>();
const listeners = new Set<() => void>();

export const syncedTranscript = (sessionId: string): SyncedTranscript | undefined => synced.get(sessionId);

export function setSyncedTranscript(sessionId: string, value: SyncedTranscript | undefined): void {
  const last = synced.get(sessionId);
  if (last === value || (last && value && sameStamp(last, value) && last.sig === value.sig)) return;
  if (value) synced.set(sessionId, value);
  else synced.delete(sessionId);
  for (const fn of listeners) fn();
}

/** Called when a chat's version changes, for its file to be saved with it. */
export function onSyncedTranscript(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The stamps of the sessions read from disk, by the chat each read answered. */
const stamps = new WeakMap<Chat, TranscriptStamp>();

export function setReadStamp(chat: Chat, stamp: TranscriptStamp): void {
  stamps.set(chat, stamp);
}

/** The chat just read from disk is now the one in memory: it comes from that transcript. */
export function adoptReadSession(read: Chat): void {
  const stamp = stamps.get(read);
  setSyncedTranscript(read.id, stamp && { ...stamp, sig: conversationSig(read.messages) });
}

/** Puts in the chat in memory what its transcript has that it doesn't (`mergeSessionCopies`). */
type Merger = (sessionId: string, saved: Chat, base: string | undefined) => void;
let merger: Merger | null = null;

export function setSessionMerger(fn: Merger | null): void {
  merger = fn;
}

// A save takes its chat when asked for, and may wait behind one that found another PC's messages:
// its copy, without them, must not be written as the newer one.
const merges = new Map<string, number>();
const replaced = new WeakSet<ChatMessage[]>();
/** The sessions merged since React last applied the chats' state: until it does, the chat read there
 *  is still the one from before, whatever its list of messages (with a reply being written, the
 *  one merged was a copy with its text folded in). */
const unapplied = new Set<string>();

export const sessionMerges = (sessionId: string): number => merges.get(sessionId) ?? 0;
export const wasReplaced = (messages: ChatMessage[]): boolean => replaced.has(messages);
export const mergeUnapplied = (sessionId: string): boolean => unapplied.has(sessionId);
export function mergeApplied(sessionId: string): void {
  unapplied.delete(sessionId);
}

export function noteMerged(sessionId: string, before: ChatMessage[]): void {
  merges.set(sessionId, sessionMerges(sessionId) + 1);
  replaced.add(before);
  unapplied.add(sessionId);
}

/** Merges a transcript just read into the chat in memory, which from then on comes from it.
 *  In this order: the chat's file must never say it comes from messages it doesn't have. */
export function mergeReadSession(saved: Chat): void {
  merger?.(saved.id, saved, synced.get(saved.id)?.sig);
  adoptReadSession(saved);
}
