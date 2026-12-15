// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ContextBreakdown, PlanUsage } from "@/lib/claudeCode";
import type { EffortLevel } from "@/lib/effort";
import type { ModelInfo } from "@/lib/models";
import type { Settings } from "@/lib/settings";
import { useModelContext } from "@/lib/useModelContext";

const { measured, baseline, session } = vi.hoisted(() => {
  const measured: ContextBreakdown = {
    categories: [
      { name: "System prompt", tokens: 4_000, kind: "used" },
      { name: "Custom agents", tokens: 300, kind: "used" },
    ],
    totalTokens: 4_300,
    maxTokens: 1_000_000,
  };
  const session = {
    id: undefined as string | undefined,
    live: vi.fn<(id: string) => Promise<ContextBreakdown | null>>(async () => null),
    resumed: vi.fn<(id: string) => Promise<ContextBreakdown | null>>(async () => null),
  };
  return { measured, baseline: vi.fn(async () => measured), session };
});

const prefs = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("@/lib/useSettings", () => ({ useSettings: () => prefs }));

vi.mock("@/lib/claudeCode", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/claudeCode")>();
  return {
    ...actual,
    claudeCodeSessionOf: () => session.id,
    claudeCodeEffortLevels: () => ["low", "medium", "high"] as EffortLevel[],
    claudeCodeEffectiveEffort: (_model: ModelInfo, effort: EffortLevel) => effort,
    claudeCodeDefaultEffort: async () => "high" as EffortLevel,
    fetchClaudeCodeBaseline: baseline,
    fetchClaudeCodeContext: session.live,
    fetchClaudeCodeSessionContext: session.resumed,
    fetchClaudePlanUsage: async () => plan.usage,
    cachedClaudePlanUsage: () => plan.usage,
  };
});

const plan = vi.hoisted(() => ({ usage: null as PlanUsage | null, account: "" }));
vi.mock("@/lib/useClaudeCodeStatus", () => ({ lastClaudeCodePlan: () => plan.account }));

const claude: ModelInfo = {
  id: "claude-opus-test",
  apiModel: "claude-opus-4-5",
  name: "Opus",
  description: "",
  provider: "claude-code",
};

const deepseek: ModelInfo = {
  id: "deepseek-flash-test",
  apiModel: "deepseek-v4.1-flash",
  name: "DeepSeek v4.1 Flash",
  description: "",
  provider: "deepseek",
};

const settingsWith = (model: ModelInfo): Settings =>
  ({ [model.provider]: { apiKey: "test", models: [model] } }) as unknown as Settings;

const options = (model: ModelInfo) => ({
  model: model.id,
  settings: settingsWith(model),
  workspace: null,
  effort: "medium" as const,
  messages: [],
  contextUsed: 0,
  streaming: false,
});

describe("useModelContext", () => {
  it("names Claude Code's plan from the account, which tells Ultra apart from Max", async () => {
    plan.usage = { subscription: "Max", limits: [] };
    plan.account = "Ultra";
    const { result } = renderHook(() => useModelContext(options(claude)));
    await act(async () => {});

    expect(result.current.cachedPlanUsage()?.subscription).toBe("Ultra");
    expect((await result.current.loadPlanUsage?.())?.subscription).toBe("Ultra");
    // Before the account's status is known, the usage's own name stays.
    plan.account = "";
    expect(result.current.cachedPlanUsage()?.subscription).toBe("Max");
    plan.usage = null;
  });

  it("gives other providers an estimated breakdown", async () => {
    const { result } = renderHook(() => useModelContext(options(deepseek)));
    await act(async () => {});

    let details: ContextBreakdown | null | undefined;
    await act(async () => {
      details = await result.current.loadContextDetails?.();
    });

    expect(details?.estimated).toBe(true);
    expect(details?.categories.some((c) => c.name === "System prompt" && c.tokens > 0)).toBe(true);
  });

  it("keeps the last breakdown so the panel opens on it, and shares a reading in flight", async () => {
    const { result } = renderHook(() => useModelContext({ ...options(claude), workspace: "cache-test" }));
    await act(async () => {});
    baseline.mockClear();

    let loaded: (ContextBreakdown | null | undefined)[] = [];
    await act(async () => {
      loaded = await Promise.all([result.current.loadContextDetails?.(), result.current.loadContextDetails?.()]);
    });

    expect(baseline).toHaveBeenCalledTimes(1);
    expect(loaded[0]).toBeTruthy();
    expect(loaded[1]).toBe(loaded[0]);
    expect(result.current.cachedContextDetails()).toBe(loaded[0]);
  });

  it("keeps Claude Code's own measurement untouched", async () => {
    const { result } = renderHook(() => useModelContext(options(claude)));
    await act(async () => {});

    let details: ContextBreakdown | null | undefined;
    await act(async () => {
      details = await result.current.loadContextDetails?.();
    });

    expect(baseline).toHaveBeenCalled();
    expect(details).toEqual(measured);
    expect(details?.estimated).toBeUndefined();
  });

  const sized = (totalTokens: number, maxTokens: number): ContextBreakdown => ({ categories: [], totalTokens, maxTokens });

  it("shows on the ring what its panel measured", async () => {
    session.id = "ring-1";
    session.resumed.mockResolvedValue(sized(297_800, 1_000_000));
    const { result } = renderHook(() => useModelContext({ ...options(claude), contextUsed: 289_900 }));
    let details: ContextBreakdown | null | undefined;
    await act(async () => {
      details = await result.current.loadContextDetails?.();
    });
    expect(details).toMatchObject({ totalTokens: 297_800, maxTokens: 1_000_000 });
    expect(result.current.contextShown).toBe(297_800);
    expect(result.current.contextTotal).toBe(1_000_000);
  });

  it("doesn't take the model's own size for the one a chat compacts at", async () => {
    session.id = "early";
    session.live.mockResolvedValue(sized(355_000, 400_000));
    const { result } = renderHook(() => useModelContext({ ...options(claude), contextUsed: 355_500 }));
    let details: ContextBreakdown | null | undefined;
    const load = () => act(async () => { details = await result.current.loadContextDetails?.(); });
    await load();
    expect(result.current.contextTotal).toBe(400_000);

    // Its process closed: resumed without a message, Claude Code says 1M.
    session.live.mockResolvedValue(null);
    session.resumed.mockResolvedValue({ ...sized(355_500, 1_000_000), windowPending: true });
    await load();
    expect(details?.maxTokens).toBe(400_000);
    expect(result.current.contextTotal).toBe(400_000);

    // So does another chat of the model nobody measured yet.
    session.id = "early-2";
    const other = renderHook(() => useModelContext({ ...options(claude), contextUsed: 10 }));
    expect(other.result.current.contextTotal).toBe(400_000);

    // A window the user set is already the real one.
    session.resumed.mockResolvedValue(sized(10, 1_000_000));
    await act(async () => { details = await other.result.current.loadContextDetails?.(); });
    expect(details?.maxTokens).toBe(1_000_000);
    expect(other.result.current.contextTotal).toBe(1_000_000);
  });

  it("shows the size chosen as soon as it is, though the chat's process still has the old one", async () => {
    session.id = "flip";
    session.live.mockResolvedValue(sized(100, 1_000_000));
    const { result, rerender } = renderHook(() => useModelContext({ ...options(claude), contextUsed: 100 }));
    let details: ContextBreakdown | null | undefined;
    const load = () => act(async () => { details = await result.current.loadContextDetails?.(); });
    await load();
    expect(result.current.contextTotal).toBe(1_000_000);

    session.live.mockResolvedValue({ ...sized(100, 1_000_000), windowChanged: true });
    baseline.mockResolvedValue({ ...sized(50, 300_000), compactSource: "settings" });
    prefs.settings = { claudeCodeCompactWindow: 300_000 };
    rerender();
    await load();
    expect(baseline).toHaveBeenLastCalledWith(claude.apiModel, null, 300_000);
    expect(details).toMatchObject({ totalTokens: 100, maxTokens: 300_000, windowChanged: true });
    expect(result.current.contextTotal).toBe(300_000);

    session.live.mockResolvedValue(sized(100, 1_000_000));
    baseline.mockResolvedValue(measured);
    prefs.settings = {};
    rerender();
    await load();
    expect(result.current.contextTotal).toBe(1_000_000);
  });

  it("measures a chat on opening it, and keeps each chat's own window", async () => {
    vi.useFakeTimers();
    try {
      session.live.mockImplementation(async (id) => (id === "small" ? sized(100, 400_000) : null));
      session.resumed.mockImplementation(async () => sized(60, 1_000_000));
      session.id = "small";
      const { result, rerender } = renderHook((used: number) => useModelContext({ ...options(claude), contextUsed: used }), { initialProps: 90 });
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      expect(result.current.contextTotal).toBe(400_000);
      expect(result.current.contextShown).toBe(100);

      rerender(150);
      expect(result.current.contextShown).toBe(150);

      session.id = "other";
      rerender(50);
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      expect(result.current.contextTotal).toBe(1_000_000);
      expect(result.current.contextShown).toBe(60);

      session.id = "small";
      rerender(150);
      expect(result.current.contextTotal).toBe(400_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
