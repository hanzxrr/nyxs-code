import { PcmFramer } from "@/lib/transcribeStream";

/** The rate both voice services work at: the microphone goes up at it, Claude's voice comes
 *  down at it, 16-bit mono. */
export const VOICE_RATE = 16000;
/** Margin before Claude's voice starts (or starts again after falling behind), so its words
 *  don't stutter: Claude's app uses the same. */
const PREBUFFER_S = 0.1;

function rms(analyser: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) sum += v * v;
  return Math.min(1, Math.sqrt(sum / buf.length) * 4);
}

/** The microphone during a call, as 100 ms frames of 16 kHz PCM. Echo cancellation is on, so
 *  Claude's voice from the speakers isn't heard back as the user talking. */
export class VoiceMic {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private buf = new Float32Array(1024);
  muted = false;

  /** Opens it (`deviceId`, or the system's default when that one is gone); rejects with
   *  "no_mic" when there is none or it isn't allowed. */
  async start(onFrame: (pcm: ArrayBuffer) => void, deviceId?: string): Promise<void> {
    const audio: MediaTrackConstraints = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...audio, deviceId: { exact: deviceId } } : audio });
    } catch {
      try {
        if (!deviceId) throw new Error("no_mic");
        this.stream = await navigator.mediaDevices.getUserMedia({ audio });
      } catch {
        throw new Error("no_mic");
      }
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    const source = ctx.createMediaStreamSource(this.stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    source.connect(this.analyser);
    const framer = new PcmFramer(ctx.sampleRate, (frame) => {
      if (!this.muted) onFrame(frame);
    });
    // As in live dictation: a ScriptProcessor needs no module URL, and it only runs while it
    // reaches the destination, to which it sends silence.
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (e) => framer.push(e.inputBuffer.getChannelData(0));
    source.connect(processor);
    processor.connect(ctx.destination);
    this.processor = processor;
    if (ctx.state === "suspended") await ctx.resume();
  }

  /** How loud the user is, 0 to 1; 0 while muted. */
  level(): number {
    return this.analyser && !this.muted ? rms(this.analyser, this.buf) : 0;
  }

  stop(): void {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => undefined);
    this.processor = null;
    this.stream = null;
    this.ctx = null;
    this.analyser = null;
  }
}

/** Whether Claude's voice can come as Opus at 48 kHz (decoded here), as Claude's own app asks
 *  for it; without a decoder it comes as 16 kHz PCM, which sounds like a phone. */
export function opusVoice(): boolean {
  return typeof AudioDecoder !== "undefined" && typeof EncodedAudioChunk !== "undefined";
}

/** The read-aloud service's `output_format` for a player. */
export function voiceOutputFormat(opus: boolean): string {
  return opus ? "opus_48000_32" : `pcm_${VOICE_RATE}`;
}

const OPUS_RATE = 48000;
/** Each Opus packet the service sends is 20 ms. */
const PACKET_US = 20000;
/** Decoded audio is played in pieces of about this much, not packet by packet. */
const PIECE_S = 0.1;
/** A shorter piece waits this long for more before it plays. */
const FLUSH_MS = 40;

/** Claude's voice, played the way Claude's app plays it: each Opus packet decoded, the audio
 *  gathered into pieces of 100 ms, each piece started right where the previous one ends, and
 *  0.1 s of margin when the voice has fallen behind. */
export class VoicePlayer {
  private readonly opus: boolean;
  private readonly rate: number;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private buf = new Float32Array(512);
  private decoder: AudioDecoder | null = null;
  private stamp = 0;
  /** A PCM byte left over from a message that ended mid-sample. */
  private carry: number | null = null;
  private held: Float32Array[] = [];
  private heldSamples = 0;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private next = 0;

  constructor(opus = opusVoice()) {
    this.opus = opus;
    this.rate = opus ? OPUS_RATE : VOICE_RATE;
  }

  get outputFormat(): string {
    return voiceOutputFormat(this.opus);
  }

  private context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: this.rate, latencyHint: "interactive" });
      this.out = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.out.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private decoderOf(): AudioDecoder {
    if (this.decoder && this.decoder.state === "configured") return this.decoder;
    const decoder = new AudioDecoder({
      output: (data) => {
        try {
          if (decoder !== this.decoder) return;
          const samples = new Float32Array(data.numberOfFrames);
          data.copyTo(samples, { planeIndex: 0, format: "f32-planar" });
          this.hold(samples);
        } finally {
          data.close();
        }
      },
      // A packet that won't decode loses its 20 ms; the next one gets a fresh decoder.
      error: () => {
        if (this.decoder === decoder) this.decoder = null;
      },
    });
    decoder.configure({ codec: "opus", sampleRate: OPUS_RATE, numberOfChannels: 1 });
    this.decoder = decoder;
    return decoder;
  }

  /** One message of the voice: an Opus packet, or a run of 16-bit PCM. */
  queue(bytes: ArrayBuffer): void {
    if (!bytes.byteLength) return;
    this.context();
    if (this.opus) {
      this.decoderOf().decode(new EncodedAudioChunk({ type: "key", timestamp: this.stamp, data: bytes }));
      this.stamp += PACKET_US;
      return;
    }
    let raw = new Uint8Array(bytes);
    if (this.carry !== null) {
      const joined = new Uint8Array(raw.length + 1);
      joined[0] = this.carry;
      joined.set(raw, 1);
      raw = joined;
      this.carry = null;
    }
    if (raw.length % 2) {
      this.carry = raw[raw.length - 1];
      raw = raw.subarray(0, raw.length - 1);
    }
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const samples = new Float32Array(raw.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
    this.hold(samples);
  }

  private hold(samples: Float32Array): void {
    this.held.push(samples);
    this.heldSamples += samples.length;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (this.heldSamples >= this.rate * PIECE_S) this.flush();
    else this.flushTimer = setTimeout(() => this.flush(), FLUSH_MS);
  }

  private flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.heldSamples || !this.ctx || !this.out) return;
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, this.heldSamples, this.rate);
    const ch = buffer.getChannelData(0);
    let at = 0;
    for (const piece of this.held) {
      ch.set(piece, at);
      at += piece.length;
    }
    this.held = [];
    this.heldSamples = 0;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.out);
    const now = ctx.currentTime;
    // Right after the previous piece while that is still ahead; with a margin once behind.
    const lead = (Number.isFinite(ctx.baseLatency) ? Math.max(0, ctx.baseLatency) : 0) + 128 / this.rate;
    const start = this.next - now > lead ? this.next : now + PREBUFFER_S;
    src.start(start);
    this.next = start + buffer.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  /** Claude's voice is playing, or has audio on its way to play. */
  get speaking(): boolean {
    if (!this.ctx) return false;
    return this.ctx.currentTime < this.next || this.heldSamples > 0 || (this.decoder?.decodeQueueSize ?? 0) > 0;
  }

  /** How loud Claude is right now, 0 to 1. */
  level(): number {
    return this.analyser && this.speaking ? rms(this.analyser, this.buf) : 0;
  }

  /** Cuts it off: the user started talking over it. */
  stop(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // Already ended.
      }
    }
    this.sources.clear();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.held = [];
    this.heldSamples = 0;
    this.carry = null;
    try {
      if (this.decoder && this.decoder.state !== "closed") this.decoder.close();
    } catch {
      // Already closed by an error.
    }
    this.decoder = null;
    this.stamp = 0;
    this.next = 0;
  }

  close(): void {
    this.stop();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.out = null;
    this.analyser = null;
  }
}
