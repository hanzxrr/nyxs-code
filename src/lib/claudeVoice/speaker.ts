import type { VoicePlayer } from "./audio";
import { VoiceSocket } from "./socket";

/** One piece of a reply on its way to Claude's voice, on a socket of its own. */
interface Line {
  sock: VoiceSocket;
  ready: Promise<void>;
  /** Audio that came while an earlier piece was still coming in. */
  waiting: ArrayBuffer[];
  done: boolean;
}

/**
 * Says a reply piece by piece as it is written. The read-aloud service only speaks once its text
 * is closed (`close_stream`), so each piece gets a socket of its own, closed as soon as the piece
 * is sent; a spare socket is kept open so a piece doesn't wait for one to connect. The pieces'
 * audio plays in their order, even when a later one's comes in first.
 */
export class Speaker {
  private lines: Line[] = [];
  private spare: Line | null = null;
  private readonly player: VoicePlayer;
  private readonly query: Record<string, string>;

  constructor(player: VoicePlayer, query: Record<string, string>) {
    this.player = player;
    this.query = query;
  }

  /** Has a socket ready for the next piece. */
  warm(): void {
    this.spare ??= this.open();
  }

  say(text: string): void {
    const line = this.spare ?? this.open();
    this.spare = null;
    this.lines.push(line);
    void line.ready
      .then(() => {
        line.sock.send({ type: "text_chunk", text });
        line.sock.send({ type: "close_stream" });
      })
      .catch(() => undefined);
    this.warm();
  }

  /** Pieces are still coming in or playing. */
  get busy(): boolean {
    return this.lines.length > 0 || this.player.speaking;
  }

  /** Drops what is being said (the user talked over it); the spare stays for the next reply. */
  stop(): void {
    for (const l of this.lines) l.sock.close();
    this.lines = [];
    this.player.stop();
  }

  /** The service closes a socket left idle: the spare is kept alive. */
  keepAlive(): void {
    this.spare?.sock.send({ type: "keep_alive" });
  }

  close(): void {
    this.stop();
    this.spare?.sock.close();
    this.spare = null;
  }

  private open(): Line {
    let line: Line | null = null;
    const sock = new VoiceSocket({
      onAudio: (pcm) => {
        if (line) this.audio(line, pcm);
      },
      onMessage: (m) => {
        if (line && (m.type === "SpeechComplete" || m.type === "SpeechError" || m.type === "error")) this.ended(line);
      },
      onClose: () => {
        if (line) this.ended(line);
      },
    });
    const ready = sock.open("speak", this.query);
    const made: Line = { sock, ready, waiting: [], done: false };
    line = made;
    ready.catch(() => this.ended(made));
    return made;
  }

  private audio(line: Line, pcm: ArrayBuffer): void {
    if (this.lines[0] === line) this.player.queue(pcm);
    else if (this.lines.includes(line)) line.waiting.push(pcm);
  }

  private ended(line: Line): void {
    if (this.spare === line) this.spare = null;
    line.done = true;
    if (this.lines[0] !== line) return;
    this.lines.shift();
    // The next pieces play now: what they already have, and the rest as it comes.
    while (this.lines.length) {
      const next = this.lines[0];
      for (const pcm of next.waiting) this.player.queue(pcm);
      next.waiting = [];
      if (!next.done) return;
      this.lines.shift();
    }
  }
}
