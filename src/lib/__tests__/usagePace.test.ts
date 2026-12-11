import { describe, expect, it } from "vitest";
import { accountPace, limitPace } from "@/lib/usageStats";

const HOUR = 3_600_000;
const WEEK = 168 * HOUR;
const now = Date.UTC(2026, 11, 10, 12);
const resetIn = (ms: number) => new Date(now + ms).toISOString();

describe("limitPace", () => {
  it("says fine when the pace so far ends under the limit at the reset", () => {
    // Half the week gone, a third used: on pace for two thirds.
    expect(limitPace(33, resetIn(WEEK / 2), WEEK, now)).toEqual({ state: "ok", resetsAt: now + WEEK / 2 });
  });

  it("names when the limit is reached at the pace so far", () => {
    // A quarter of the week gone, half used: reached at the half-week.
    const pace = limitPace(50, resetIn((WEEK * 3) / 4), WEEK, now);
    expect(pace?.state).toBe("ahead");
    expect(pace && pace.state === "ahead" && pace.hitsAt).toBe(now + WEEK / 4);
  });

  it("says reached at 100 %, and waits for enough of the window to judge", () => {
    expect(limitPace(100, resetIn(HOUR), WEEK, now)?.state).toBe("hit");
    // Barely started: 2 % of the window, even at 50 % used, isn't a pace yet.
    expect(limitPace(50, resetIn(WEEK * 0.98), WEEK, now)?.state).toBe("ok");
    expect(limitPace(50, null, WEEK, now)).toBeNull();
  });
});

describe("accountPace", () => {
  it("picks a reached limit, else the first one to be reached, else the latest reset", () => {
    const weekly = { kind: "weekly" as const, utilization: 20, resetsAt: resetIn(WEEK / 2) };
    const session = { kind: "session" as const, utilization: 80, resetsAt: resetIn(HOUR * 2.5) };
    expect(accountPace([weekly], now)?.state).toBe("ok");
    expect(accountPace([weekly, session], now)?.state).toBe("ahead");
    expect(accountPace([weekly, { ...session, utilization: 100 }], now)?.state).toBe("hit");
    expect(accountPace([], now)).toBeNull();
  });
});
