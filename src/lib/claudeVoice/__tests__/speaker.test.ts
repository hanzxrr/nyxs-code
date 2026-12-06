import { describe, expect, it, vi } from "vitest";
import type { VoiceSocketHandlers } from "../socket";

const sockets: { handlers: VoiceSocketHandlers; sent: Record<string, unknown>[] }[] = [];

vi.mock("../socket", () => ({
  VoiceSocket: class {
    sent: Record<string, unknown>[] = [];
    handlers: VoiceSocketHandlers;
    constructor(handlers: VoiceSocketHandlers) {
      this.handlers = handlers;
      sockets.push(this);
    }
    open() {
      return Promise.resolve();
    }
    send(m: Record<string, unknown>) {
      this.sent.push(m);
    }
    close() {}
  },
}));

const { Speaker } = await import("../speaker");

function player() {
  const played: number[] = [];
  return {
    played,
    speaking: false,
    queue: (b: ArrayBuffer) => played.push(new Uint8Array(b)[0]),
    stop: () => undefined,
  };
}

const audio = (n: number) => new Uint8Array([n]).buffer;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("saying a reply piece by piece", () => {
  it("closes each piece as soon as it is sent, so it is said right away", async () => {
    sockets.length = 0;
    const speaker = new Speaker(player() as never, {});
    speaker.warm();
    speaker.say("Déjame mirarlo un momento.");
    await flush();
    expect(sockets[0].sent).toEqual([{ type: "text_chunk", text: "Déjame mirarlo un momento." }, { type: "close_stream" }]);
    // A spare is ready for the next piece.
    expect(sockets).toHaveLength(2);
  });

  it("plays the pieces in order, even when a later one's audio comes first", async () => {
    sockets.length = 0;
    const p = player();
    const speaker = new Speaker(p as never, {});
    speaker.say("Uno.");
    speaker.say("Dos.");
    await flush();
    const [first, second] = sockets;
    second.handlers.onAudio?.(audio(20));
    first.handlers.onAudio?.(audio(10));
    expect(p.played).toEqual([10]);
    first.handlers.onMessage?.({ type: "SpeechComplete" });
    expect(p.played).toEqual([10, 20]);
    second.handlers.onAudio?.(audio(21));
    expect(p.played).toEqual([10, 20, 21]);
  });
});
