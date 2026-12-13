// What the player shows of a scene at each moment, its preview or the scene itself, as plain functions.

import { clipEnd } from "./schema";
import type { Clip, Composition } from "./schema";

/** A stretch of the clip drawn as a short MP4 (Nyxs: src/lib/video/scenePreview.ts). */
export type PreviewSegment = { from: number; durationInFrames: number; url: string };

/** What Nyxs says is ready of one clip, for what the clip draws right now. */
export type PreviewSource = {
  key: string;
  segments: PreviewSegment[];
  /** Drawn over the composition's background: it would hide anything visible under the clip. */
  transparent: boolean;
};

/** The player's clock: what comes after the frame on screen. */
export type PreviewClock = {
  playing: boolean;
  /** Negative while playing backwards. */
  rate: number;
  durationInFrames: number;
  /** Where it goes back to and the last frame it shows before that, or null. */
  loop: { in: number; last: number } | null;
};

export function segmentAt(segments: readonly PreviewSegment[], frame: number): PreviewSegment | null {
  return segments.find((s) => frame >= s.from && frame < s.from + s.durationInFrames) ?? null;
}

/** The frames the clock goes through from `frame` on, `count` at most: back to the start of the loop at its end. */
export function upcomingFrames(frame: number, count: number, clock: PreviewClock): number[] {
  const out: number[] = [];
  const back = clock.playing && clock.rate < 0;
  const loop = clock.playing && !back ? clock.loop : null;
  let f = frame;
  while (out.length < count) {
    if (f < 0 || f >= clock.durationInFrames) break;
    out.push(f);
    if (back) f--;
    else if (loop && f >= loop.last) {
      if (out.includes(loop.in)) break;
      f = loop.in;
    } else f++;
  }
  return out;
}

/** Something else shows under the clip at this frame of the composition. */
export function showsBelow(composition: Composition, clip: Clip, frame: number): boolean {
  for (const track of composition.tracks) {
    const mine = track.clips.findIndex((c) => c.id === clip.id);
    if (mine >= 0) {
      // The clip before, still on screen while this one comes in over it.
      const before = track.clips[mine - 1];
      const t = clip.transitionIn;
      return !!before && before.type !== "audio" && !!t && t.kind !== "none" && clipEnd(before) === clip.from && frame < clip.from + t.durationInFrames;
    }
    if (track.hidden) continue;
    if (track.clips.some((c) => c.type !== "audio" && c.from <= frame && frame < clipEnd(c))) return true;
  }
  return false;
}

/** The preview can stand for the clip at this frame of the composition. */
export function previewFits(source: PreviewSource | undefined, composition: Composition, clip: Clip, frame: number): boolean {
  if (!source || !segmentAt(source.segments, frame - clip.from)) return false;
  // With effects the background drawn into the preview would be tinted or blurred too.
  return !source.transparent || (!clip.effects?.length && !showsBelow(composition, clip, frame));
}

/** How long a scene has to play live before its frames count, and how many it must show not to need a preview. */
export const STUTTER_AFTER_MS = 4_000;
const SMOOTH = 0.9;

/** Notices a scene that loses frames while it plays live. */
export class StutterWatch {
  private clip: string | null = null;
  private since = 0;
  private from = 0;
  private shown = 0;
  private last = -1;

  /** One picture shown. Returns the clip's id the moment it turns out to stutter. */
  note(o: { clipId: string | null; frame: number; fps: number; now: number }): string | null {
    const jumped = o.frame < this.last || o.frame - this.last > o.fps * 3;
    if (o.clipId === null || o.clipId !== this.clip || jumped) {
      this.clip = o.clipId;
      this.since = o.now;
      this.from = o.frame;
      this.shown = 0;
      this.last = o.frame;
      return null;
    }
    if (o.frame !== this.last) this.shown++;
    this.last = o.frame;
    if (o.now - this.since < STUTTER_AFTER_MS) return null;
    const expected = o.frame - this.from;
    const stutters = expected > 0 && this.shown / expected < SMOOTH;
    const clip = this.clip;
    this.clip = null;
    return stutters ? clip : null;
  }

  reset(): void {
    this.clip = null;
    this.last = -1;
  }
}
