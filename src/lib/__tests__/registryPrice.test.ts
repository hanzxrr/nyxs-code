import { afterEach, describe, expect, it } from "vitest";
import { registryPrice, setRegistryIndex } from "@/lib/modelRegistry";
import { withCosts } from "@/lib/usageStats";
import { priceForModel } from "@/lib/pricing";
import type { UsageRecord } from "@/lib/usageLog";

const cost = (input: number, output: number) => ({ cost: { input, output } });

describe("API list prices", () => {
  afterEach(() => setRegistryIndex(null));

  it("take the provider's own price, then the lab's, then the middle one among paid hosts", () => {
    setRegistryIndex({
      anthropic: { "claude-opus-5-5": cost(4, 20) },
      deepseek: { "deepseek-v4-pro": cost(0.6, 2) },
      openrouter: { "deepseek/deepseek-v4-pro": cost(0.7, 2.2) },
      fireworks: { "accounts/x/kimi-k3": cost(1, 4) },
      togetherai: { "moonshotai/kimi-k3": cost(0.5, 2) },
      cheapcloud: { "kimi-k3": cost(0, 0) },
      bighost: { "kimi-k3": cost(9, 30) },
    });
    // Claude Code runs Anthropic's models.
    expect(registryPrice("claude-code", "claude-opus-5-5")).toEqual({ input: 4, output: 20 });
    // A reseller's own listing is its price.
    expect(registryPrice("openrouter", "deepseek/deepseek-v4-pro")).toEqual({ input: 0.7, output: 2.2 });
    // A custom endpoint serving it: the lab's price.
    expect(registryPrice("custom", "DeepSeek-V4-Pro")).toEqual({ input: 0.6, output: 2 });
    // Only hosts list it: the free tier is left out and the middle paid price wins.
    expect(registryPrice("custom", "kimi-k3")).toEqual({ input: 1, output: 4 });
    expect(registryPrice("ollama", "llama3.1:8b")).toBeNull();
  });
});

describe("turns logged without a cost", () => {
  afterEach(() => setRegistryIndex(null));

  const rec = (extra: Partial<UsageRecord>): UsageRecord => ({
    day: "2026-12-09", provider: "custom", model: "deepseek-v4-pro", turns: 1,
    input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, costUsd: 0, longestMs: 0, ...extra,
  });

  it("are priced from their tokens once the model's price is known", () => {
    setRegistryIndex({ deepseek: { "deepseek-v4-pro": cost(0.6, 2) } });
    const [priced, reported, earlier] = withCosts([rec({}), rec({ costUsd: 5 }), rec({ provider: "", model: "" })], priceForModel);
    expect(priced.costUsd).toBeCloseTo(2.6);
    expect(reported.costUsd).toBe(5);
    expect(earlier.costUsd).toBe(0);
  });
});
