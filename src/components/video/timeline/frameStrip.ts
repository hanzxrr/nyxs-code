import type { Asset, Clip } from "@/lib/video/timelineSchema";

/** From this zoom on (pixels per frame) every frame gets its own thumbnail: below it they
 *  would be too small to read. */
export const FRAME_STRIP_MIN_ZOOM = 28;
/** Frames are asked for in blocks of this many, so scrolling reuses what was extracted. */
export const FRAME_STRIP_BLOCK = 16;
/** Most thumbnails one strip draws, however wide the timeline is. */
const MAX_TILES = 120;

export interface FrameTile {
  /** Position inside the clip, in px. */
  x: number;
  /** The asset's own frame number at that position. */
  frame: number;
}

export interface FrameStripPlan {
  tiles: FrameTile[];
  /** Start of each block of FRAME_STRIP_BLOCK frames holding a tile, sorted. */
  blocks: number[];
}

/** The visible timeline frames of a clip as the asset's own frame numbers (the same numbers the
 *  agent's `contact_sheet` takes), and the blocks that hold them. Null when the asset can't be
 *  sampled. */
export function frameStrip(
  clip: Clip,
  zoom: number,
  visFrom: number,
  visTo: number,
  compFps: number,
  asset: Asset | undefined,
): FrameStripPlan | null {
  if (clip.type !== "video" || !asset?.durationInFrames || !(zoom > 0) || !(compFps > 0) || visTo <= visFrom) return null;
  const fps = asset.fps && asset.fps > 0 ? asset.fps : compFps;
  const rate = clip.playbackRate ?? 1;
  const first = Math.floor(visFrom / zoom);
  const last = Math.min(Math.ceil(visTo / zoom), first + MAX_TILES);
  const tiles: FrameTile[] = [];
  const blocks = new Set<number>();
  for (let i = first; i < last; i++) {
    const inComp = clip.trimStart + i * rate;
    const frame = Math.min(asset.durationInFrames - 1, Math.max(0, Math.round((inComp * fps) / compFps)));
    tiles.push({ x: i * zoom, frame });
    blocks.add(Math.floor(frame / FRAME_STRIP_BLOCK) * FRAME_STRIP_BLOCK);
  }
  return { tiles, blocks: [...blocks].sort((a, b) => a - b) };
}
