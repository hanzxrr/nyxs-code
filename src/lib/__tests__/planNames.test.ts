import { describe, expect, it } from "vitest";
import { planName } from "@/lib/planNames";

describe("planName", () => {
  it("names Claude's upper tiers by their tier: Max at 5x, Ultra at 20x", () => {
    expect(planName("max", "max_20x")).toBe("Ultra");
    expect(planName("max", "default_claude_max_20x")).toBe("Ultra");
    expect(planName("max", "max_5x")).toBe("Max");
    expect(planName("max")).toBe("Max");
    expect(planName("pro")).toBe("Pro");
    expect(planName("ultra")).toBe("Ultra");
  });

  it("capitalizes other plans and says nothing without one", () => {
    expect(planName("plus")).toBe("Plus");
    expect(planName("team")).toBe("Team");
    expect(planName(null)).toBe("");
  });
});
