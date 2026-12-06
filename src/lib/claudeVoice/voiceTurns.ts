import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ChatMessage } from "@/components/Message";
import type { Chat } from "@/lib/chatStore";
import { setVoiceChat, type VoiceEvent } from "./call";

/** The id of the bubble that shows what the user is saying, until it is sent. */
export const HEARD_ID = "voice-heard";
/** How long a new session may take to appear after its first sentence is sent. */
const NEW_CHAT_WAIT_MS = 15_000;

/** The chat's messages with a voice call's events applied. Pure: React may run it twice. */
export function applyVoiceEvents(messages: ChatMessage[], events: VoiceEvent[], now: number): ChatMessage[] {
  let out = messages;
  for (const ev of events) {
    if (ev.type === "heard") {
      const at = out.findIndex((m) => m.id === HEARD_ID);
      const bubble: ChatMessage = { id: HEARD_ID, role: "user", content: ev.text, voice: true, createdAt: now };
      // Always last: the reply of an earlier sentence may still be coming in above it.
      out = [...(at < 0 ? out : out.filter((m) => m.id !== HEARD_ID)), at < 0 ? bubble : { ...out[at], content: ev.text }];
    } else if (ev.type === "heard_end") {
      if (out.some((m) => m.id === HEARD_ID)) out = out.filter((m) => m.id !== HEARD_ID);
    } else if (out.some((m) => m.id === ev.id && !m.voice)) {
      out = out.map((m) => (m.id === ev.id ? { ...m, voice: true } : m));
    }
  }
  return out;
}

let created: ((chatId: string) => void) | null = null;

/** The send path made a new session: a call waiting for one takes it. */
export function noteVoiceChatCreated(chatId: string): void {
  created?.(chatId);
}

/** Lets a voice call show what it hears and mark what was said in its chat, read the chat as
 *  it is now (the reply being written included), and open a new session with its first
 *  sentence (`newChat.start` sends it as the new-session composer would; `newChat.prewarm` gets
 *  a Claude Code process ready for it when the call starts). */
export function useVoiceTurns(
  setChats: Dispatch<SetStateAction<Chat[]>>,
  liveChatsRef: MutableRefObject<Chat[]>,
  newChat: { start: (text: string) => void; prewarm: () => void },
): void {
  const newChatRef = useRef(newChat);
  useEffect(() => {
    newChatRef.current = newChat;
  });
  useEffect(() => {
    setVoiceChat(
      (chatId, events) => {
        const now = Date.now();
        const apply = (c: Chat) => (c.id === chatId ? { ...c, messages: applyVoiceEvents(c.messages, events, now) } : c);
        // The live copy too, at once: the sentence is sent right after its bubble goes, and the
        // turn reads the chat from there, so it would otherwise see the sentence twice.
        liveChatsRef.current = liveChatsRef.current.map(apply);
        setChats((prev) => prev.map(apply));
      },
      (chatId) => liveChatsRef.current.find((c) => c.id === chatId)?.messages,
      {
        prewarm: () => newChatRef.current.prewarm(),
        start: (text) =>
          new Promise<string | null>((resolve) => {
            const timer = setTimeout(() => {
              created = null;
              resolve(null);
            }, NEW_CHAT_WAIT_MS);
            created = (chatId) => {
              clearTimeout(timer);
              created = null;
              resolve(chatId);
            };
            newChatRef.current.start(text);
          }),
      },
    );
    return () => setVoiceChat(null, null, null);
  }, [setChats, liveChatsRef]);
}
