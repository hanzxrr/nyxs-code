// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Timeline } from "@/lib/video/timelineSchema";
import { getComposition } from "@/lib/video/timelineOps";
import { revealClipSection } from "@/lib/video/inspectorFocus";
import { getTimelineState, openTimeline, resetTimelineStoreForTests, setTimelineIo, SHOW_CLIP_PROPERTIES_EVENT } from "@/lib/video/timelineStore";
import { ClipInspector } from "../inspector/ClipInspector";

const clip: Clip = {
  id: "c1",
  type: "video",
  assetId: "a1",
  from: 0,
  durationInFrames: 120,
  trimStart: 0,
};

function doc(): Timeline {
  return {
    version: 1,
    assets: [{ id: "a1", kind: "video", src: "media/a.mp4", name: "a.mp4", durationInFrames: 300, fps: 30, width: 1920, height: 1080 }],
    compositions: [
      {
        id: "Main",
        name: "Main",
        width: 1920,
        height: 1080,
        fps: 30,
        durationInFrames: 300,
        background: "#000000",
        tracks: [{ id: "t1", name: "Video", kind: "video", clips: [clip] }],
        markers: [],
      },
    ],
  };
}

const scrolled = vi.fn();

beforeEach(() => {
  setTimelineIo({ read: async () => JSON.stringify(doc()), write: async () => {}, watch: () => () => {} });
  Element.prototype.scrollIntoView = scrolled;
  scrolled.mockClear();
});

afterEach(() => {
  cleanup();
  resetTimelineStoreForTests();
  setTimelineIo();
});

describe("the clip menu's Speed entry", () => {
  it("selects the clip, asks for the inspector and marks its speed row", async () => {
    await openTimeline("ws", "slug");
    const timeline = doc();
    const comp = getComposition(timeline, "Main")!;
    render(<ClipInspector clip={clip} comp={comp} timeline={timeline} workspace="ws" slug="slug" />);

    const asked: string[] = [];
    const onProperties = () => asked.push("properties");
    window.addEventListener(SHOW_CLIP_PROPERTIES_EVENT, onProperties);

    act(() => revealClipSection("c1", "speed"));

    expect(asked).toEqual(["properties"]);
    expect(getTimelineState().selection.clipIds).toEqual(["c1"]);
    const row = document.querySelector<HTMLElement>('[data-inspector-section="speed"]');
    expect(row).not.toBeNull();
    expect(scrolled).toHaveBeenCalled();
    expect(row?.style.boxShadow).toContain("var(--accent)");
    window.removeEventListener(SHOW_CLIP_PROPERTIES_EVENT, onProperties);
  });
});
