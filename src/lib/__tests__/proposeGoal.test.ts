import { afterEach, describe, expect, it, vi } from "vitest";
import { PROPOSE_GOAL_TOOL } from "@/lib/proposeGoal";
import { setSessionBridge, type SessionBridge } from "@/lib/sessionBridge";
import { sessionToolFor, sessionToolsFor } from "@/lib/sessionTools";

function bridge(outcome: "set" | "declined" | "busy") {
  const proposeGoal = vi.fn(async () => outcome);
  setSessionBridge({ proposeGoal } as unknown as SessionBridge);
  return proposeGoal;
}

afterEach(() => setSessionBridge(null));

describe("the agent proposing a goal", () => {
  it("is a session tool every kind of agent gets", () => {
    expect(sessionToolsFor("c")).toContain(PROPOSE_GOAL_TOOL);
    expect(sessionToolFor("mcp__nyxs-sessions__propose_goal")).toBe(PROPOSE_GOAL_TOOL);
  });

  it("asks the user when told to, and says what came of it", async () => {
    const propose = bridge("set");
    const out = await PROPOSE_GOAL_TOOL.run({ condition: "  all   payment tests pass ", ask_user: true }, { chat: "c" });
    expect(propose).toHaveBeenCalledWith("c", "all payment tests pass", true);
    expect(out).toContain("Goal set: all payment tests pass");

    bridge("declined");
    expect(await PROPOSE_GOAL_TOOL.run({ condition: "x", ask_user: false }, { chat: "c" })).toContain("didn't set");
  });

  it("refuses a second goal, an empty one, and one without a session", async () => {
    bridge("busy");
    await expect(PROPOSE_GOAL_TOOL.run({ condition: "x", ask_user: true }, { chat: "c" })).rejects.toThrow(/already has a goal/);
    await expect(PROPOSE_GOAL_TOOL.run({ condition: " ", ask_user: true }, { chat: "c" })).rejects.toThrow(/condition/);
    await expect(PROPOSE_GOAL_TOOL.run({ condition: "x", ask_user: true }, {})).rejects.toThrow(/can't be set/);
  });
});
