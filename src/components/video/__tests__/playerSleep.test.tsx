// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../playerClient", () => ({
  acquirePlayer: async () => ({ url: "http://127.0.0.1:9/" }),
  releasePlayer: () => {},
  resetPlayer: async () => {},
}));
vi.mock("@/lib/video/panSources", () => ({ panUrlsFor: () => ({}), subscribePanSources: () => () => {}, usePanSources: () => {} }));

import { emptyTimeline } from "@/lib/video/timelineSchema";
import { closeTimeline, openTimeline, resetTimelineStoreForTests, setTimelineIo } from "@/lib/video/timelineStore";
import { playerOf, type VideoTarget } from "@/lib/video/videoControl";
import { SLEEP_AFTER_MS, usePlayer } from "../usePlayer";

function Player({ visible }: { visible: boolean }) {
  const { state } = usePlayer("ws", "promo", 0, visible);
  return state.url && !state.asleep ? <i data-testid="page" /> : null;
}

const target = { kind: "live", workspace: "ws", slug: "promo" } as VideoTarget;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(async () => {
  vi.useFakeTimers();
  resetTimelineStoreForTests();
  const tl = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 300 });
  setTimelineIo({ read: async () => JSON.stringify(tl), write: async () => {}, watch: () => () => {} });
  await openTimeline("ws", "promo");
});

afterEach(() => {
  cleanup();
  void closeTimeline();
  vi.useRealTimers();
});

describe("a video player out of sight", () => {
  it("lets its page go after a while and loads it again when it's back on screen", async () => {
    const view = render(<Player visible />);
    await pass(SLEEP_AFTER_MS * 2);
    expect(view.queryByTestId("page")).not.toBeNull();
    view.rerender(<Player visible={false} />);
    await pass(SLEEP_AFTER_MS - 1000);
    expect(view.queryByTestId("page")).not.toBeNull();
    await pass(2000);
    expect(view.queryByTestId("page")).toBeNull();
    view.rerender(<Player visible />);
    expect(view.queryByTestId("page")).not.toBeNull();
  });

  it("wakes when the agent asks for it, and sleeps again after", async () => {
    const view = render(<Player visible={false} />);
    await pass(SLEEP_AFTER_MS + 1000);
    expect(view.queryByTestId("page")).toBeNull();
    act(() => void playerOf(target).state());
    expect(view.queryByTestId("page")).not.toBeNull();
    await pass(SLEEP_AFTER_MS + 1000);
    expect(view.queryByTestId("page")).toBeNull();
  });
});
