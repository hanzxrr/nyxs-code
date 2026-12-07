import { getLanguage } from "@/lib/i18n";
import { TranscribeError } from "@/lib/transcribe";
import { VoiceMic, VOICE_RATE } from "./audio";
import { VoiceSocket } from "./socket";

// Dictation into the chat box on the user's Claude plan: the same Anthropic dictation service a
// voice call listens with, opened with Claude Code's sign-in. Stopping sends CloseStream and
// waits for the service's last endpoint, as Claude Code's own hold-to-talk does.

/** Audio kept while the socket connects: about 10 s of 100 ms frames. */
const MAX_QUEUED_FRAMES = 100;
/** After CloseStream: how long a silent service may take, and the most the last words wait. */
const NO_DATA_MS = 1500;
const SAFETY_MS = 5000;

/** The socket to Claude's dictation couldn't open (no sign-in, refused, offline). */
export class ClaudeDictationUnavailable extends Error {}

/**
 * The transcript from the service's messages: interims and texts replace the utterance being
 * heard, an endpoint locks it.
 */
export class ClaudeTranscript {
  private utterances: string[] = [];
  private current = "";

  /** Takes one message; answers whether it was an endpoint. */
  push(m: Record<string, unknown>): boolean {
    const data = typeof m.data === "string" ? m.data.trim() : "";
    if (m.type === "TranscriptInterim" || m.type === "TranscriptText") {
      if (data) this.current = data;
      return false;
    }
    if (m.type === "TranscriptEndpoint") {
      if (this.current) this.utterances.push(this.current);
      this.current = "";
      return true;
    }
    return false;
  }

  get text(): string {
    return [...this.utterances, this.current].filter(Boolean).join(" ");
  }
}

export class ClaudeDictation {
  private mic = new VoiceMic();
  private socket: VoiceSocket | null = null;
  private open = false;
  private queue: ArrayBuffer[] = [];
  private transcript = new ClaudeTranscript();
  private closing = false;
  /** Called on each message once stopping: resolves the stop when the last words are in. */
  private onAfterClose: ((endpoint: boolean) => void) | null = null;
  private readonly onText: (text: string) => void;

  /** `onText` gets the whole transcript so far, each time it changes. */
  constructor(onText: (text: string) => void) {
    this.onText = onText;
  }

  /** Opens the microphone and the socket together, so the first words aren't lost. Rejects with
   *  `ClaudeDictationUnavailable` when the socket can't open, or `TranscribeError("no-mic")`. */
  async start(deviceId?: string, keyterms: string[] = []): Promise<void> {
    const socket = new VoiceSocket({
      onMessage: (m) => this.onMessage(m),
      onClose: () => this.onAfterClose?.(true),
    });
    this.socket = socket;
    const opened = socket
      .open("listen", {
        encoding: "linear16",
        sample_rate: String(VOICE_RATE),
        channels: "1",
        language: getLanguage().split("-")[0],
        endpointing_ms: "300",
        utterance_end_ms: "1000",
        use_conversation_engine: "true",
        client_platform: "desktop_app",
        forward_interims: "typed",
        use_case: "dictation",
      }, keyterms)
      .then(() => {
        this.open = true;
        for (const frame of this.queue) socket.sendAudio(frame);
        this.queue = [];
      });
    opened.catch(() => {});
    try {
      await this.mic.start((frame) => this.sendFrame(frame), deviceId).catch(() => {
        throw new TranscribeError("no-mic", "mic unavailable");
      });
      await opened.catch((e: unknown) => {
        throw new ClaudeDictationUnavailable(e instanceof Error ? e.message : String(e));
      });
    } catch (e) {
      this.cancel();
      throw e;
    }
  }

  private sendFrame(frame: ArrayBuffer): void {
    if (this.closing) return;
    if (this.open) this.socket?.sendAudio(frame);
    else if (this.queue.length < MAX_QUEUED_FRAMES) this.queue.push(frame);
  }

  private onMessage(m: Record<string, unknown>): void {
    const before = this.transcript.text;
    const endpoint = this.transcript.push(m);
    const now = this.transcript.text;
    if (now !== before) this.onText(now);
    if (m.type === "TranscriptError" || m.type === "error") this.onAfterClose?.(true);
    else this.onAfterClose?.(endpoint);
  }

  /** Current input loudness from 0 (silence) to 1, for the listening animation. */
  level(): number {
    return this.mic.level();
  }

  /** Stops listening and resolves with the transcript once the service has said its last words. */
  async stop(): Promise<string> {
    this.mic.stop();
    const socket = this.socket;
    if (socket && this.open) {
      this.closing = true;
      await new Promise<void>((resolve) => {
        let quiet: ReturnType<typeof setTimeout>;
        const safety = setTimeout(finish, SAFETY_MS);
        function finish() {
          clearTimeout(quiet);
          clearTimeout(safety);
          resolve();
        }
        quiet = setTimeout(finish, NO_DATA_MS);
        this.onAfterClose = (endpoint) => {
          if (endpoint) return finish();
          clearTimeout(quiet);
          quiet = setTimeout(finish, NO_DATA_MS);
        };
        socket.send({ type: "CloseStream" });
      });
      this.onAfterClose = null;
    }
    this.closeSocket();
    return this.transcript.text;
  }

  /** Drops the dictation without waiting for its text. */
  cancel(): void {
    this.mic.stop();
    this.closeSocket();
  }

  private closeSocket(): void {
    this.socket?.close();
    this.socket = null;
    this.open = false;
    this.queue = [];
  }
}
