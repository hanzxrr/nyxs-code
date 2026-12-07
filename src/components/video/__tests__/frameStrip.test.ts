import { describe, expect, it } from "vitest";
import type { Asset, ImageClip, VideoClip } from "@/lib/video/timelineSchema";
import { FRAME_STRIP_BLOCK, frameStrip } from "../timeline/frameStrip";

const asset: Asset = { id: "a1", kind: "video", src: "media/clip.mp4", name: "clip.mp4", durationInFrames: 900, fps: 30 };
const clip = (over: Partial<VideoClip> = {}): VideoClip => ({
  id: "c1",
  type: "video",
  assetId: "a1",
  from: 0,
  durationInFrames: 900,
  trimStart: 0,
  ...over,
});
const frames = (plan: ReturnType<typeof frameStrip>) => plan?.tiles.map((t) => t.frame) ?? [];

describe("the frame strip", () => {
  it("gives each timeline frame its own asset frame, at its own position", () => {
    const plan = frameStrip(clip(), 40, 0, 200, 30, asset);
    expect(frames(plan)).toEqual([0, 1, 2, 3, 4]);
    expect(plan?.tiles.map((t) => t.x)).toEqual([0, 40, 80, 120, 160]);
  });

  it("starts at the first visible frame, not at the clip's first", () => {
    const plan = frameStrip(clip({ trimStart: 100 }), 40, 200, 320, 30, asset);
    expect(frames(plan)).toEqual([105, 106, 107]);
    expect(plan?.tiles[0].x).toBe(200);
  });

  it("follows the trim and the playback rate", () => {
    expect(frames(frameStrip(clip({ trimStart: 100 }), 40, 0, 120, 30, asset))).toEqual([100, 101, 102]);
    expect(frames(frameStrip(clip({ playbackRate: 2 }), 40, 0, 120, 30, asset))).toEqual([0, 2, 4]);
    expect(frames(frameStrip(clip({ playbackRate: 0.5 }), 40, 0, 120, 30, asset))).toEqual([0, 1, 1]);
  });

  it("converts the composition's frames to the asset's own fps", () => {
    const slow = { ...asset, fps: 24 };
    expect(frames(frameStrip(clip(), 40, 0, 120, 30, slow))).toEqual([0, 1, 2]);
    expect(frames(frameStrip(clip(), 40, 0, 120, 30, { ...asset, fps: 60 }))).toEqual([0, 2, 4]);
  });

  it("stops at the asset's last frame", () => {
    expect(frames(frameStrip(clip({ trimStart: 898 }), 40, 0, 120, 30, asset))).toEqual([898, 899, 899]);
  });

  it("asks for the blocks that hold the visible frames, once each", () => {
    expect(frameStrip(clip(), 40, 0, 120, 30, asset)?.blocks).toEqual([0]);
    expect(frameStrip(clip({ trimStart: 15 }), 40, 0, 120, 30, asset)?.blocks).toEqual([0, FRAME_STRIP_BLOCK]);
    expect(frameStrip(clip({ trimStart: 46 }), 40, 0, 120, 30, asset)?.blocks).toEqual([32, 48]);
  });

  it("has nothing to draw without a timed video asset", () => {
    const image: ImageClip = { id: "i1", type: "image", assetId: "a1", from: 0, durationInFrames: 90 };
    expect(frameStrip(image, 40, 0, 120, 30, asset)).toBeNull();
    expect(frameStrip(clip(), 40, 0, 120, 30, undefined)).toBeNull();
    expect(frameStrip(clip(), 40, 0, 120, 30, { ...asset, durationInFrames: undefined })).toBeNull();
    expect(frameStrip(clip(), 40, 120, 120, 30, asset)).toBeNull();
  });
});
