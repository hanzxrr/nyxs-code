// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";

const rag = vi.hoisted(() => ({
  ragConfig: vi.fn(() => ({ enabled: true, autoIndex: true })),
  ragServiceAllowed: vi.fn(async () => true),
  ragSyncKeywords: vi.fn(async () => ({})),
  ragIndex: vi.fn(async () => {}),
}));
vi.mock("@/lib/rag", () => rag);

import { useRagAutoIndex } from "@/lib/useRagAutoIndex";
import { requestRagIndex, ragRunStatus } from "@/lib/ragStatus";

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("useRagAutoIndex", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it("indexes at once when the user asks, even while a reply is streaming", async () => {
    renderHook(() => useRagAutoIndex(null, false));
    act(() => requestRagIndex("/ws"));
    await flush();
    expect(rag.ragIndex).toHaveBeenCalledWith("/ws", expect.any(Function));
  });

  it("keeps an automatic pass for when replies end", async () => {
    const { result, rerender } = renderHook(({ idle }) => useRagAutoIndex(null, idle), { initialProps: { idle: false } });
    act(() => result.current("/ws"));
    await flush();
    expect(rag.ragSyncKeywords).not.toHaveBeenCalled();
    rerender({ idle: true });
    await flush();
    expect(rag.ragIndex).toHaveBeenCalledTimes(1);
  });

  it("shows indexing while the keyword pass runs", async () => {
    let release!: () => void;
    rag.ragSyncKeywords.mockImplementationOnce(() => new Promise((r) => { release = () => r({}); }));
    renderHook(() => useRagAutoIndex(null, true));
    act(() => requestRagIndex("/ws2"));
    await flush();
    expect(ragRunStatus("/ws2")?.state).toBe("indexing");
    release();
    await flush();
    expect(ragRunStatus("/ws2")).toBeUndefined();
  });

  it("runs a request made during a pass once that pass ends", async () => {
    let release!: () => void;
    rag.ragIndex.mockImplementationOnce(() => new Promise<void>((r) => { release = r; }));
    renderHook(() => useRagAutoIndex(null, true));
    act(() => requestRagIndex("/ws"));
    await flush();
    act(() => requestRagIndex("/ws"));
    await flush();
    expect(rag.ragIndex).toHaveBeenCalledTimes(1);
    release();
    await flush();
    await flush();
    expect(rag.ragIndex).toHaveBeenCalledTimes(2);
  });
});
