import { describe, expect, it } from "vitest";
import { emptyTimeline, type CaptionsClip, type Timeline } from "@/lib/video/timelineSchema";
import {
  cutTranscriptWords,
  fillerWordRanges,
  normalizeWordRanges,
  transcriptListing,
  transcriptOf,
  transcriptParagraphs,
  wordRangesToFrames,
} from "@/lib/video/transcript";

function footage(): Timeline {
  const t = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 300 });
  t.assets.push({ id: "a", kind: "video", src: "media/a.mp4", name: "a.mp4", durationInFrames: 600, fps: 30 });
  const comp = t.compositions[0];
  comp.tracks = [
    { id: "v", name: "Video", kind: "video", clips: [{ id: "clip", type: "video", assetId: "a", from: 0, durationInFrames: 300, trimStart: 0 }] },
    {
      id: "t",
      name: "Captions",
      kind: "text",
      clips: [
        {
          id: "caps",
          type: "captions",
          from: 0,
          durationInFrames: 300,
          mode: "line",
          style: { fontFamily: "Inter", fontSize: 60, fontWeight: 800, color: "#fff", align: "center" },
          captions: [
            { text: " So", startMs: 0, endMs: 500 },
            { text: " um", startMs: 500, endMs: 1000 },
            { text: " this", startMs: 1000, endMs: 1500 },
            { text: " is,", startMs: 1500, endMs: 2000 },
            { text: " you", startMs: 2000, endMs: 2500 },
            { text: " know,", startMs: 2500, endMs: 3000 },
            { text: " great", startMs: 3000, endMs: 4000 },
          ],
        },
      ],
    },
    { id: "m", name: "Music", kind: "audio", locked: true, clips: [{ id: "music", type: "audio", assetId: "a", from: 0, durationInFrames: 300, trimStart: 0 }] },
  ];
  return t;
}

describe("transcriptOf", () => {
  it("reads every captions clip of the track in order, trimmed and renumbered", () => {
    const t = footage();
    const clip = t.compositions[0].tracks[1].clips[0] as CaptionsClip;
    clip.durationInFrames = 120; // 4 s: the last caption is past the clip's end
    const second: CaptionsClip = { ...clip, id: "caps2", from: 120, durationInFrames: 60, captions: [{ text: "after", startMs: 0, endMs: 500 }] };
    t.compositions[0].tracks[1].clips.push(second);

    const tr = transcriptOf(t.compositions[0])!;
    expect(tr.trackId).toBe("t");
    expect(tr.clipIds).toEqual(["caps", "caps2"]);
    expect(tr.words.map((w) => w.text)).toEqual(["So", "um", "this", "is,", "you", "know,", "great", "after"]);
    expect(tr.words.map((w) => w.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // capa2 starts at frame 120 = 4000 ms.
    expect(tr.words[7]).toMatchObject({ startMs: 4000, endMs: 4500, clipId: "caps2" });
  });

  it("is null without captions", () => {
    const t = footage();
    t.compositions[0].tracks[1].clips = [];
    expect(transcriptOf(t.compositions[0])).toBeNull();
  });
});

describe("transcriptParagraphs", () => {
  it("starts a new paragraph after a long pause", () => {
    const t = footage();
    const caps = (t.compositions[0].tracks[1].clips[0] as CaptionsClip).captions;
    caps[4].startMs = 4000;
    caps[4].endMs = 4500;
    const words = transcriptOf(t.compositions[0])!.words;
    expect(transcriptParagraphs(words, 800)).toEqual([
      [0, 3],
      [4, 6],
    ]);
  });
});

describe("wordRangesToFrames", () => {
  const words = transcriptOf(footage().compositions[0])!.words;

  it("pads the cut but never into the neighbouring words", () => {
    expect(wordRangesToFrames(words, [[1, 1]], 30, 40)).toEqual([[15, 30]]);
    expect(wordRangesToFrames(words, [[2, 3]], 30, 100)).toEqual([[30, 60]]);
  });

  it("merges touching ranges", () => {
    expect(wordRangesToFrames(words, [[1, 1], [2, 2]], 30, 0)).toEqual([[15, 45]]);
  });

  it("clamps, merges and drops ranges that start past the last word", () => {
    expect(normalizeWordRanges(words, [[5, 3], [-4, 1], [9, 12], [2, 2]])).toEqual([[0, 5]]);
  });
});

describe("fillerWordRanges", () => {
  it("finds the fillers the agent cuts with remove_fillers", () => {
    const words = transcriptOf(footage().compositions[0])!.words;
    expect(fillerWordRanges(words)).toEqual([[1, 1]]);
  });
});

describe("cutTranscriptWords", () => {
  it("cuts the words out of every unlocked track and leaves the locked one", () => {
    const t = footage();
    const tr = transcriptOf(t.compositions[0])!;
    const cut = cutTranscriptWords(t, "Main", tr, [[1, 1]]);
    expect(cut.words).toBe(1);
    expect(cut.frames).toEqual([[15, 30]]);
    expect(cut.removedFrames).toBe(15);
    const comp = cut.timeline.compositions[0];
    expect(comp.tracks[0].clips.map((c) => [c.from, c.durationInFrames, c.type === "video" ? c.trimStart : null])).toEqual([
      [0, 15, 0],
      [15, 270, 30],
    ]);
    expect(comp.tracks[2].clips).toHaveLength(1);
    // The cut captions no longer say it.
    const said = comp.tracks[1].clips.flatMap((c) => (c.type === "captions" ? c.captions.map((x) => x.text.trim()) : [])).join(" ");
    expect(said).toBe("So this is, you know, great");
  });

  it("gives the same cut for the same words, every time (the editor and the agent go through it)", () => {
    const a = cutTranscriptWords(footage(), "Main", transcriptOf(footage().compositions[0])!, [[1, 1], [5, 5]]);
    const b = cutTranscriptWords(footage(), "Main", transcriptOf(footage().compositions[0])!, [[1, 1], [5, 5]]);
    // Split clips take fresh ids; the frames and the result are what must match.
    const layout = (tl: Timeline) => tl.compositions[0].tracks.map((tr) => tr.clips.map((c) => [c.type, c.from, c.durationInFrames]));
    expect(layout(a.timeline)).toEqual(layout(b.timeline));
    expect(a.frames).toEqual(b.frames);
    expect([a.words, a.removedFrames]).toEqual([b.words, b.removedFrames]);
  });

  it("does nothing for an empty range list", () => {
    const t = footage();
    const cut = cutTranscriptWords(t, "Main", transcriptOf(t.compositions[0])!, []);
    expect(cut.timeline).toBe(t);
    expect(cut.removedFrames).toBe(0);
  });
});

describe("transcriptListing", () => {
  it("numbers the words the agent cuts by index", () => {
    const tr = transcriptOf(footage().compositions[0])!;
    expect(transcriptListing(tr, 0, 2)).toBe("0:00 [0]So [1]um [2]this");
  });
});
