// @vitest-environment jsdom
import { Profiler } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Timeline } from "@/lib/video/timelineSchema";
import { getComposition } from "@/lib/video/timelineOps";
import { getPlayhead, openTimeline, resetTimelineStoreForTests, setTimelineIo, timelineActions } from "@/lib/video/timelineStore";

// Counts how many components ask for translations each time the playhead moves: the inspector's
// sections all do, the islands that follow the playhead don't.
const rendered = vi.hoisted(() => ({ translationCalls: 0 }));

vi.mock("@/lib/i18n", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/i18n")>();
  return {
    ...mod,
    useTranslations: () => {
      rendered.translationCalls += 1;
      return mod.useTranslations();
    },
  };
});

const { ClipInspector } = await import("../inspector/ClipInspector");

const clip: Clip = {
  id: "c1",
  type: "video",
  assetId: "a1",
  from: 0,
  durationInFrames: 120,
  trimStart: 0,
  transform: { x: { keyframes: [{ frame: 0, value: 100 }, { frame: 20, value: 300 }] }, y: 540, scale: 1, rotation: 0, anchor: "center" },
  volume: { keyframes: [{ frame: 0, value: 1 }, { frame: 20, value: 0 }] },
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

beforeEach(() => {
  setTimelineIo({ read: async () => JSON.stringify(doc()), write: async () => {}, watch: () => () => {} });
});

afterEach(() => {
  cleanup();
  resetTimelineStoreForTests();
  setTimelineIo();
});

describe("ClipInspector while the player runs", () => {
  it("redraws only the values that follow the playhead, one commit per frame", async () => {
    await openTimeline("ws", "slug");
    const timeline = doc();
    const comp = getComposition(timeline, "Main")!;
    const durations: number[] = [];
    render(
      <Profiler id="inspector" onRender={(_id, _phase, actual) => durations.push(actual)}>
        <ClipInspector clip={clip} comp={comp} timeline={timeline} workspace="ws" slug="slug" />
      </Profiler>,
    );

    const steps: { translations: number; commits: number }[] = [];
    for (let i = 1; i <= 20; i++) {
      rendered.translationCalls = 0;
      durations.length = 0;
      act(() => timelineActions.setPlayhead(10 + i % 10));
      steps.push({ translations: rendered.translationCalls, commits: durations.length });
    }
    // Only the rows that show a value at the playhead repaint: no section asks for its texts again.
    expect(steps.every((s) => s.translations === 0)).toBe(true);
    expect(steps.every((s) => s.commits === 1)).toBe(true);
    // The value at the playhead still follows it.
    act(() => timelineActions.setPlayhead(10));
    const x = document.querySelector<HTMLInputElement>('input[aria-label="X"]');
    expect(x?.value).toBe("200");
    expect(getPlayhead()).toBe(10);
  });
});