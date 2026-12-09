import { describe, expect, it } from "vitest";
import type { UsageRecord } from "@/lib/usageLog";
import { compactTokens, dayRange, lifetimeTokens, longestStreak, summarize, windowElapsed } from "@/lib/usageStats";

const rec = (day: string, provider: string, model: string, input: number, extra: Partial<UsageRecord> = {}): UsageRecord => ({
  day,
  provider,
  model,
  turns: 1,
  input,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  costUsd: 0,
  longestMs: 0,
  ...extra,
});

const today = new Date(2026, 11, 9);

describe("usage stats", () => {
  it("lists the days of a range ending today, oldest first", () => {
    expect(dayRange(3, today)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(dayRange(2, new Date(2026, 0, 1))).toEqual(["2025-12-31", "2026-01-01"]);
  });

  it("sums only the days in range and groups by provider and model", () => {
    const records = [
      rec("2026-12-09", "claude-code", "opus", 100, { output: 50, cacheRead: 1000, turns: 2, costUsd: 1.5, longestMs: 9000 }),
      rec("2026-12-08", "claude-code", "haiku", 10),
      rec("2026-12-08", "codex-cli", "gpt", 40),
      rec("2026-11-01", "claude-code", "opus", 999_999),
    ];
    const s = summarize(records, 7, today);
    expect(s.days).toHaveLength(7);
    expect(s.tokens).toBe(1200);
    expect(s.split).toEqual({ input: 150, output: 50, cacheRead: 1000, cacheWrite: 0 });
    expect(s.turns).toBe(4);
    expect(s.costUsd).toBe(1.5);
    expect(s.activeDays).toBe(2);
    expect(s.peak).toEqual({ day: "2026-12-09", tokens: 1150 });
    expect(s.longestMs).toBe(9000);
    expect(s.byProvider.map((g) => [g.id, g.tokens])).toEqual([["claude-code", 1160], ["codex-cli", 40]]);
    expect(s.byModel.map((g) => g.id)).toEqual(["claude-code|opus", "codex-cli|gpt", "claude-code|haiku"]);
  });

  it("has no peak when nothing was used", () => {
    expect(summarize([], 30, today).peak).toBeNull();
  });

  it("finds the longest run of days with use", () => {
    const records = ["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-05", "2026-12-06"].map((d) => rec(d, "p", "m", 1));
    expect(longestStreak(records)).toBe(4);
    expect(longestStreak([rec("2026-12-01", "p", "m", 0)])).toBe(0);
    expect(lifetimeTokens(records)).toBe(6);
  });

  it("places the pace mark by how much of the window has gone by", () => {
    const week = 7 * 86_400_000;
    const now = Date.UTC(2026, 11, 9);
    expect(windowElapsed(new Date(now + week / 4).toISOString(), week, now)).toBeCloseTo(0.75);
    expect(windowElapsed(null, week, now)).toBeNull();
  });

  it("writes compact counts with the locale's words", () => {
    const es = { k: "k", m: "M", b: "mil M" };
    expect(compactTokens(3_220_000_000, es, "es-ES")).toBe("3,22 mil M");
    expect(compactTokens(808_800_000, es, "es-ES")).toBe("808,8 M");
    expect(compactTokens(257_900, es, "es-ES")).toBe("257,9 k");
    expect(compactTokens(42, es, "es-ES")).toBe("42");
  });
});
