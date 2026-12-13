// Decodes the pictures of one clip's preview by their number: the ones about to be shown are kept ready, the rest
// are let go. A segment is a whole file; the next one is read ahead, so going from one to the other is like going
// from a picture to the next.

import { parseMp4, type Mp4Video } from "./mp4";
import { segmentAt, type PreviewSegment } from "./scenePreviewRules";

/** The browser's parts, so a test can bring its own. */
export type DecodeEnv = {
  read: (url: string) => Promise<ArrayBuffer>;
  decoder: (init: VideoDecoderInit) => VideoDecoder;
  chunk: (init: EncodedVideoChunkInit) => EncodedVideoChunk;
};

/** Null where the page can't decode video by hand (an old webview): scenes are then always drawn live. */
export function browserDecoding(): DecodeEnv | null {
  if (typeof VideoDecoder === "undefined" || typeof EncodedVideoChunk === "undefined") return null;
  return {
    read: async (url) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    },
    decoder: (init) => new VideoDecoder(init),
    chunk: (init) => new EncodedVideoChunk(init),
  };
}

type File = { url: string; data: ArrayBuffer | null; video: Mp4Video | null };

/** Pictures given to the decoder and not back yet. */
const MAX_PENDING = 40;

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export class PreviewVideo {
  private readonly files = new Map<string, File>();
  private readonly ready = new Map<number, VideoFrame>();
  /** Pictures the decoder has and hasn't given back. */
  private readonly pending = new Set<number>();
  private wanted: number[] = [];
  private wantedSet = new Set<number>();
  private decoder: VideoDecoder | null = null;
  private description: Uint8Array | null = null;
  /** The next picture to give the decoder without starting again from a key one. */
  private next: { url: string; index: number } | null = null;
  private run = 0;
  private flushing = false;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private segments: PreviewSegment[];
  private readonly step: number;
  private readonly env: DecodeEnv;
  private readonly onPicture: () => void;
  private readonly onFail: (e: unknown) => void;

  /** `step`: a file has one picture every this many frames. */
  constructor(env: DecodeEnv, segments: PreviewSegment[], step: number, onPicture: () => void, onFail: (e: unknown) => void) {
    this.env = env;
    this.segments = segments;
    this.step = step;
    this.onPicture = onPicture;
    this.onFail = onFail;
  }

  /** More stretches ready, or another version of the clip: what is kept of a file that still counts stays. */
  setSegments(segments: PreviewSegment[]): void {
    const before = this.segments;
    this.segments = segments;
    let moved = false;
    for (const [frame, picture] of this.ready) {
      if (sameSegment(segmentAt(before, frame), segmentAt(segments, frame))) continue;
      picture.close();
      this.ready.delete(frame);
      moved = true;
    }
    for (const frame of this.pending) moved ||= !sameSegment(segmentAt(before, frame), segmentAt(segments, frame));
    if (moved) this.restart();
    this.pump();
  }

  /** The picture that stands for a frame of the clip, if it is ready. It stays this class's: don't close it. */
  picture(frame: number): VideoFrame | null {
    const at = this.pictureOf(frame);
    return at === null ? null : (this.ready.get(at) ?? null);
  }

  /** The frames about to be shown, the most urgent first, and further ones whose files are read ahead. The files of
   *  no one else are let go (a few MB each). */
  want(frames: number[], ahead: number[] = []): void {
    const wanted: number[] = [];
    const set = new Set<number>();
    for (const f of frames) {
      const at = this.pictureOf(f);
      if (at === null || set.has(at)) continue;
      set.add(at);
      wanted.push(at);
    }
    this.wanted = wanted;
    this.wantedSet = set;
    for (const [frame, picture] of this.ready) {
      if (set.has(frame)) continue;
      picture.close();
      this.ready.delete(frame);
    }
    const urls = new Set<string>();
    for (const f of [...wanted, ...ahead]) {
      const s = segmentAt(this.segments, f);
      if (s) urls.add(s.url);
    }
    for (const url of this.files.keys()) if (!urls.has(url)) this.files.delete(url);
    this.pump();
    for (const url of urls) this.file(url);
  }

  /** Lets go of everything; `want` starts again. */
  release(): void {
    this.wanted = [];
    this.wantedSet.clear();
    for (const picture of this.ready.values()) picture.close();
    this.ready.clear();
    this.files.clear();
    this.close();
  }

  private pictureOf(frame: number): number | null {
    const s = segmentAt(this.segments, frame);
    return s ? s.from + Math.floor((frame - s.from) / this.step) * this.step : null;
  }

  private close(): void {
    this.restart();
    if (this.decoder && this.decoder.state !== "closed") this.decoder.close();
    this.decoder = null;
    this.description = null;
  }

  /** What the decoder still has no longer counts. */
  private restart(): void {
    this.run++;
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.pending.clear();
    this.next = null;
    this.flushing = false;
    if (this.decoder?.state === "configured") {
      this.decoder.reset();
      this.description = null;
    }
  }

  private fail(e: unknown): void {
    this.release();
    this.onFail(e);
  }

  private file(url: string): File {
    const known = this.files.get(url);
    if (known) return known;
    const file: File = { url, data: null, video: null };
    this.files.set(url, file);
    this.env.read(url).then(
      (data) => {
        if (this.files.get(url) !== file) return;
        try {
          file.video = parseMp4(data);
          file.data = data;
        } catch (e) {
          this.fail(e);
          return;
        }
        this.pump();
      },
      (e: unknown) => {
        if (this.files.get(url) === file) this.fail(e);
      },
    );
    return file;
  }

  private ensureDecoder(video: Mp4Video): VideoDecoder {
    if (this.decoder?.state === "closed") this.decoder = null;
    const decoder = (this.decoder ??= this.env.decoder({
      output: (picture) => this.output(picture),
      error: (e) => this.fail(e),
    }));
    if (decoder.state !== "configured" || !this.description || !sameBytes(this.description, video.description)) {
      decoder.configure({
        codec: video.codec,
        description: video.description,
        codedWidth: video.width,
        codedHeight: video.height,
        optimizeForLatency: true,
        // Small pictures: the processor decodes them at hundreds a second, and the graphics card lends only a
        // few of its own at a time, fewer than are kept ready here.
        hardwareAcceleration: "prefer-software",
      });
      this.description = video.description;
      this.next = null;
    }
    return decoder;
  }

  private output(picture: VideoFrame): void {
    // The number travels as the timestamp.
    const frame = picture.timestamp;
    this.pending.delete(frame);
    if (!this.wantedSet.has(frame) || this.ready.has(frame)) {
      picture.close();
    } else {
      this.ready.set(frame, picture);
      this.onPicture();
    }
    this.pump();
  }

  /** Gives the decoder what is missing of the wanted pictures, in order. */
  private pump(): void {
    if (this.flushing) return;
    for (const frame of this.wanted) {
      if (this.ready.has(frame) || this.pending.has(frame)) continue;
      const segment = segmentAt(this.segments, frame);
      if (!segment) continue;
      const file = this.file(segment.url);
      // Waiting for this one: what comes later is less urgent.
      if (!file.video || !file.data) return;
      const { samples } = file.video;
      const index = Math.min(samples.length - 1, (frame - segment.from) / this.step);
      let key = index;
      while (key > 0 && !samples[key].key) key--;
      if (this.pending.size > 0 && this.description && !sameBytes(this.description, file.video.description)) {
        // Set up again it would drop what it still has.
        this.flush();
        return;
      }
      const decoder = this.ensureDecoder(file.video);
      const follows = this.next?.url === segment.url && this.next.index > key && this.next.index <= index;
      for (let i = follows ? this.next!.index : key; i <= index; i++) {
        if (this.pending.size >= MAX_PENDING && i !== key) {
          this.next = { url: segment.url, index: i };
          return;
        }
        const s = samples[i];
        const at = segment.from + i * this.step;
        this.pending.add(at);
        decoder.decode(this.env.chunk({ type: s.key ? "key" : "delta", timestamp: at, data: new Uint8Array(file.data, s.offset, s.size) }));
        this.next = { url: segment.url, index: i + 1 };
      }
    }
    this.flushIfHeld();
  }

  /** Some decoders keep their last pictures until more come: with nothing more to give, they are asked for. */
  private flushIfHeld(): void {
    const waiting = () =>
      this.decoder?.state === "configured" && !this.flushing && this.decoder.decodeQueueSize === 0 && this.wanted.some((f) => this.pending.has(f));
    if (this.holdTimer || !waiting()) return;
    const { run } = this;
    const held = this.pending.size;
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      if (this.run === run && this.pending.size >= held && waiting()) this.flush();
      else this.flushIfHeld();
    }, 60);
  }

  private flush(): void {
    const { decoder, run } = this;
    if (decoder?.state !== "configured") return;
    this.flushing = true;
    // After a flush the decoder only takes a key picture.
    this.next = null;
    const done = () => {
      if (this.run !== run) return;
      this.flushing = false;
      this.pending.clear();
      this.pump();
    };
    decoder.flush().then(done, done);
  }
}

function sameSegment(a: PreviewSegment | null, b: PreviewSegment | null): boolean {
  return a?.url === b?.url && a?.from === b?.from;
}
