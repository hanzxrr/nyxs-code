// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { dayKey, loadUsageLog, rebuildUsageHistory, recordTurnUsage, usageHistoryRebuilt } from "@/lib/usageLog";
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

});

describe("usage history from saved sessions", () => {
  beforeEach(() => localStorage.clear());
  const resolve = (id: string) => ({ provider: id.split(":")[0], model: id.split(":")[1] ?? "", label: id === "claude-code:opus" ? "Claude Opus" : undefined });
  const reply = (at: Date, input: number, output: number, read = 0, costUsd?: number) => ({
    at: at.getTime(),
    usage: { inputTokens: input + read, outputTokens: output, readTokens: read, creationTokens: 0, costUsd },
  });

  it("puts each reply on the day it ran, under its session's provider and model, with its turn and cost", () => {
    expect(
      rebuildUsageHistory(
        [
          { model: "claude-code:opus", replies: [reply(new Date(2026, 10, 3, 9), 10, 5, 100, 0.5), reply(new Date(2026, 10, 3, 18), 20, 5), reply(new Date(2026, 10, 7, 9), 1, 1)] },
          { model: "codex-cli:gpt-5", replies: [reply(new Date(2026, 10, 3, 10), 7, 3)] },
        ],
        resolve,
      ),
    ).toBe(true);
    const log = loadUsageLog();
    expect(log).toHaveLength(3);
    expect(log.find((r) => r.provider === "claude-code" && r.day === "2026-11-03")).toMatchObject({ model: "opus", label: "Claude Opus", turns: 2, input: 30, output: 10, cacheRead: 100, costUsd: 0.5, backfilled: true });
    expect(log.find((r) => r.provider === "codex-cli")).toMatchObject({ day: "2026-11-03", model: "gpt-5", turns: 1, input: 7 });
    expect(usageHistoryRebuilt()).toBe(true);
    expect(rebuildUsageHistory([{ model: "claude-code:opus", replies: [reply(new Date(2026, 10, 4), 1, 1)] }], resolve)).toBe(false);
  });

  it("leaves the days the log already counts, so nothing is counted twice", () => {
    recordTurnUsage({ provider: "claude-code", model: "opus", totals: { input: 50, output: 5, cacheRead: 0, cacheWrite: 0 }, costUsd: 1, durationMs: 1, at: new Date(2026, 11, 9, 12).getTime() });
    rebuildUsageHistory([{ model: "claude-code:opus", replies: [reply(new Date(2026, 11, 8, 9), 3, 1), reply(new Date(2026, 11, 9, 9), 999, 999)] }], resolve);
    const log = loadUsageLog();
    expect(log.find((r) => r.day === "2026-12-09")).toMatchObject({ input: 50, turns: 1 });
    expect(log.find((r) => r.day === "2026-12-08")).toMatchObject({ input: 3, turns: 1, backfilled: true });
  });

  it("replaces the old fill-in, and keeps a session's totals when its replies don't say", () => {
    localStorage.setItem("nyxs.usageLog.v1", JSON.stringify({ "2026-11-20||": { day: "2026-11-20", provider: "", model: "", turns: 0, input: 9999, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0, longestMs: 0, backfilled: true } }));
    const modifiedAt = new Date(2026, 10, 2, 12).getTime();
    rebuildUsageHistory([{ replies: [], fallback: { modifiedAt, usageTotals: { input: 7, output: 3, cacheRead: 0, cacheWrite: 0 } } }], resolve);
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
