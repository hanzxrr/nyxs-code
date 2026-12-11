import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("@/lib/settingsRuntime", async (orig) => ({
  ...(await orig<typeof import("@/lib/settingsRuntime")>()),
  getMergedSnapshot: () => fake.settings,
  settingsSnapshotFor: () => ({ merged: fake.settings, perSource: {}, projectTrusted: true }),
}));

const { buildSystemPromptBlocks, clearSystemPromptCache } = await import("@/lib/systemPrompt");
const { guideText } = await import("@/lib/cliGuide");
const { unrelatedTaskPolicy, UNRELATED_TASK_POLICIES } = await import("@/lib/unrelatedTask");

beforeEach(() => {
  fake.settings = {};
  clearSystemPromptCache();
});

const set = (unrelatedTask: unknown) => {
  fake.settings = { sessions: { unrelatedTask } };
  clearSystemPromptCache();
};
const prompt = (unrelatedTask?: "ask" | "here" | "newSession" | null) =>
  buildSystemPromptBlocks({ workspace: "E:/proj", ...(unrelatedTask === undefined ? {} : { unrelatedTask }) }).join("\n");
const guide = (cli: "grok" | "antigravity", unrelatedTask?: "ask" | "here" | "newSession", sessions = true) =>
  guideText(cli, { browser: false, sessions, chatTools: false, unrelatedTask });

// One phrase that only each policy's rule says.
const MARK = {
  ask: "ask whether to do it here or in a new session",
  here: "do it here, in this session",
  newSession: "don't do it here: start a new session for it",
} as const;

describe("sessions.unrelatedTask", () => {
  it("is \"ask\" unless a known value is set", () => {
    expect(unrelatedTaskPolicy("E:/proj")).toBe("ask");
    set("newSession");
    expect(unrelatedTaskPolicy("E:/proj")).toBe("newSession");
    set("here");
    expect(unrelatedTaskPolicy("E:/proj")).toBe("here");
    set("sometimes");
    expect(unrelatedTaskPolicy("E:/proj")).toBe("ask");
  });

  it("gives the built-in agent the rule of the value in settings", () => {
    for (const policy of UNRELATED_TASK_POLICIES) {
      set(policy);
      const text = prompt();
      expect(text).toContain("# Unrelated requests");
      expect(text).toContain(MARK[policy]);
      for (const other of UNRELATED_TASK_POLICIES.filter((p) => p !== policy)) expect(text).not.toContain(MARK[other]);
    }
  });

  it("names the built-in tools, and leaves the rule out when told to", () => {
    expect(prompt("ask")).toContain("ProposeTask");
    expect(prompt("newSession")).toContain("start a new session for it with CreateSession");
    expect(prompt(null)).not.toContain("# Unrelated requests");
  });

  it("gives the agents with their own CLI the same rule, with their tool names", () => {
    for (const policy of UNRELATED_TASK_POLICIES) {
      for (const cli of ["grok", "antigravity"] as const) {
        const text = guide(cli, policy);
        expect(text).toContain(MARK[policy]);
        for (const other of UNRELATED_TASK_POLICIES.filter((p) => p !== policy)) expect(text).not.toContain(MARK[other]);
      }
    }
    expect(guide("grok", "ask")).toContain("`nyxs-sessions__propose_task`");
    expect(guide("grok", "newSession")).toContain("`nyxs-sessions__create_session`");
    expect(guide("antigravity", "newSession")).toContain("`create_session` (server `nyxs-sessions`, through call_mcp_tool)");
    // Asking is the default; without the sessions tools there is no rule.
    expect(guide("grok")).toContain(MARK.ask);
    expect(guide("grok", "here", false)).not.toContain("# Unrelated requests");
  });
});
