import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/claudeCode", () => ({ claudePlanRefusal: () => null }));
vi.mock("@/lib/sessionBridge", () => ({ sessionBridge: () => null }));

import { dueResumes, RESUME_DELAY_MS, STALE_MS } from "@/lib/limitAutoResume";

describe("dueResumes", () => {
  const reset = 1_000_000_000;

  it("waits a little past the reset before resuming", () => {
    expect(dueResumes({ a: reset }, reset).due).toEqual([]);
    expect(dueResumes({ a: reset }, reset + RESUME_DELAY_MS).due).toEqual(["a"]);
  });

  it("drops a reset the app slept through", () => {
    expect(dueResumes({ a: reset }, reset + STALE_MS + 1)).toEqual({ due: [], stale: ["a"] });
  });

  it("leaves sessions whose reset hasn't come", () => {
    expect(dueResumes({ a: reset, b: reset + 3_600_000 }, reset + RESUME_DELAY_MS)).toEqual({ due: ["a"], stale: [] });
  });
});
