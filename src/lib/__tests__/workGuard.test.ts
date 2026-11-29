import { beforeEach, describe, expect, it, vi } from "vitest";
import { __workGuardForTests, answerGuard, endWaiting, guardWork, setBusyCount } from "@/lib/workGuard";

const state = () => __workGuardForTests.get();

beforeEach(() => {
  __workGuardForTests.reset();
});

describe("workGuard", () => {
  it("goes ahead at once when nothing is in progress", () => {
    const go = vi.fn();
    guardWork("quit", go);
    expect(go).toHaveBeenCalledOnce();
    expect(state().asking).toBeNull();
  });

  it("asks with turns in progress, and cancel leaves it", () => {
    setBusyCount(2);
    const go = vi.fn();
    guardWork("quit", go);
    expect(state().asking).toBe("quit");
    answerGuard("cancel");
    expect(go).not.toHaveBeenCalled();
    setBusyCount(0);
    expect(go).not.toHaveBeenCalled();
  });

  it("goes ahead now when asked to", () => {
    setBusyCount(1);
    const go = vi.fn();
    guardWork("update", go);
    answerGuard("now");
    expect(go).toHaveBeenCalledOnce();
  });

  it("waits for the last turn to end, then goes ahead once", () => {
    setBusyCount(2);
    const go = vi.fn();
    guardWork("update", go);
    answerGuard("wait");
    expect(state().waiting).toBe("update");
    setBusyCount(1);
    expect(go).not.toHaveBeenCalled();
    setBusyCount(0);
    expect(go).toHaveBeenCalledOnce();
    expect(state().waiting).toBeNull();
    setBusyCount(1);
    setBusyCount(0);
    expect(go).toHaveBeenCalledOnce();
  });

  it("stops waiting, or goes ahead without waiting more", () => {
    setBusyCount(1);
    const go = vi.fn();
    guardWork("quit", go);
    answerGuard("wait");
    endWaiting(false);
    setBusyCount(0);
    expect(go).not.toHaveBeenCalled();
    setBusyCount(1);
    guardWork("quit", go);
    answerGuard("wait");
    endWaiting(true);
    expect(go).toHaveBeenCalledOnce();
  });
});
