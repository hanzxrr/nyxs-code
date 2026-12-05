// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetProjectsForTests } from "../projectStore";
import { noteProjectRole, resetProjectDirectoryForTests } from "../projectDirectory";
import { setProjectHost, type ProjectHost } from "../projectHost";
import { limitContinueAt, limitWaitNotice, resetLimitContinueForTests, RETRY_MS, scheduleLimitContinue, startLimitContinue, usageLimitHit } from "../limitContinue";
import { RESUME_DELAY_MS } from "@/lib/limitAutoResume";
import { setSessionBridge, type SessionBridge } from "@/lib/sessionBridge";
import type { Project } from "../types";

const NOW = Date.UTC(2026, 11, 5, 10, 0);
const project = (extra: Partial<Project> = {}): Project => ({
  id: "p-1", name: "Shop", createdAt: 1, repos: [], instructions: "", defaults: { where: "local" }, coordinatorChatId: "coord", memoryPath: "", ...extra,
});

let send: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  localStorage.clear();
  resetLimitContinueForTests();
  resetProjectDirectoryForTests();
  resetProjectsForTests([project()]);
  noteProjectRole("t1", "p-1", "thread");
  noteProjectRole("coord", "p-1", "coordinator");
  send = vi.fn(async () => "sent");
  setSessionBridge({ send } as unknown as SessionBridge);
  setProjectHost({ ensureLoaded: async () => true, sessionModel: () => ({ model: "openai:gpt" }) } as unknown as ProjectHost);
});

afterEach(() => {
  resetLimitContinueForTests();
  setSessionBridge(null);
  setProjectHost(null);
  vi.useRealTimers();
});

describe("continuing a thread after the usage limit", () => {
  it("tells the usage limit from other errors", () => {
    expect(usageLimitHit(Object.assign(new Error("Too Many Requests"), { statusCode: 429 }), "openai")).toEqual({ until: null });
    expect(usageLimitHit({ lastError: { statusCode: 429 } }, "openai")).toEqual({ until: null });
    expect(usageLimitHit(new Error("Claude AI usage limit reached|1764930000"), "claude-code")).toEqual({ until: null });
    expect(usageLimitHit(new Error("sin conexión"), "openai")).toBeNull();
  });

  it("goes on when the limit resets, and leaves a line saying when", async () => {
    const reset = NOW + 2 * 3_600_000;
    expect(scheduleLimitContinue("t1", reset)).toBe(reset);
    expect(limitWaitNotice(reset).notice).toMatchObject({ kind: "limitWait", until: reset + RESUME_DELAY_MS });
    await vi.advanceTimersByTimeAsync(2 * 3_600_000);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(RESUME_DELAY_MS);
    expect(send).toHaveBeenCalledWith(undefined, "t1", expect.stringContaining("limit has reset"), expect.objectContaining({ message: expect.objectContaining({ notice: { kind: "limit", items: [] } }) }));
    expect(limitContinueAt("t1")).toBeNull();
  });

  it("tries again in 30 minutes when the reset time isn't known", async () => {
    expect(scheduleLimitContinue("t1", null)).toBe(NOW + RETRY_MS);
    await vi.advanceTimersByTimeAsync(RETRY_MS + RESUME_DELAY_MS);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("is kept for the next start of the app", async () => {
    scheduleLimitContinue("t1", NOW + 60_000);
    // A new run: what is in memory is gone, what was stored isn't.
    resetLimitContinueForTests();
    startLimitContinue();
    await vi.advanceTimersByTimeAsync(60_000 + RESUME_DELAY_MS);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("only continues threads of projects that want it, and not while paused", async () => {
    expect(scheduleLimitContinue("coord", null)).toBeNull();
    resetProjectsForTests([project({ continueAfterLimits: false })]);
    expect(scheduleLimitContinue("t1", null)).toBeNull();

    resetProjectsForTests([project()]);
    scheduleLimitContinue("t1", NOW + 60_000);
    resetProjectsForTests([project({ paused: true })]);
    await vi.advanceTimersByTimeAsync(60_000 + RESUME_DELAY_MS);
    expect(send).not.toHaveBeenCalled();
    expect(limitContinueAt("t1")).toBeNull();
  });
});
