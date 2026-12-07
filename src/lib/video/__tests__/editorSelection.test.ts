import { describe, expect, it } from "vitest";
import { emptyTimeline, type Composition, type Timeline } from "@/lib/video/timelineSchema";
import { selectionOf, selectionSpan, selectionText, withVideoSelection } from "@/lib/video/editorSelection";

function project(): { tl: Timeline; comp: Composition; video: string; audio: string } {
  const tl = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 600 });
  const comp = tl.compositions[0];
  tl.assets.push(
    { id: "asset-p", kind: "video", src: "media/plano-producto.mp4", name: "plano-producto.mp4" },
    { id: "asset-w", kind: "audio", src: "media/whoosh.wav", name: "whoosh.wav" },
  );
  comp.tracks[0].clips.push({ id: "clip-b", type: "video", assetId: "asset-p", from: 300, durationInFrames: 126, trimStart: 0 });
  comp.tracks[2].clips.push({ id: "clip-a", type: "audio", assetId: "asset-w", from: 290, durationInFrames: 200, trimStart: 0 });
  comp.markers.push({ id: "marker-1", frame: 132, label: "Intro" });
  return { tl, comp, video: comp.tracks[0].id, audio: comp.tracks[2].id };
}

const input = { slug: "promo-verano", playhead: 132.4, inPoint: null, outPoint: null } as const;

describe("selectionOf", () => {
  it("keeps the selected clips in timeline order, with their track, frames and label", () => {
    const { tl, comp, video, audio } = project();
    const sel = selectionOf(tl, comp, { ...input, clipIds: ["clip-b", "clip-a"] });
    expect(sel.clips).toEqual([
      { id: "clip-a", type: "audio", trackId: audio, from: 290, to: 490, label: "whoosh.wav" },
      { id: "clip-b", type: "video", trackId: video, from: 300, to: 426, label: "plano-producto.mp4" },
    ]);
    expect(sel.playhead).toBe(132);
    expect(sel.compositionId).toBe("Main");
    expect(sel.fps).toBe(30);
  });

  it("leaves out ids that no longer exist", () => {
    const { tl, comp } = project();
    expect(selectionOf(tl, comp, { ...input, clipIds: ["gone", "clip-b"] }).clips.map((c) => c.id)).toEqual(["clip-b"]);
  });

  it("carries the marker it was asked from, with its label", () => {
    const { tl, comp } = project();
    const sel = selectionOf(tl, comp, { ...input, clipIds: [], markerId: "marker-1" });
    expect(sel.marker).toEqual({ id: "marker-1", frame: 132, label: "Intro" });
    expect(sel.clips).toEqual([]);
  });

  it("carries the spot of an empty lane, clamped to frame 0", () => {
    const { tl, comp, audio } = project();
    const sel = selectionOf(tl, comp, { ...input, clipIds: [], point: { frame: -3, trackId: audio } });
    expect(sel.point).toEqual({ frame: 0, trackId: audio });
  });

  it("keeps In/Out as they are, null when absent", () => {
    const { tl, comp } = project();
    const sel = selectionOf(tl, comp, { ...input, clipIds: [], inPoint: 120, outPoint: 210 });
    expect([sel.inPoint, sel.outPoint]).toEqual([120, 210]);
  });
});

describe("selectionSpan", () => {
  it("covers the clips, else the marker, else In/Out around a spot, else the spot", () => {
    const { tl, comp } = project();
    const clips = selectionOf(tl, comp, { ...input, clipIds: ["clip-b", "clip-a"] });
    expect(selectionSpan(clips)).toEqual({ from: 290, to: 490 });
    const marker = selectionOf(tl, comp, { ...input, clipIds: [], markerId: "marker-1" });
    expect(selectionSpan(marker)).toEqual({ from: 132, to: null });
    const inOut = selectionOf(tl, comp, { ...input, clipIds: [], inPoint: 100, outPoint: 200, point: { frame: 150 } });
    expect(selectionSpan(inOut)).toEqual({ from: 100, to: 200 });
    const spot = selectionOf(tl, comp, { ...input, clipIds: [], point: { frame: 77 } });
    expect(selectionSpan(spot)).toEqual({ from: 77, to: null });
    expect(selectionSpan(selectionOf(tl, comp, { ...input, clipIds: [] }))).toBeNull();
  });
});

describe("selectionText", () => {
  it("is the same block every time, line by line, with none where there is nothing", () => {
    const { tl, comp, video } = project();
    const text = selectionText(selectionOf(tl, comp, { ...input, clipIds: ["clip-b"] }));
    expect(text).toBe(
      [
        "Video editor selection: project videos/promo-verano, composition Main (30 fps). Frames; ends are exclusive.",
        `Clips: clip-b video "plano-producto.mp4" on track ${video}, 300–426.`,
        "Point: none.",
        "Marker: none.",
        "Comment: none.",
        "Playhead: frame 132.",
        "In/out: none.",
      ].join("\n"),
    );
  });

  it("writes every line even when nothing is selected", () => {
    const { tl, comp } = project();
    const lines = selectionText(selectionOf(tl, comp, { ...input, clipIds: [] })).split("\n");
    expect(lines).toHaveLength(7);
    expect(lines.slice(1, 6)).toEqual(["Clips: none.", "Point: none.", "Marker: none.", "Comment: none.", "Playhead: frame 132."]);
  });

  it("quotes the marker and the point with their track and frame", () => {
    const { tl, comp, audio } = project();
    const marker = selectionText(selectionOf(tl, comp, { ...input, clipIds: [], markerId: "marker-1" }));
    expect(marker).toContain('Marker: marker-1 at frame 132 "Intro".');
    const point = selectionText(selectionOf(tl, comp, { ...input, clipIds: [], point: { frame: 150, trackId: audio } }));
    expect(point).toContain(`Point: frame 150 on track ${audio}.`);
  });

  it("does not let a label break the block onto another line", () => {
    const { tl, comp } = project();
    comp.tracks[0].clips[0].name = 'a "quoted"\nname';
    const text = selectionText(selectionOf(tl, comp, { ...input, clipIds: ["clip-b"] }));
    expect(text.split("\n")[1]).toContain(`"a 'quoted' name"`);
  });
});

describe("a comment as the selection", () => {
  it("names the comment it was asked from, with its number, frame and note", () => {
    const { tl, comp } = project();
    comp.comments = [{ id: "comment-1", number: 2, frame: 132, note: 'el corte "se siente" lento', author: "user", createdAt: 1 }];
    const text = selectionText(selectionOf(tl, comp, { ...input, clipIds: [], commentId: "comment-1" }));
    expect(text).toContain(`Comment: #2 at frame 132 "el corte 'se siente' lento" (open).`);
  });

  it("says so when the comment is already resolved", () => {
    const { tl, comp } = project();
    comp.comments = [{ id: "comment-1", number: 1, frame: 10, note: "hola", author: "user", createdAt: 1, resolution: { by: "agent", at: 2 } }];
    expect(selectionText(selectionOf(tl, comp, { ...input, clipIds: [], commentId: "comment-1" }))).toContain("Comment: #1 at frame 10 \"hola\" (resolved).");
  });
});

describe("withVideoSelection", () => {
  it("puts the block before the user's words, exactly once", () => {
    const { tl, comp } = project();
    const sel = selectionOf(tl, comp, { ...input, clipIds: ["clip-b"] });
    expect(withVideoSelection("pon aquí un zoom", sel)).toBe(`${selectionText(sel)}\n\npon aquí un zoom`);
  });

  it("returns the words untouched when the message carries no selection", () => {
    expect(withVideoSelection("hola", undefined)).toBe("hola");
  });
});
