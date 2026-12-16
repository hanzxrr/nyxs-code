import { useSyncExternalStore } from "react";
import type { ChatMessage } from "@/components/Message";

// A voice call with Claude in one chat, on the user's Claude plan: Anthropic's dictation hears
// the user, each finished sentence goes to the chat as the user's message, the session's own
// Claude Code turn answers it, and Claude's voice reads the answer as it is written. Talking
// over Claude cuts its voice off. One call at a time. This module holds the call's state and entry
// points; the engine (callEngine.ts) loads with the first call.

export type CallPhase = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "error";

export interface CallState {
  chatId: string | null;
  phase: CallPhase;
  muted: boolean;
  /** Claude Code is at work on something the call handed it, whoever is talking meanwhile. */
  working: boolean;
  /** How loud the user (or, while it speaks, Claude) is, 0 to 1. */
  level: number;
  /** What is being said right now, shown under the call's orb: the user's words as heard, or
   *  what Claude's voice has said of its reply (its text comes in ahead of the voice, so its
   *  words are let out at the voice's pace, SpokenPace). Empty between the two. */
  caption: string;
  /** Why the call failed: "not_signed_in", "rejected", "no_mic", "unsupported" or "socket". */
  error: string | null;
}

/** What the call does to the chat's messages (voiceTurns.ts applies it). */
export type VoiceEvent =
  /** What the user is saying, as heard so far. */
  | { type: "heard"; text: string }
  /** The words heard so far are gone: sent as a message, or nothing came of them. */
  | { type: "heard_end" }
  /** This message was said in the call: Claude's spoken reply, or the sentence that opened a
   *  new session. */
  | { type: "spoken"; id: string }
  /** A line of the call's conversation with Claude's voice (live calls): added, or its text
   *  updated as more of it is said. For the user alone: the session's model never gets it. */
  | { type: "line"; id: string; who: "person" | "voice"; text: string };

/** The chat id of a call started in a new session, before its first sentence makes it. */
export const NEW_VOICE_CHAT = "new-voice-chat";

export const IDLE: CallState = { chatId: null, phase: "idle", muted: false, working: false, level: 0, caption: "", error: null };

let state: CallState = IDLE;
const listeners = new Set<() => void>();

/** For the engine (callEngine.ts). */
export function setCallState(patch: Partial<CallState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getCallState(): CallState {
  return state;
}

export function useVoiceCall(): CallState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getCallState,
    getCallState,
  );
}

/** Where the call's changes to the chat go, and how it reads the chat's messages as they are
 *  now (the reply being written included): App provides both. */
export type VoiceSink = (chatId: string, events: VoiceEvent[]) => void;
export type VoiceReader = (chatId: string) => ChatMessage[] | undefined;
/** Makes a new session with `text` as its first message, as if typed in the new-session
 *  composer, and answers its id (null when it couldn't). */
export interface VoiceStarter {
  start(text: string): Promise<string | null>;
  /** Gets a Claude Code process ready for that session's first turn. */
  prewarm(): void;
}
/** What App gave (setVoiceChat), for the engine. */
export const voiceChat: { sink: VoiceSink | null; reader: VoiceReader | null; starter: VoiceStarter | null } = {
  sink: null,
  reader: null,
  starter: null,
};
export function setVoiceChat(nextSink: VoiceSink | null, nextReader: VoiceReader | null, nextStarter: VoiceStarter | null): void {
  voiceChat.sink = nextSink;
  voiceChat.reader = nextReader;
  voiceChat.starter = nextStarter;
}

type Engine = typeof import("./callEngine");
/** Loaded by the first call: the microphone, sockets and voice aren't needed to draw the app. */
let engine: Engine | null = null;

/** Starts a call in `chatId`. */
export async function startVoiceCall(chatId: string): Promise<void> {
  if (engine) return engine.startVoiceCall(chatId);
  if (state.phase === "connecting") return;
  // Shown at once, while the engine loads.
  setCallState({ ...IDLE, chatId, phase: "connecting" });
  let loaded: Engine;
  try {
    loaded = await import("./callEngine");
  } catch {
    setCallState({ phase: "error", error: "socket", level: 0 });
    setTimeout(() => {
      if (state.phase === "error") setCallState(IDLE);
    }, 6000);
    return;
  }
  engine = loaded;
  // Hung up while it loaded.
  const now = getCallState();
  if (now.chatId !== chatId || now.phase !== "connecting") return;
  await loaded.startVoiceCall(chatId);
}

/** Hangs up, or gives up connecting. */
export function stopVoiceCall(): void {
  if (engine) engine.stopVoiceCall();
  else setCallState(IDLE);
}

export function toggleVoiceMute(): void {
  if (engine) engine.toggleVoiceMute();
  else setCallState({ muted: !state.muted });
}
