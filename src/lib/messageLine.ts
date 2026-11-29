import type { ChatMessage } from "@/components/Message";

/** Each message's saved JSON, by the message object: a message is replaced on every change, so a
 *  save during a reply serializes only what changed, not the whole transcript again. */
const lineCache = new WeakMap<ChatMessage, string>();

/** The message as saved (one line of a session's transcript, one item of a chat's file), without
 *  its `streaming` flag: a message read back from disk is never streaming. */
export function messageLine(message: ChatMessage): string {
  let line = lineCache.get(message);
  if (line === undefined) {
    const { streaming: _streaming, ...rest } = message as ChatMessage & { streaming?: boolean };
    line = JSON.stringify(rest);
    lineCache.set(message, line);
  }
  return line;
}
