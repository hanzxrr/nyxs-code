import type { Clip, Composition, Timeline } from "./timelineSchema";
import { cutRanges, silencesInClip, type FrameRange } from "./cutRanges";
import { getComposition } from "./timelineOps";

/** The silence removal the Timeline's button previews and applies, and the agent's
 *  `remove_silences` cuts with. Both measure the frames here, so the same detection with the same
 *  settings removes exactly the same frames. */

export type MediaClip = Extract<Clip, { type: "video" | "audio" }>;

export const SILENCE_THRESHOLDS = [-30, -40, -50] as const;
export const SILENCE_MIN_MS = [400, 600, 1000] as const;
export const SILENCE_PADDING_MS = [100, 150, 200] as const;

export const SILENCE_DEFAULTS = { thresholdDb: -40, minMs: 600, paddingMs: 150 } as const;

export function isMediaClip(clip: Clip): clip is MediaClip {
  return clip.type === "video" || clip.type === "audio";
}

/** The video and audio clips of the composition, in track order. */
export function mediaClips(comp: Composition): MediaClip[] {
  return comp.tracks.flatMap((t) => t.clips).filter(isMediaClip);
}

/** The clip the button works on: the selected one, else the first video, else the first audio. */
export function silenceTarget(comp: Composition, selectedIds: string[]): MediaClip | null {
  const media = mediaClips(comp);
  return media.find((c) => selectedIds.includes(c.id)) ?? media.find((c) => c.type === "video") ?? media[0] ?? null;
}

/**
 * The composition frames of `clip` that its asset's `silences` (asset frames) remove, keeping
 * `paddingMs` of air on each side so speech isn't clipped.
 */
export function silenceFrames(
  clip: MediaClip,
  compFps: number,
  assetFps: number,
  silences: FrameRange[],
  paddingMs: number = SILENCE_DEFAULTS.paddingMs,
): FrameRange[] {
  return silencesInClip(clip, compFps, assetFps || compFps, silences, Math.round((paddingMs * compFps) / 1000));
}

export interface SilenceCut {
  timeline: Timeline;
  clipId: string;
  ranges: FrameRange[];
  removedFrames: number;
}

/** `tl` with the silences of `clipId` cut out of every unlocked track, or null if the clip is gone
 *  or is no longer video/audio. */
export function cutSilences(
  tl: Timeline,
  compId: string,
  clipId: string,
  assetFps: number,
  silences: FrameRange[],
  paddingMs: number = SILENCE_DEFAULTS.paddingMs,
): SilenceCut | null {
  const comp = getComposition(tl, compId);
  if (!comp) return null;
  const clip = comp.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
  if (!clip || !isMediaClip(clip)) return null;
  const ranges = silenceFrames(clip, comp.fps, assetFps, silences, paddingMs);
  const { timeline, removedFrames } = cutRanges(tl, compId, ranges);
  return { timeline, clipId, ranges, removedFrames };
}

/** The seconds a list of frame ranges takes. */
export function framesSeconds(ranges: FrameRange[], fps: number): number {
  return ranges.reduce((n, [s, e]) => n + e - s, 0) / (fps || 30);
}
