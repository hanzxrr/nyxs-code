// What the app and the call's engine (page.ts, running in a claude.ai page) say to each other.
// Types and constants only: the app imports this file, never page.ts.

/** The tab of the call's page: VOICE_TAB in src-tauri/src/claude_voice_live.rs. */
export const VOICE_TAB = "claude-voice";
/** A light page of claude.ai's own address: the engine needs the origin (its cookies and the
 *  voice service), not claude.ai's app, whose security policy would also stop it. A plain text
 *  file is served with no policy at all. */
export const VOICE_PAGE = "https://claude.ai/robots.txt";
/** Where the engine puts its API in the page. */
export const ENGINE_GLOBAL = "__nyxsClaudeVoice";

export type LivePhase = "connecting" | "listening" | "thinking" | "speaking";

/** A tool the voice assistant may call; the app runs it. */
export interface LiveTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface LiveStart {
  /** One of Claude's voices: buttery, airy, mellow, glassy, rounded. */
  voice: string;
  /** BCP-47 short code, like "es". */
  language: string;
  /** 0.7 to 1.2. */
  speed: number;
  tools: LiveTool[];
  /** A note for the assistant once the call is ready (who it is talking to, what its tools do). */
  intro: string;
}

/** Why a call couldn't go on: "signed_out" (no claude.ai login in the browser), "no_mic",
 *  "unavailable" (the account has no voice mode), "rate_limited", or "failed". */
export type LiveErrorCode = "signed_out" | "no_mic" | "unavailable" | "rate_limited" | "failed";

export type LiveEvent =
  | { type: "phase"; phase: LivePhase }
  /** What the person is saying, as heard so far. */
  | { type: "heard"; text: string }
  /** The words heard are done: sent to the assistant (`final`), or nothing came of them. */
  | { type: "heard_end"; final?: boolean }
  /** A piece of what the assistant says, as it is written; `fresh` starts a new text block. */
  | { type: "said"; text: string; fresh?: boolean }
  /** The assistant's next words are another line: a new message, or a tool call in between. */
  | { type: "said_break" }
  /** A word of Claude's voice (the service's tts_word), sent as its audio is made, ahead of it:
   *  `pts` is when it is heard in that audio, in ms. */
  | { type: "word"; text: string; pts?: number }
  /** The voice was cut short (the person talked over it): the rest of it won't be heard. */
  | { type: "cut" }
  /** The person's words, whole, as the assistant got them. */
  | { type: "person_said"; text: string }
  /** The assistant called one of the app's tools. */
  | { type: "tool"; id: string; name: string; input: Record<string, unknown> }
  /** The call ended: by the person, by Claude ("agent_hangup"), or because of `error`. */
  | { type: "ended"; reason: string; error?: LiveErrorCode; message?: string };

export interface LivePoll {
  events: LiveEvent[];
  /** How loud the person (or, while it speaks, Claude) is, 0 to 1. */
  level: number;
}

/** The engine's API in the page. Every call returns at once; what takes time is reported
 *  through `poll`. */
export interface LiveEngine {
  version: string;
  start(opts: LiveStart): void;
  poll(): LivePoll;
  toolResult(id: string, text: string, isError: boolean): void;
  /** Tells the assistant something that happened (a request finished); `respond` lets it speak
   *  about it at once. */
  observe(text: string, respond: boolean): void;
  /** Says something to the assistant in writing, as the person (typed during the call). */
  type(text: string): void;
  setMuted(muted: boolean): void;
  hangUp(): void;
}
