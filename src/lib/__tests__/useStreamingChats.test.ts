// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useStreamingChats } from "@/lib/useStreamingChats";

describe("useStreamingChats compacting", () => {
  it("tracks compaction per chat, so one chat's /compact doesn't show on the others", () => {
    const { result } = renderHook(() => useStreamingChats());
    act(() => result.current.setCompacting("a", true));
    expect(result.current.compactingIds.has("a")).toBe(true);
    expect(result.current.compactingIds.has("b")).toBe(false);

    act(() => result.current.setCompacting("b", true));
    // A compaction finishing in a background chat clears only that chat.
    act(() => result.current.setCompacting("a", false));
    expect([...result.current.compactingIds]).toEqual(["b"]);
  });

  it("keeps when a compaction started, however often it is reported", () => {
    vi.useFakeTimers({ now: 1_000 });
    const { result } = renderHook(() => useStreamingChats());
    act(() => result.current.setCompacting("a", true));
    vi.setSystemTime(9_000);
    act(() => result.current.setCompacting("a", true));
    expect(result.current.compactingSince.get("a")).toBe(1_000);
    vi.useRealTimers();
  });

  it("keeps the same set when nothing changes", () => {
    const { result } = renderHook(() => useStreamingChats());
    const before = result.current.compactingIds;
    act(() => result.current.setCompacting("a", false));
    expect(result.current.compactingIds).toBe(before);
  });
});
