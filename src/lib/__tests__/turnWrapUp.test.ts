import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/featureSettings", () => ({ turnWrapUp: () => true }));
vi.mock("@/lib/projects/projectDirectory", () => ({ projectRoleOf: (id: string) => (id === "thread" ? { role: "thread" } : null) }));
vi.mock("@/lib/accountScope", () => ({ accountKey: (k: string) => k }));

import { isWrapUpTool, statusLine, wrapUpOf, wrapUpToolsFor } from "@/lib/turnWrapUp";

describe("wrapUpOf", () => {
  it("keeps a recap and at most two known actions", () => {
    expect(wrapUpOf({ recap: "  Login fixed.  Tests pass. ", actions: ["commit", "deploy", "commit", "verify", "create_pr"], blocked: true })).toEqual({
      recap: "Login fixed. Tests pass.",
      blocked: true,
      actions: ["commit", "verify"],
    });
  });

  it("refuses a call without a recap", () => {
    expect(wrapUpOf({ question: "Which one?" })).toBeNull();
  });
});

describe("statusLine", () => {
  it("is the first sentence without its period", () => {
    expect(statusLine("Login fixed, tests pass. Next: the signup form.")).toBe("Login fixed, tests pass");
    expect(statusLine("Version 1.2.3 released! Notes are up.")).toBe("Version 1.2.3 released!");
  });

  it("cuts a long sentence at a word", () => {
    const line = statusLine(`${"word ".repeat(40)}end.`);
    expect(line.length).toBeLessThanOrEqual(91);
    expect(line.endsWith("…")).toBe(true);
  });
});

describe("wrapUpToolsFor", () => {
  it("leaves a project's threads to their report", () => {
    expect(wrapUpToolsFor("chat").map((d) => d.name)).toEqual(["WrapUp"]);
    expect(wrapUpToolsFor("thread")).toEqual([]);
  });
});

describe("isWrapUpTool", () => {
  it("knows both names", () => {
    expect(isWrapUpTool("WrapUp")).toBe(true);
    expect(isWrapUpTool("mcp__nyxs-sessions__wrap_up")).toBe(true);
    expect(isWrapUpTool("Report")).toBe(false);
  });
});
