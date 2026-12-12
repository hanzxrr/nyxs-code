import { useSyncExternalStore } from "react";
import type { ChatMessage } from "@/components/Message";
import { getLanguage } from "@/lib/i18n";
import { VOICE_SPEEDS, voiceSettings } from "@/lib/capabilitySettings";
import { sessionBridge } from "@/lib/sessionBridge";
import { VoiceMic, VoicePlayer, VOICE_RATE } from "./audio";
import { sayableUpTo, speakable } from "./speech";
import { VoiceSocket, VoiceSocketError } from "./socket";
import { Speaker } from "./speaker";
import { noteComposerTyping } from "@/lib/claudeCodePrewarm";
import { invoke } from "@/lib/ipc";
import { holdTurnDone } from "@/lib/notify";
import { DoneCue } from "./doneCue";
import { SpokenPace, WordClock } from "./caption";
import { openSession, sessionDirectory } from "@/lib/sessionDirectory";
import { LiveCall } from "./live/liveCall";
import type { LiveErrorCode } from "./live/protocol";

// A voice call with Claude in one chat, on the user's Claude plan: Anthropic's dictation hears
// the user, each finished sentence goes to the chat as the user's message, the session's own
// Claude Code turn answers it, and Claude's voice reads the answer as it is written. Talking
// over Claude cuts its voice off. One call at a time.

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

const IDLE: CallState = { chatId: null, phase: "idle", muted: false, working: false, level: 0, caption: "", error: null };
const TICK_MS = 100;
/** The most a reply's last words may take to play after all its audio is sent. */
const DRAIN_MAX_MS = 30_000;
const KEEP_ALIVE_MS = 4000;
const ERROR_MS = 6000;
/** Words heard over Claude's voice before it stops: a cough or a word of agreement doesn't. */
const BARGE_IN_WORDS = 2;

let state: CallState = IDLE;
const listeners = new Set<() => void>();

function set(patch: Partial<CallState>): void {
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
let sink: VoiceSink | null = null;
let reader: VoiceReader | null = null;
/** Makes a new session with `text` as its first message, as if typed in the new-session
 *  composer, and answers its id (null when it couldn't). */
export interface VoiceStarter {
  start(text: string): Promise<string | null>;
  /** Gets a Claude Code process ready for that session's first turn. */
  prewarm(): void;
}
let starter: VoiceStarter | null = null;
export function setVoiceChat(nextSink: VoiceSink | null, nextReader: VoiceReader | null, nextStarter: VoiceStarter | null): void {
  sink = nextSink;
  reader = nextReader;
  starter = nextStarter;
}

/** One call's moving parts; a new call makes a new one, so callbacks of an ended call do
 *  nothing (`live` is false). */
class Call {
  live = true;
  private mic = new VoiceMic();
  private player = new VoicePlayer();
  private listen: VoiceSocket | null = null;
  private timers: ReturnType<typeof setInterval>[] = [];
  /** The sentence being heard: its finished pieces and the piece still changing. */
  private heard = "";
  private interim = "";
  /** The user's message waiting for its reply, and how far into the reply's said text the
   *  voice got. */
  private asked: string | null = null;
  private reply: string | null = null;
  private saidUpTo = 0;
  /** The user talked over this reply: the rest of it isn't said. */
  private cut = false;
  /** When the user's last sentence ended, and when each step after it happened: logged once
   *  its voice starts, to see where a reply's wait goes. */
  private timing: { from: number; at: number; steps: string[] } | null = null;
  private saidAny = false;
  /** The turn's "finished" chime, kept until the voice has read the whole reply. */
  private doneCue = new DoneCue();

  private mark(step: string): void {
    if (this.timing) this.timing.steps.push(`${step} ${Math.round(performance.now() - this.timing.from)} ms`);
  }
  // Settings › Capabilities › Voice, read when the call starts: the spoken language (else the
  // app's), Claude's voice and how fast it speaks.
  private voice = voiceSettings(getLanguage());
  private language = this.voice.language;
  private speaker = new Speaker(this.player, {
    output_format: this.player.outputFormat,
    voice: this.voice.voice.id,
    tts_speed: VOICE_SPEEDS[this.voice.speed].toFixed(2),
    language: this.language,
    client_platform: "desktop_app",
  });
  /** Claude's words of the reply being read, let out to the caption as its voice says them. */
  private pace = new SpokenPace(VOICE_SPEEDS[this.voice.speed]);
  private spokenText = "";
  /** NEW_VOICE_CHAT until the first sentence makes the session. */
  chatId: string;

  constructor(chatId: string) {
    this.chatId = chatId;
  }

  async start(): Promise<void> {
    this.listen = new VoiceSocket({
      onMessage: (m) => this.onHeard(m),
      onClose: () => {
        if (this.live) fail("socket");
      },
    });
    await this.listen.open("listen", {
      encoding: "linear16",
      sample_rate: String(VOICE_RATE),
      channels: "1",
      language: this.language,
      endpointing_ms: "300",
      utterance_end_ms: "1000",
      client_platform: "desktop_app",
      interactive: "true",
      forward_interims: "typed",
      use_case: "dictation",
    });
    if (!this.live) return this.end();
    await this.mic.start((frame) => this.listen?.sendAudio(frame));
    if (!this.live) return this.end();
    holdTurnDone((chatId, alert) => {
      if (!this.live || chatId !== this.chatId) return false;
      this.doneCue.hold(alert);
      return true;
    });
    // The session's Claude Code process starts now, as when the user starts typing, so the first
    // sentence doesn't wait for it. A new session gets one with no session yet, which its first
    // sentence takes.
    if (this.chatId !== NEW_VOICE_CHAT) noteComposerTyping(this.chatId);
    else starter?.prewarm();
    this.timers.push(
      setInterval(() => this.tick(), TICK_MS),
      setInterval(() => {
        // Audio keeps the dictation open; while muted, this does.
        if (this.mic.muted) this.listen?.send({ type: "KeepAlive" });
        this.speaker.keepAlive();
      }, KEEP_ALIVE_MS),
    );
    set({ phase: "listening" });
  }

  setMuted(muted: boolean): void {
    this.mic.muted = muted;
  }

  private onHeard(m: Record<string, unknown>): void {
    if (!this.live) return;
    const data = typeof m.data === "string" ? m.data : "";
    if (m.type === "TranscriptInterim") {
      this.interim = data;
      const now = join(this.heard, this.interim);
      if (!now) return;
      sink?.(this.chatId, [{ type: "heard", text: now }]);
      this.caption(now);
      if (this.speaker.busy && now.split(/\s+/).length >= BARGE_IN_WORDS) this.bargeIn();
    } else if (m.type === "TranscriptText") {
      this.heard = join(this.heard, data);
      this.interim = "";
      if (this.heard) {
        sink?.(this.chatId, [{ type: "heard", text: this.heard }]);
        this.caption(this.heard);
      }
    } else if (m.type === "TranscriptEndpoint") {
      const said = join(this.heard, this.interim);
      this.heard = "";
      this.interim = "";
      sink?.(this.chatId, [{ type: "heard_end" }]);
      this.caption("");
      if (said) void this.ask(said);
    }
  }

  /** Sends what the user said to the chat, which runs (or queues) the session's turn on it. */
  private async ask(text: string): Promise<void> {
    const id = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.endSpeech();
    this.doneCue.drop();
    this.asked = id;
    this.timing = { from: performance.now(), at: Date.now(), steps: [] };
    this.saidAny = false;
    this.reply = null;
    this.saidUpTo = 0;
    this.cut = false;
    // Claude's voice connects while the turn starts, not once its first sentence is written.
    this.speaker.warm();
    if (this.chatId === NEW_VOICE_CHAT) return this.startChat(text);
    const bridge = sessionBridge();
    if (!bridge) return fail("unsupported");
    const outcome = await bridge.send(undefined, this.chatId, text, { message: { id, content: text, voice: true } });
    this.mark(outcome);
    if (this.live && (outcome === "missing" || outcome === "unsupported")) fail("unsupported");
  }

  /** A call started in a new session: its first sentence makes the session, as if typed. */
  private async startChat(text: string): Promise<void> {
    const chatId = (await starter?.start(text)) ?? null;
    if (!this.live) return;
    if (!chatId) return fail("unsupported");
    this.chatId = chatId;
    set({ chatId });
    const first = reader?.(chatId)?.find((m) => m.role === "user");
    this.asked = first?.id ?? null;
    if (first) sink?.(chatId, [{ type: "spoken", id: first.id }]);
  }

  /** Follows the reply as it is written and says each finished sentence. */
  private follow(): void {
    if (!this.asked) return;
    const msgs = reader?.(this.chatId);
    const at = msgs?.findIndex((m) => m.id === this.asked) ?? -1;
    if (!msgs || at < 0) return;
    const reply = msgs.slice(at + 1).find((m) => m.role === "assistant" && !m.notice);
    if (!reply) return;
    if (reply.id !== this.reply) {
      this.reply = reply.id;
      this.mark("reply");
      sink?.(this.chatId, [{ type: "spoken", id: reply.id }]);
    }
    const done = !reply.streaming;
    if (!this.cut) {
      const { text, settled } = speakable(reply.content);
      const upTo = sayableUpTo(text, done, settled);
      if (upTo > this.saidUpTo) {
        const piece = text.slice(this.saidUpTo, upTo).trim();
        this.saidUpTo = upTo;
        if (piece) {
          if (!this.saidAny) this.mark("sentence");
          this.saidAny = true;
          this.say(piece);
        }
      }
    }
    if (done) this.asked = null;
  }

  /** Sends a piece of the reply to Claude's voice. */
  private say(text: string): void {
    this.speaker.say(text);
    this.spokenText = join(this.spokenText, text);
    this.pace.set(this.spokenText);
  }

  /** The user's words for the caption: they take it over from Claude's. */
  private caption(text: string): void {
    this.endCaption();
    if (state.caption !== text) set({ caption: text });
  }

  /** Claude's reply is done with (said, cut or replaced): its words leave the caption. */
  private endCaption(): void {
    if (!this.spokenText) return;
    this.spokenText = "";
    this.pace.reset();
    if (state.caption) set({ caption: "" });
  }

  /** Drops every voice still talking: the user talked over it, or a new sentence was sent. */
  private endSpeech(): void {
    this.speaker.stop();
  }

  private bargeIn(): void {
    this.cut = true;
    this.endSpeech();
  }

  private tick(): void {
    if (!this.live) return;
    this.follow();
    // After `follow`: the reply's last words are queued by now, so the voice counts as busy with them.
    this.doneCue.tick({ speaking: this.speaker.busy, awaiting: this.asked !== null });
    const speaking = this.player.speaking;
    if (speaking && this.timing) {
      this.mark("voice");
      void invoke("nyxs_log_frontend", { level: "info", message: `[voice] after the user's sentence (${new Date(this.timing.at).toISOString()}): ${this.timing.steps.join(", ")}` }).catch(() => undefined);
      this.timing = null;
    }
    if (this.spokenText) {
      if (!this.speaker.busy && !speaking) this.endCaption();
      else {
        const shown = this.pace.tick(performance.now(), speaking);
        if (shown !== state.caption) set({ caption: shown });
      }
    }
    set({
      phase: speaking ? "speaking" : this.asked ? "thinking" : "listening",
      level: speaking ? this.player.level() : this.mic.level(),
    });
  }

  end(): void {
    this.live = false;
    holdTurnDone(null);
    this.doneCue.flush();
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.listen?.close();
    this.listen = null;
    this.speaker.close();
    this.player.close();
    this.mic.stop();
    sink?.(this.chatId, [{ type: "heard_end" }]);
  }
}

function join(a: string, b: string): string {
  return [a.trim(), b.trim()].filter(Boolean).join(" ");
}

let call: Call | LiveCall | null = null;
let errorTimer: ReturnType<typeof setTimeout> | null = null;

/** The code the call's button shows for a live call's error. */
function liveErrorCode(code: LiveErrorCode): string {
  if (code === "no_mic") return "no_mic";
  if (code === "unavailable") return "rejected";
  if (code === "signed_out") return "not_signed_in";
  return "socket";
}

/** Hands a request of the call's voice to a Claude Code session: `session` when it goes on with
 *  that session's work, else a new one titled `title`, nested under the call's chat (`parent`). */
async function handOver(
  parent: string | undefined,
  request: string,
  title: string,
  session: string | undefined,
): Promise<{ sessionId: string; messageId: string; queued: boolean } | { error: string }> {
  const bridge = sessionBridge();
  if (!bridge) return { error: "Claude Code can't take requests right now." };
  const id = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (session) {
    // As written, not as a message from another session.
    const outcome = await bridge.send(undefined, session, request, { message: { id, content: request, voiceRequest: true, fromSession: undefined } });
    if (outcome === "missing") return { error: `There is no session ${session}: pick one from nyxs_list_sessions, or leave session out to start a new one.` };
    if (outcome === "unsupported") return { error: "That session can't take requests: leave session out to start a new one." };
    return { sessionId: session, messageId: id, queued: outcome === "queued" };
  }
  const made = await bridge.create(parent, { title, message: request, reportBack: false, firstMessage: { id, voiceRequest: true } });
  if (typeof made === "string" || !("id" in made)) return { error: "Claude Code couldn't start a session for it." };
  return { sessionId: made.id, messageId: id, queued: false };
}

/** A call on Claude's own voice mode (live/liveCall.ts). Answers false when the built-in browser
 *  has no claude.ai login, so the caller falls back to the dictation-and-voice call. */
async function startLive(chatId: string): Promise<boolean> {
  const voice = voiceSettings(getLanguage());
  let connected = false;
  let signedOut = false;
  // The call's conversation goes to the chat as lines, one per message of Claude's voice. Its
  // text is written ahead of the voice, so a line shows the words as the voice says them: the
  // service's own words (tts_word) when it sends them, else at the voice's estimated pace.
  const pace = new SpokenPace(VOICE_SPEEDS[voice.speed]);
  /** The voice's lines not yet all said, oldest first; `current` is the one being written. */
  let queue: { id: string; full: string; said: number }[] = [];
  let current: (typeof queue)[number] | null = null;
  /** The words the voice has said since it last went quiet, for the caption. */
  let words = "";
  let gotWords = false;
  let shown = "";
  /** Lines said before a call started from the new-session screen has its chat. */
  const early = new Map<string, VoiceEvent & { type: "line" }>();
  const line = (id: string, who: "person" | "voice", text: string) => {
    const ev = { type: "line" as const, id, who, text };
    if (mine.chatId === NEW_VOICE_CHAT) early.set(id, ev);
    else sink?.(mine.chatId, [ev]);
  };
  /** A call started from the new-session screen gets its own chat, empty, when the person first
   *  speaks: the conversation shows from its first line, and opens. */
  let making: Promise<void> | null = null;
  const callChat = (title: string): Promise<void> => {
    if (mine.chatId !== NEW_VOICE_CHAT) return Promise.resolve();
    making ??= (async () => {
      const made = await sessionBridge()?.create(undefined, { title: title.slice(0, 60), message: "", reportBack: false, empty: true });
      if (!made || typeof made === "string" || !("id" in made) || call !== mine) return;
      mine.chatId = made.id;
      set({ chatId: made.id });
      if (early.size) sink?.(made.id, [...early.values()]);
      early.clear();
      openSession(made.id);
    })().catch(() => undefined);
    return making;
  };
  /** The sessions the call handed work to: their turn's "finished" alert is the voice's to give. */
  const workSessions = new Set<string>();
  const lineId = () => `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const firstWords = (text: string, n: number) => text.split(/\s+/).filter(Boolean).slice(0, n).join(" ");
  const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
  /** The person's last line, until the assistant's whole copy of it replaces its text. */
  let personLine: string | null = null;
  /** The service's words, held until their audio sounds. */
  const clock = new WordClock();
  /** A word the voice has just said: to the caption. Its line already shows the whole text; the
   *  count is only for a reply cut short, whose line keeps what was heard. */
  const said = (text: string) => {
    words = words ? `${words} ${text.trim()}` : text.trim();
    set({ caption: words });
    // The oldest line not all said is the one the voice is on.
    const on = queue[0];
    if (!on) return;
    on.said += 1;
    if (on !== current && on.said >= wordCount(on.full)) queue.shift();
  };
  /** All the voice's audio is sent, but its last words still play here: since when. */
  let draining: number | null = null;
  const pacer = setInterval(() => {
    if (call !== mine) return clearInterval(pacer);
    const at = performance.now();
    if (gotWords) {
      if (state.phase === "speaking" || draining !== null) clock.start(at);
      for (const w of clock.due(at)) said(w);
      // The last word has sounded (or something went wrong and it never will).
      if (draining !== null && (clock.empty || at - draining > DRAIN_MAX_MS)) voiceDone("sent");
      return;
    }
    if (!current) return;
    const now = pace.tick(at, state.phase === "speaking");
    if (now === shown) return;
    shown = now;
    set({ caption: now });
  }, 80);
  /** The voice is quiet. Its lines already show all they say; one cut short keeps what was heard
   *  of it and "…" (only known when the service says when each word sounds). */
  const voiceDone = (end: "sent" | "cut") => {
    if (end === "cut" && gotWords) {
      for (const l of queue) {
        if (l.said > 0 && l.said < wordCount(l.full)) line(l.id, "voice", `${firstWords(l.full, l.said)}…`);
        else if (l.said === 0) line(l.id, "voice", "");
      }
    }
    queue = [];
    current = null;
    words = "";
    shown = "";
    draining = null;
    pace.reset();
    clock.reset();
    set({ caption: "" });
  };
  const mine: LiveCall = new LiveCall(chatId, {
    phase(phase, level, working) {
      if (call !== mine) return;
      if (phase !== "connecting") connected = true;
      // Its last words still playing here: the voice is still speaking.
      set({ phase: draining !== null && phase === "listening" ? "speaking" : phase, level, working });
    },
    heard(text) {
      if (call !== mine) return;
      sink?.(mine.chatId, text ? [{ type: "heard", text }] : [{ type: "heard_end" }]);
      if (text || !queue.length) set({ caption: text ?? "" });
    },
    personSaid(text, whole) {
      if (call !== mine) return;
      if (whole && personLine) {
        line(personLine, "person", text);
        personLine = null;
        return;
      }
      const id = lineId();
      line(id, "person", text);
      personLine = whole ? null : id;
      void callChat(text);
    },
    said(text, end) {
      if (call !== mine) return;
      if (text === null) {
        // All sent: its words keep coming out with the audio still playing, then it's done.
        if (end === "sent" && gotWords && !clock.empty) draining = performance.now();
        else if (end) voiceDone(end);
        // Another message comes next: it gets its own line.
        else current = null;
        return;
      }
      // A new reply while the last one's words still play: they go on, the reply after them.
      draining = null;
      // The line goes in now, empty until the voice starts: above the request the message may
      // hand to Claude Code next.
      if (!current) {
        current = { id: lineId(), full: "", said: 0 };
        queue.push(current);
        line(current.id, "voice", "");
        pace.reset();
      }
      current.full = text;
      pace.set(text);
      // The chat shows the reply whole as it is written; only the caption follows the voice.
      line(current.id, "voice", text);
    },
    word(text, pts) {
      if (call !== mine) return;
      // Let out by the pacer as its audio sounds, not as it arrives (ahead of it).
      gotWords = true;
      clock.add(text, pts);
    },
    ended(error) {
      if (call !== mine) return;
      clearInterval(pacer);
      for (const l of queue) line(l.id, "voice", l.full);
      holdTurnDone(null);
      sink?.(mine.chatId, [{ type: "heard_end" }]);
      call = null;
      if (error === "signed_out" && !connected) signedOut = true;
      else if (error) fail(liveErrorCode(error));
      else set(IDLE);
    },
    read: (id) => reader?.(id),
    // With the app's live view of each one: working, waiting for the person, its latest step.
    sessions: () => {
      const live = new Map(sessionDirectory().map((e) => [e.id, e]));
      return (sessionBridge()?.list(mine.chatId) ?? []).map(({ id, title, modifiedAt, working }) => {
        const e = live.get(id);
        return { id, title, modifiedAt, working: working || !!e?.working, waiting: !!e?.waiting, activity: e?.activity, asks: e?.asks, question: e?.question };
      });
    },
    async hand(request, title, session) {
      await callChat(title);
      const parent = mine.chatId === NEW_VOICE_CHAT ? undefined : mine.chatId;
      const sent = await handOver(parent, request, title, session);
      if ("error" in sent) return sent;
      // The work stays in its session: the call's chat keeps only the conversation.
      workSessions.add(sent.sessionId);
      return sent;
    },
  });
  call = mine;
  // Claude's voice tells the person when a request is done: no "finished" alert on top of it.
  holdTurnDone((id) => call === mine && (id === mine.chatId || workSessions.has(id)));
  try {
    await mine.start({ voice: voice.voice.id, language: voice.language, speed: VOICE_SPEEDS[voice.speed] });
  } catch {
    if (call === mine) {
      mine.end();
      call = null;
      holdTurnDone(null);
    }
    return false;
  }
  // The engine reports a missing login within a moment of starting.
  const since = Date.now();
  while (call === mine && !connected && !signedOut && Date.now() - since < 4000) await new Promise((r) => setTimeout(r, 100));
  return !signedOut;
}

function fail(code: string): void {
  call?.end();
  call = null;
  set({ phase: "error", error: code, level: 0 });
  if (errorTimer) clearTimeout(errorTimer);
  errorTimer = setTimeout(() => {
    if (state.phase === "error") set(IDLE);
  }, ERROR_MS);
}

/** Starts a call in `chatId`. */
export async function startVoiceCall(chatId: string): Promise<void> {
  if (call) return;
  if (errorTimer) clearTimeout(errorTimer);
  set({ ...IDLE, chatId, phase: "connecting" });
  if (await startLive(chatId)) return;
  if (state.phase === "idle" && state.chatId === null) return;
  const mine = new Call(chatId);
  call = mine;
  set({ ...IDLE, chatId, phase: "connecting" });
  try {
    await mine.start();
  } catch (e) {
    if (call !== mine) return;
    fail(e instanceof VoiceSocketError ? e.code : e instanceof Error && e.message === "no_mic" ? "no_mic" : "socket");
  }
}

/** Hangs up, or gives up connecting. */
export function stopVoiceCall(): void {
  call?.end();
  call = null;
  set(IDLE);
}

export function toggleVoiceMute(): void {
  const muted = !state.muted;
  call?.setMuted(muted);
  set({ muted });
}
