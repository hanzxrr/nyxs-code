// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ invoke }));
import { isWindowInFront, onWindowInFront } from "@/lib/windowInFront";

let focused = true;
let off: (() => void) | null = null;
const lose = async () => {
  focused = false;
  window.dispatchEvent(new Event("blur"));
  await vi.advanceTimersByTimeAsync(200);
};

beforeEach(() => {
  vi.useFakeTimers();
  focused = true;
  invoke.mockReset();
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
});
afterEach(() => {
  off?.();
  off = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("rests when another app comes to the front, and wakes with the page's focus", async () => {
  const heard = vi.fn(() => undefined);
  off = onWindowInFront(heard);
  invoke.mockResolvedValue(false);
  await lose();
  expect(isWindowInFront()).toBe(false);
  focused = true;
  window.dispatchEvent(new Event("focus"));
  expect(isWindowInFront()).toBe(true);
  expect(heard).toHaveBeenCalledTimes(2);
});

it("goes on while the built-in browser has the focus, and notices leaving from there", async () => {
  off = onWindowInFront(() => undefined);
  invoke.mockResolvedValue(true);
  await lose();
  expect(isWindowInFront()).toBe(true);
  invoke.mockResolvedValue(false);
  await vi.advanceTimersByTimeAsync(2500);
  expect(isWindowInFront()).toBe(false);
  invoke.mockResolvedValue(true);
  await vi.advanceTimersByTimeAsync(2500);
  expect(isWindowInFront()).toBe(true);
});

it("goes on when Rust doesn't answer, and asks nothing with nobody listening or the page in focus", async () => {
  off = onWindowInFront(() => undefined);
  invoke.mockRejectedValue(new Error("no"));
  await lose();
  expect(isWindowInFront()).toBe(true);
  off();
  off = null;
  invoke.mockClear();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(invoke).not.toHaveBeenCalled();
  focused = true;
  off = onWindowInFront(() => undefined);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(invoke).not.toHaveBeenCalled();
});
