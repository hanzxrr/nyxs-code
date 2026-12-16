// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn(async () => null) }));

const { useNow } = await import("@/lib/useNow");
const { IDLE_MS } = await import("@/lib/windowInFront");

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("moves every 30 s while the window is in use, rests idle, and catches up on waking", async () => {
  let renders = 0;
  const hook = renderHook(() => {
    renders++;
    return useNow();
  });
  const start = hook.result.current;
  await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
  expect(hook.result.current).toBeGreaterThan(start);

  // Idle for ten minutes: no render.
  await act(async () => void (await vi.advanceTimersByTimeAsync(IDLE_MS)));
  const before = renders;
  await act(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)));
  expect(renders).toBe(before);

  const asleep = hook.result.current;
  await act(async () => void window.dispatchEvent(new Event("pointermove")));
  expect(hook.result.current).toBeGreaterThan(asleep);
  hook.unmount();
});

it("doesn't tick for a feature that's off", async () => {
  let renders = 0;
  const hook = renderHook(() => {
    renders++;
    return useNow(false);
  });
  await act(async () => void (await vi.advanceTimersByTimeAsync(2 * 60_000)));
  expect(renders).toBe(1);
  hook.unmount();
});
