// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const HOUR = 3_600_000;
const usage = {
  subscription: "max",
  limits: [
    { kind: "session", utilization: 90, resetsAt: new Date(Date.now() + HOUR).toISOString() },
    { kind: "weekly", utilization: 10, resetsAt: new Date(Date.now() + 84 * HOUR).toISOString() },
  ],
};
vi.mock("@/lib/claudeCode", async (orig) => ({
  ...(await orig<typeof import("@/lib/claudeCode")>()),
  cachedClaudePlanUsage: () => null,
  fetchClaudePlanUsage: vi.fn(async () => usage),
  onClaudePlanUsage: () => () => {},
}));

const { UsageLimits } = await import("../usage/UsageLimits");
const { UsageBreakdown } = await import("../usage/UsageBreakdown");
const { getTranslations } = await import("@/lib/i18n");
const { loadSettings } = await import("@/lib/settings");
const t = getTranslations("en-US").usage;

afterEach(cleanup);

describe("Settings › Usage", () => {
  it("shows each connected plan's limits with where its pace is heading", async () => {
    const s = loadSettings();
    render(<UsageLimits settings={{ ...s, "claude-code": { ...s["claude-code"], apiKey: "connected" } }} />);
    await act(async () => {});
    expect(screen.getByText("Max")).toBeTruthy();
    // The 5-hour window at 90 % with 80 % of it left reaches the limit before it turns over.
    expect(screen.getByText(/ahead of pace/i)).toBeTruthy();
    expect(screen.getAllByRole("progressbar").map((b) => b.getAttribute("aria-valuenow"))).toEqual(["90", "10"]);
  });

  it("reads the limits again only while the window is in front", async () => {
    const { fetchClaudePlanUsage } = await import("@/lib/claudeCode");
    const fetch = vi.mocked(fetchClaudePlanUsage);
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    vi.useFakeTimers();
    try {
      const s = loadSettings();
      render(<UsageLimits settings={{ ...s, "claude-code": { ...s["claude-code"], apiKey: "connected" } }} />);
      fetch.mockClear();
      // Behind another app for half an hour: no CLI is started.
      await act(async () => void vi.advanceTimersByTime(30 * 60_000));
      expect(fetch).not.toHaveBeenCalled();
      // Coming back reads them once, then every five minutes while it stays in front.
      focus.mockReturnValue(true);
      await act(async () => void window.dispatchEvent(new Event("focus")));
      expect(fetch).toHaveBeenCalledTimes(1);
      await act(async () => void vi.advanceTimersByTime(5 * 60_000));
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      focus.mockRestore();
    }
  });

  it("asks to connect an account when none can tell its limits", () => {
    render(<UsageLimits settings={loadSettings()} />);
    expect(screen.getByText(t.noAccounts)).toBeTruthy();
  });

  it("lists providers and the first models, the rest behind Show all", () => {
    const g = (id: string, provider: string, tokens: number) => ({ id, provider, model: id, label: id, tokens, turns: 1, costUsd: 0.5 });
    const summary = {
      days: [],
      tokens: 600,
      split: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      turns: 6,
      costUsd: 3,
      activeDays: 1,
      peak: null,
      longestMs: 0,
      byProvider: [g("claude-code", "claude-code", 600)],
      byModel: ["a", "b", "c", "d", "e", "f"].map((id) => g(id, "claude-code", 100)),
    };
    render(<UsageBreakdown summary={summary} />);
    expect(screen.queryByText("e")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.showAllModels.replace("{n}", "6") }));
    expect(screen.getByText("f")).toBeTruthy();
  });
});
