import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SPLIT, MAX_SPLIT, MIN_SPLIT, clampSplit, comparableClip, getCompare, setCompare, withoutEffects } from "../compare";
import type { Composition, Timeline, VideoClip } from "../timelineSchema";

const clip = (id: string, over: Partial<VideoClip> = {}): VideoClip => ({
  id,
  type: "video",
  assetId: "a1",
  from: 0,
  durationInFrames: 90,
  trimStart: 0,
  ...over,
});
const brightness = { kind: "brightness" as const, amount: 1.2 };
const composition = (clips: VideoClip[]): Composition => ({
  id: "main",
  name: "Main",
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 300,
  background: "#000000",
  tracks: [{ id: "v1", name: "Video", kind: "video", clips }],
  markers: [],
});
const timeline = (clips: VideoClip[]): Timeline => ({ version: 1, assets: [], compositions: [composition(clips)] });

afterEach(() => setCompare(null));

describe("the before/after comparison", () => {
  it("keeps the curtain between a quarter and three quarters", () => {
    expect(clampSplit(0.1)).toBe(MIN_SPLIT);
    expect(clampSplit(0.9)).toBe(MAX_SPLIT);
    expect(clampSplit(0.333)).toBe(0.33);
    expect(clampSplit(Number.NaN)).toBe(DEFAULT_SPLIT);
  });

  it("sets the state the button, the drag and the tool share", () => {
    setCompare({ clipId: "c1", split: 0.9 });
    expect(getCompare()).toEqual({ clipId: "c1", split: MAX_SPLIT });
    setCompare({ clipId: "c1", split: 0.4 });
    expect(getCompare()).toEqual({ clipId: "c1", split: 0.4 });
    setCompare(null);
    expect(getCompare()).toBeNull();
  });

  it("needs exactly one selected clip, and one with effects", () => {
    const main = composition([clip("c1", { effects: [brightness] }), clip("c2")]);
    expect(comparableClip(main, ["c1"])?.id).toBe("c1");
    expect(comparableClip(main, ["c1", "c2"])).toBeNull();
    expect(comparableClip(main, [])).toBeNull();
    expect(comparableClip(main, ["c2"])).toBeNull();
    expect(comparableClip(main, ["nope"])).toBeNull();
  });

  it("takes the effects out of that clip only, without touching the document", () => {
    const doc = timeline([clip("c1", { effects: [brightness] }), clip("c2", { effects: [brightness] })]);
    const stripped = withoutEffects(doc, "main", "c1")!;
    const clips = stripped.compositions[0].tracks[0].clips;
    expect(clips[0]).not.toHaveProperty("effects");
    expect(clips[1]).toHaveProperty("effects");
    expect(doc.compositions[0].tracks[0].clips[0]).toHaveProperty("effects");
    expect(withoutEffects(doc, "main", "nope")).toBeNull();
    expect(withoutEffects(doc, "other", "c1")).toBeNull();
  });
});
