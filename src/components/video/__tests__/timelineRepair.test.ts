import { describe, expect, it } from "vitest";
import { emptyTimeline, validateTimeline } from "@/lib/video/timelineSchema";
import { repairTimelineJson } from "../timelineRepair";

function withClips(froms: [number, number][]) {
  const tl = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 300 });
  const comp = tl.compositions[0];
  comp.tracks = [
    {
      id: "t1",
      name: "Text",
      kind: "text",
      clips: froms.map(([from, durationInFrames], i) => ({
        id: `c${i}`,
        type: "text" as const,
        from,
        durationInFrames,
        text: `T${i}`,
        style: { fontFamily: "Inter", fontSize: 40, fontWeight: 700, color: "#fff", align: "center" as const },
      })),
    },
  ];
  return tl;
}

describe("repairTimelineJson", () => {
  it("sorts clips that are out of order", () => {
    const tl = withClips([[0, 60], [165, 30], [60, 60]]);
    expect(validateTimeline(tl).ok).toBe(false);
    const r = repairTimelineJson(JSON.stringify(tl));
    expect(r.ok).toBe(true);
    const clips = JSON.parse(r.json).compositions[0].tracks[0].clips.map((c: { from: number }) => c.from);
    expect(clips).toEqual([0, 60, 165]);
  });

  it("moves overlapping clips to a new track of the same kind instead of retiming them", () => {
    const tl = withClips([[0, 100], [50, 100]]);
    const r = repairTimelineJson(JSON.stringify(tl));
    expect(r.ok).toBe(true);
    const tracks = JSON.parse(r.json).compositions[0].tracks;
    expect(tracks.map((t: { kind: string; clips: unknown[] }) => [t.kind, t.clips.length])).toEqual([["text", 1], ["text", 1]]);
    expect(tracks[1].clips[0].from).toBe(50);
  });

  it("shortens a clip whose speed curve reads past the end of its file, keeping the curve's shape", () => {
    const tl = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 388 });
    tl.assets.push({ id: "a1", kind: "video", name: "clip", src: "media/clip.mp4", durationInFrames: 388, fps: 30 } as never);
    tl.compositions[0].tracks[0].clips.push({
      id: "v1",
      type: "video",
      assetId: "a1",
      from: 0,
      durationInFrames: 388,
      trimStart: 0,
      speedCurve: { points: [{ frame: 0, speed: 0.5 }, { frame: 387, speed: 2 }] },
    } as never);
    expect(validateTimeline(tl).ok).toBe(false);
    const r = repairTimelineJson(JSON.stringify(tl));
    expect(r.errors).toEqual([]);
    const clip = JSON.parse(r.json).compositions[0].tracks[0].clips[0];
    expect(clip.durationInFrames).toBeLessThan(388);
    expect(clip.speedCurve.points.map((p: { speed: number }) => p.speed)).toEqual([0.5, 2]);
  });

  it("reports what it can't fix", () => {
    expect(repairTimelineJson("{ not json").ok).toBe(false);
  });
});
