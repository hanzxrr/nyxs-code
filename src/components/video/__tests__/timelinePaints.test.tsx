// @vitest-environment jsdom
import { Profiler, memo, type ReactNode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Timeline } from "@/lib/video/timelineSchema";
import { openTimeline, resetTimelineStoreForTests, setTimelineIo, timelineActions } from "@/lib/video/timelineStore";

// Counts the renders of each row and clip with their memo intact: the inner function of the
// memoized component is what runs only when the props really changed.
const counts = vi.hoisted(() => ({ header: 0, clip: 0 }));

vi.mock("../timeline/TrackHeader", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../timeline/TrackHeader")>();
  const inner = (mod.TrackHeader as unknown as { type: (p: never) => ReactNode }).type;
  return { ...mod, TrackHeader: memo((p: never) => { counts.header += 1; return inner(p); }) };
});

vi.mock("../timeline/TimelineClip", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../timeline/TimelineClip")>();
  const inner = (mod.TimelineClip as unknown as { type: (p: never) => ReactNode }).type;
  return { ...mod, TimelineClip: memo((p: never) => { counts.clip += 1; return inner(p); }) };
});

// The clips' thumbnails and waveforms ask the backend for media; the paint test needs none.
vi.mock("../timeline/mediaCache", () => ({ useThumbnails: () => [], useWaveform: () => [], useFrames: () => new Map() }));

const { Timeline } = await import("../timeline/Timeline");

const TRACKS = 8;
const PER_TRACK = 30;
const LENGTH = 100;

function text(id: string, from: number): Clip {
  return {
    id,
    type: "text",
    from,
    durationInFrames: LENGTH,
    text: id,
    style: { fontFamily: "Inter", fontSize: 40, fontWeight: 600, color: "#ffffff", align: "center" },
  };
}

function doc(): Timeline {
  return {
    version: 1,
    assets: [],
    compositions: [
      {
        id: "Main",
        name: "Main",
        width: 1920,
        height: 1080,
        fps: 30,
        durationInFrames: 3000,
        background: "#000000",
        tracks: Array.from({ length: TRACKS }, (_, t) => ({
          id: `t${t}`,
          name: `Track ${t}`,
          kind: "text" as const,
          clips: Array.from({ length: PER_TRACK }, (_, i) => text(`c${t}-${i}`, i * LENGTH)),
        })),
        markers: [],
      },
    ],
  };
}

beforeEach(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  setTimelineIo({ read: async () => JSON.stringify(doc()), write: async () => {}, watch: () => () => {} });
});

afterEach(() => {
  cleanup();
  resetTimelineStoreForTests();
  setTimelineIo();
});

describe("Timeline while the project is edited", () => {
  it("repaints one clip per edit, not every row", async () => {
    await openTimeline("ws", "slug");
    timelineActions.setZoom(1);
    const durations: number[] = [];
    render(
      <Profiler id="timeline" onRender={(_id, _phase, actual) => durations.push(actual)}>
        <Timeline />
      </Profiler>,
    );

    const first = { ...counts };
    const edits: { header: number; clip: number }[] = [];
    for (let i = 0; i < 10; i++) {
      counts.header = 0;
      counts.clip = 0;
      act(() => timelineActions.updateClip(`c2-${i}`, { durationInFrames: LENGTH - 1 - i }, "paint"));
      edits.push({ header: counts.header, clip: counts.clip });
    }

    expect(first.header).toBe(TRACKS);
    // The edited track and its clip, plus the clip after it when the edit changes whether they
    // join (which offers a transition). The other rows keep their props and don't repaint.
    expect(edits.every((e) => e.header <= 1)).toBe(true);
    expect(edits.every((e) => e.clip <= 2)).toBe(true);
    expect(Math.max(...edits.map((e) => e.clip))).toBe(2);
  });

  it("does not repaint while the player moves the playhead", async () => {
    await openTimeline("ws", "slug");
    timelineActions.setZoom(1);
    const commits: number[] = [];
    render(
      <Profiler id="timeline" onRender={(_id, _phase, actual) => commits.push(actual)}>
        <Timeline />
      </Profiler>,
    );

    counts.header = 0;
    counts.clip = 0;
    commits.length = 0;
    for (let i = 0; i < 20; i++) act(() => timelineActions.setPlayhead(i * 3, "player"));

    // Only the playhead's own islands commit (line, timecode and grip): no row, no clip.
    expect(counts.header).toBe(0);
    expect(counts.clip).toBe(0);
    expect(commits.length).toBeLessThanOrEqual(20);
  });
});
