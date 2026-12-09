// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { backfillUsageLog, dayKey, loadUsageLog, recordTurnUsage } from "@/lib/usageLog";
import { costFromPrice } from "@/lib/pricing";

const totals = (input: number, output = 0, cacheRead = 0, cacheWrite = 0) => ({ input, output, cacheRead, cacheWrite });

describe("usage log", () => {
  beforeEach(() => localStorage.clear());

  it("adds up a model's turns on the day they ended", () => {
    const at = new Date(2026, 11, 9, 15).getTime();
    recordTurnUsage({ provider: "claude-code", model: "opus", label: "Claude Opus 5.5", totals: totals(10, 5, 100), costUsd: 0.5, durationMs: 4000, at });
    recordTurnUsage({ provider: "claude-code", model: "opus", totals: totals(20, 5), costUsd: 0.25, durationMs: 9000, at });
    recordTurnUsage({ provider: "codex-cli", model: "gpt", totals: totals(1), costUsd: 0, durationMs: 1, at });
    const log = loadUsageLog();
    expect(log).toHaveLength(2);
    expect(log.find((r) => r.provider === "claude-code")).toMatchObject({
      day: "2026-12-09",
      label: "Claude Opus 5.5",
      turns: 2,
      input: 30,
      output: 10,
      cacheRead: 100,
      costUsd: 0.75,
      longestMs: 9000,
    });
  });

  it("fills in older sessions once, on the day they last changed", () => {
    const modifiedAt = new Date(2026, 10, 3, 12).getTime();
    expect(backfillUsageLog([{ modifiedAt, usageTotals: totals(7, 3) }, { modifiedAt }])).toBe(true);
    expect(backfillUsageLog([{ modifiedAt, usageTotals: totals(7, 3) }])).toBe(false);
    expect(loadUsageLog()).toEqual([expect.objectContaining({ day: dayKey(modifiedAt), provider: "", input: 7, output: 3, turns: 0, backfilled: true })]);
  });
});

describe("API-equivalent cost", () => {
  const price = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };

  it("bills an hour-long cache write at twice the input price", () => {
    // 1M tokens written: half for five minutes ($5/M), half for an hour ($8/M).
    const cost = costFromPrice(price, { inputTokens: 1_000_000, outputTokens: 0, cacheWriteTokens: 1_000_000, cacheWrite1hTokens: 500_000 });
    expect(cost).toBeCloseTo(2.5 + 4);
  });

  it("prices the uncached input, cache reads and output apart", () => {
    const cost = costFromPrice(price, { inputTokens: 2_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 });
    expect(cost).toBeCloseTo(4 + 0.2 + 20);
  });
});
