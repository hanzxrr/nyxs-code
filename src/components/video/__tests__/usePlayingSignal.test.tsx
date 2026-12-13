// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const playerPlaying = vi.hoisted(() => vi.fn(async (_since: number | null) => {}));
vi.mock("@/lib/video/videoApi", () => ({ playerPlaying }));

import { SAY_EVERY_MS, usePlayingSignal } from "../usePlayingSignal";

beforeEach(() => {
  vi.useFakeTimers({ now: 50_000 });
  playerPlaying.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const said = () => playerPlaying.mock.calls.map(([since]) => since);

it("says it plays, again every few seconds with the same start, and once that it stopped", async () => {
  const hook = renderHook(({ playing }) => usePlayingSignal(playing), { initialProps: { playing: false } });
  await vi.advanceTimersByTimeAsync(SAY_EVERY_MS);
  expect(said()).toEqual([]);
  const start = Date.now();
  hook.rerender({ playing: true });
  await vi.advanceTimersByTimeAsync(SAY_EVERY_MS * 2);
  expect(said()).toEqual([start, start, start]);
  hook.rerender({ playing: false });
  await vi.advanceTimersByTimeAsync(SAY_EVERY_MS * 2);
  expect(said()).toEqual([start, start, start, null]);
});

it("never lets a pause overtake the word before it, and goes on after a failure", async () => {
  let written = () => {};
  playerPlaying.mockImplementationOnce(() => new Promise<void>((r) => { written = r; }));
  const hook = renderHook(() => usePlayingSignal(true));
  await vi.advanceTimersByTimeAsync(0);
  hook.unmount();
  await vi.advanceTimersByTimeAsync(0);
  expect(said()).toHaveLength(1);
  written();
  await vi.advanceTimersByTimeAsync(0);
  expect(said().at(-1)).toBeNull();

  playerPlaying.mockRejectedValueOnce(new Error("no folder"));
  renderHook(() => usePlayingSignal(true)).unmount();
  await vi.advanceTimersByTimeAsync(0);
  expect(said().at(-1)).toBeNull();
});
