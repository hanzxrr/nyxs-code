// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ invoke }));
vi.mock("@/lib/appearance", () => ({ useReducedMotion: () => false }));
import { NyxsMascot } from "@/components/NyxsMascot";

let focused = true;

beforeEach(() => {
  vi.useFakeTimers();
  focused = true;
  invoke.mockReset();
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const frame = (c: HTMLElement) => c.querySelector("svg")!.innerHTML;

it("moves while Nyxs is in front and holds still behind another app", async () => {
  const { container, unmount } = render(<NyxsMascot mood="think" />);
  const seen = new Set<string>();
  for (let i = 0; i < 12; i++) {
    await act(() => vi.advanceTimersByTimeAsync(1000 / 12));
    seen.add(frame(container));
  }
  expect(seen.size).toBeGreaterThan(1);

  // Another app comes to the front: Rust says so once the page has lost the focus.
  invoke.mockResolvedValue(false);
  focused = false;
  await act(async () => {
    window.dispatchEvent(new Event("blur"));
    await vi.advanceTimersByTimeAsync(200);
  });
  const behind = frame(container);
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(frame(container)).toBe(behind);

  // Back in front, it goes on.
  focused = true;
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  const after = new Set<string>();
  for (let i = 0; i < 12; i++) {
    await act(() => vi.advanceTimersByTimeAsync(1000 / 12));
    after.add(frame(container));
  }
  expect(after.size).toBeGreaterThan(1);
  unmount();
});
