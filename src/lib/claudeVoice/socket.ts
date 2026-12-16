import { invoke } from "@/lib/ipc";
import { listen } from "@tauri-apps/api/event";
import { base64ToBytes, bytesToBase64 } from "@/lib/base64";

/** A socket to one of Anthropic's voice services, opened by the backend with the Claude
 *  sign-in (src-tauri/src/claude_voice.rs): "listen" is dictation, "speak" is Claude's voice. */
export type VoiceService = "listen" | "speak";

interface Incoming {
  id: number;
  text?: string;
  audio?: string;
  closed?: number;
}

export interface VoiceSocketHandlers {
  onMessage?: (msg: Record<string, unknown>) => void;
  onAudio?: (pcm: ArrayBuffer) => void;
  onClose?: (code: number) => void;
}

/** Why a socket couldn't open: "not_signed_in" (no Claude Code sign-in here), "rejected" (the
 *  service said no) or "unreachable". */
export class VoiceSocketError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export class VoiceSocket {
  private id: number | null = null;
  private stop: (() => void) | null = null;
  private closed = false;
  private readonly handlers: VoiceSocketHandlers;

  constructor(handlers: VoiceSocketHandlers) {
    this.handlers = handlers;
  }

  /** `keyterms` (dictation only): words the service should spell right. */
  async open(service: VoiceService, query: Record<string, string>, keyterms?: string[]): Promise<void> {
    // Listening first: the service may answer as soon as the socket opens.
    const early: Incoming[] = [];
    this.stop = await listen<Incoming>("claude-voice", ({ payload }) => {
      if (this.id === null) early.push(payload);
      else if (payload.id === this.id) this.receive(payload);
    });
    try {
      this.id = await invoke<number>("claude_voice_open", { kind: service, query, keyterms: keyterms?.length ? keyterms : null });
    } catch (e) {
      this.dispose();
      throw new VoiceSocketError(typeof e === "string" ? e : "unreachable");
    }
    for (const p of early) if (p.id === this.id) this.receive(p);
  }

  private receive(p: Incoming): void {
    if (this.closed) return;
    if (p.audio) this.handlers.onAudio?.(base64ToBytes(p.audio).buffer as ArrayBuffer);
    else if (p.text) {
      try {
        this.handlers.onMessage?.(JSON.parse(p.text) as Record<string, unknown>);
      } catch {
        // Not JSON: nothing the call reads.
      }
    } else if (p.closed !== undefined) {
      this.closed = true;
      this.dispose();
      this.handlers.onClose?.(p.closed);
    }
  }

  send(message: Record<string, unknown>): void {
    if (this.id === null || this.closed) return;
    void invoke("claude_voice_send", { id: this.id, text: JSON.stringify(message) }).catch(() => undefined);
  }

  sendAudio(pcm: ArrayBuffer): void {
    if (this.id === null || this.closed) return;
    void invoke("claude_voice_send", { id: this.id, audio: bytesToBase64(new Uint8Array(pcm)) }).catch(() => undefined);
  }

  /** Closes it without telling `onClose`: whoever closes it knows. */
  close(): void {
    if (this.id !== null && !this.closed) void invoke("claude_voice_close", { id: this.id }).catch(() => undefined);
    this.closed = true;
    this.dispose();
  }

  private dispose(): void {
    this.stop?.();
    this.stop = null;
  }
}
