import { describe, expect, it } from "vitest";
import { emptyTimeline, type Timeline } from "@/lib/video/timelineSchema";
import { cutSilences, framesSeconds, silenceFrames, silenceTarget, type MediaClip } from "@/lib/video/silences";

function footage(): Timeline {
  const t = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 300 });
  t.assets.push({ id: "a", kind: "video", src: "media/a.mp4", name: "a.mp4", durationInFrames: 600, fps: 30 });
  const comp = t.compositions[0];
  comp.tracks = [
    { id: "v", name: "Video", kind: "video", clips: [{ id: "vc", type: "video", assetId: "a", from: 0, durationInFrames: 300, trimStart: 0 }] },
    { id: "au", name: "Audio", kind: "audio", clips: [{ id: "ac", type: "audio", assetId: "a", from: 0, durationInFrames: 300, trimStart: 0 }] },
    { id: "m", name: "Music", kind: "audio", locked: true, clips: [{ id: "music", type: "audio", assetId: "a", from: 0, durationInFrames: 300, trimStart: 0 }] },
  ];
  return t;
}

const clipOf = (t: Timeline, id: string) => t.compositions[0].tracks.flatMap((tr) => tr.clips).find((c) => c.id === id) as MediaClip;

describe("silenceTarget", () => {
  it("takes the selected clip, else the first video, else the first audio", () => {
    const comp = footage().compositions[0];
    expect(silenceTarget(comp, [])?.id).toBe("vc");
    expect(silenceTarget(comp, ["ac"])?.id).toBe("ac");
    comp.tracks[0].clips = [];
    expect(silenceTarget(comp, [])?.id).toBe("ac");
  });

  it("is null without video or audio", () => {
    const comp = footage().compositions[0];
    comp.tracks.forEach((tr) => (tr.clips = []));
    expect(silenceTarget(comp, [])).toBeNull();
  });
});

describe("silenceFrames", () => {
  it("maps asset frames to composition frames, keeping the padding but never the clip's edge", () => {
    const t = footage();
    const clip = clipOf(t, "vc");
    // 150 ms at 30 fps = 5 frames kept on each side.
    expect(silenceFrames(clip, 30, 30, [[0, 30], [60, 90]], 150)).toEqual([
      [0, 25],
      [65, 85],
    ]);
    // A silence that reaches the clip's end needs no padding there.
    expect(silenceFrames(clip, 30, 30, [[280, 300]], 150)).toEqual([[285, 300]]);
  });

  it("follows a clip's trim and a slower asset", () => {
    const t = footage();
    const clip = { ...clipOf(t, "vc"), from: 100, trimStart: 60, durationInFrames: 120 };
    // Asset 60 fps: asset frames 120–180 = 2–3 s; comp starts at 100 with 60 frames trimmed.
    expect(silenceFrames(clip, 30, 60, [[120, 180]], 0)).toEqual([[100, 130]]);
  });
});

describe("cutSilences", () => {
  it("cuts the frames out of every unlocked track, leaves the locked one, and reports them", () => {
    const cut = cutSilences(footage(), "Main", "vc", 30, [[60, 120]], 0)!;
    expect(cut.ranges).toEqual([[60, 120]]);
    expect(cut.removedFrames).toBe(60);
    const comp = cut.timeline.compositions[0];
    const spans = (i: number) => comp.tracks[i].clips.map((c) => [c.from, c.durationInFrames]);
    expect(spans(0)).toEqual([
      [0, 60],
      [60, 180],
    ]);
    expect(spans(1)).toEqual([
      [0, 60],
      [60, 180],
    ]);
    expect(spans(2)).toEqual([[0, 300]]);
  });

  it("gives the same cut for the same detection every time (the button and the tool go through it)", () => {
    const a = cutSilences(footage(), "Main", "vc", 30, [[0, 30], [200, 240]], 150)!;
    const b = cutSilences(footage(), "Main", "vc", 30, [[0, 30], [200, 240]], 150)!;
    const layout = (tl: Timeline) => tl.compositions[0].tracks.map((tr) => tr.clips.map((c) => [c.type, c.from, c.durationInFrames]));
    expect(layout(a.timeline)).toEqual(layout(b.timeline));
    expect(a.ranges).toEqual(b.ranges);
    expect(a.removedFrames).toBe(b.removedFrames);
  });

  it("is null when the clip is gone", () => {
    expect(cutSilences(footage(), "Main", "nope", 30, [[0, 30]], 0)).toBeNull();
  });
});

describe("framesSeconds", () => {
  it("adds the ranges at the composition's fps", () => {
    expect(framesSeconds([[0, 30], [90, 120]], 30)).toBe(2);
    expect(framesSeconds([], 30)).toBe(0);
  });
});
