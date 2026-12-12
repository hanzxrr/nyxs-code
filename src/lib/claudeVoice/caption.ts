/** How long after the voice starts its audio reaches the ear (the call's audio buffer). */
const PLAYOUT_LAG_MS = 150;

/** The words of Claude's voice in step with its audio: the service sends each word
 *  (tts_word) as the audio is made, ahead of it, with when it sounds in that audio (pts, ms); a word is let out once the voice has sounded that long. */
export class WordClock {
  private queue: { text: string; pts?: number; fresh?: boolean }[] = [];
  /** The pts of the audio's start, and when (wall clock) it started sounding. */
  private base: number | null = null;
  private since: number | null = null;
  private lastPts = -Infinity;

  add(text: string, pts?: number): void {
    // Timings that start over belong to the next piece of audio, which plays after this one.
    const fresh = pts !== undefined && pts < this.lastPts - 50;
    this.queue.push({ text, pts, fresh });
    if (pts !== undefined) this.lastPts = pts;
  }

  /** The voice is sounding: its clock starts, if it hasn't. */
  start(now: number): void {
    this.since ??= now;
  }

  /** The words due by `now`, in order. */
  due(now: number): string[] {
    const out: string[] = [];
    while (this.queue.length) {
      const w = this.queue[0];
      if (w.pts !== undefined) {
        if (w.fresh) {
          // The audio before it is all out: the next piece starts sounding now.
          this.base = w.pts;
          this.since = now;
          w.fresh = false;
        }
        this.base ??= w.pts;
        if (this.since === null || w.pts - this.base > now - this.since - PLAYOUT_LAG_MS) break;
      }
      out.push(w.text);
      this.queue.shift();
    }
    return out;
  }

  /** Every word given has been let out. */
  get empty(): boolean {
    return this.queue.length === 0;
  }

  /** The voice went quiet: what's left and its clock go. */
  reset(): void {
    this.queue = [];
    this.base = null;
    this.since = null;
    this.lastPts = -Infinity;
  }
}

/** Words a second Claude's voice says at normal speed. */
const WORDS_PER_SECOND = 2.8;

/** The part of Claude's reply its voice has said after `spokenMs` of speaking at `speed`: its
 *  text comes in ahead of the voice, so the caption lets the words out at the voice's pace.
 *  Nothing before the voice starts. */
export function pacedCaption(text: string, spokenMs: number, speed: number): string {
  if (spokenMs <= 0) return "";
  const words = text.split(/\s+/).filter(Boolean);
  const n = Math.floor((spokenMs / 1000) * WORDS_PER_SECOND * Math.max(0.5, speed)) + 1;
  return n >= words.length ? words.join(" ") : words.slice(0, n).join(" ");
}

/** Claude's words of one reply, let out as its voice says them: `text` grows as the reply is
 *  written, `tick` counts the time the voice is heard. */
export class SpokenPace {
  private text = "";
  private spokenMs = 0;
  private last = 0;

  private readonly speed: number;

  constructor(speed: number) {
    this.speed = speed;
  }

  /** The reply as written so far; a text that doesn't go on from the last is a new reply. */
  set(text: string): void {
    if (!text.startsWith(this.text)) {
      this.spokenMs = 0;
      this.last = 0;
    }
    this.text = text;
  }

  /** Counts the time since the last tick while the voice is heard; answers what it has said. */
  tick(now: number, speaking: boolean): string {
    if (speaking && this.last) this.spokenMs += now - this.last;
    this.last = now;
    return pacedCaption(this.text, this.spokenMs, this.speed);
  }

  /** The whole reply, once it has all been said. */
  get all(): string {
    return this.text;
  }

  reset(): void {
    this.text = "";
    this.spokenMs = 0;
    // The silence until the next reply isn't counted as speaking.
    this.last = 0;
  }
}
