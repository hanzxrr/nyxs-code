import { useEffect, useLayoutEffect, useRef } from "react";
import type { Chat } from "@/lib/chatStore";
import { getModel } from "@/lib/models";
import type { Settings } from "@/lib/settings";

/** From here on, the context an account reads for the first time shows in its limit. */
export const HEAVY_CONTEXT_TOKENS = 150_000;
/** Older than this, the session's prompt cache is gone: any account reads its context again. */
const CACHE_MS = 60 * 60 * 1000;

export interface HeavySession {
  id: string;
  title: string;
}

interface HeavySessionsHost {
  settings: Settings;
  chats: () => Chat[];
  /** The chat runs a turn or is being compacted. */
  busy: (chatId: string) => boolean;
  /** When the session was last saved, for a chat whose messages aren't in memory. */
  savedAt: (chatId: string) => number | undefined;
  /** Compacts the chat's session as `/compact` does; resolves when it ended, well or not. */
  compact: (chatId: string) => Promise<void>;
  abortCompact: (chatId: string) => void;
}

let host: HeavySessionsHost | null = null;

/** The app's side: Settings asks here which sessions would be costly on another account, instead
 *  of reaching into App's state. */
export function useHeavySessionsHost(value: HeavySessionsHost): void {
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });
  useEffect(() => {
    const mine: HeavySessionsHost = {
      get settings() {
        return latest.current.settings;
      },
      chats: () => latest.current.chats(),
      busy: (id) => latest.current.busy(id),
      savedAt: (id) => latest.current.savedAt(id),
      compact: (id) => latest.current.compact(id),
      abortCompact: (id) => latest.current.abortCompact(id),
    };
    host = mine;
    return () => {
      if (host === mine) host = null;
    };
  }, []);
}

/** For tests, without rendering. */
export function setHeavySessionsHost(value: HeavySessionsHost | null): void {
  host = value;
}

/**
 * The Claude Code sessions with a lot of context still in the account's prompt cache. Anthropic
 * keeps that cache per organization, so the next message on another account pays for all of it.
 * One in the middle of a turn can't be compacted, so it isn't offered.
 */
export function heavySessions(now = Date.now()): HeavySession[] {
  const h = host;
  if (!h) return [];
  return h
    .chats()
    .filter((c) => {
      if ((c.contextTokens ?? 0) < HEAVY_CONTEXT_TOKENS || h.busy(c.id)) return false;
      if (!c.model || getModel(c.model, h.settings)?.provider !== "claude-code") return false;
      const used = Math.max(c.messages.at(-1)?.createdAt ?? 0, h.savedAt(c.id) ?? 0);
      return now - used < CACHE_MS;
    })
    .map((c) => ({ id: c.id, title: c.title }));
}

/** Compacts them one after the other, saying which one it's on. Stopped, the one under way is
 *  left as it was. One that fails says so in its own chat and doesn't hold the rest. */
export async function compactSessions(sessions: HeavySession[], onSession: (index: number) => void, signal: AbortSignal): Promise<void> {
  for (const [i, s] of sessions.entries()) {
    const h = host;
    if (!h || signal.aborted) return;
    // The user wrote in it meanwhile.
    if (h.busy(s.id)) continue;
    onSession(i);
    const stop = () => h.abortCompact(s.id);
    signal.addEventListener("abort", stop, { once: true });
    try {
      await h.compact(s.id);
    } finally {
      signal.removeEventListener("abort", stop);
    }
  }
}
