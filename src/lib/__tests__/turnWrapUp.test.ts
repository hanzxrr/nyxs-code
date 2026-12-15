import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/featureSettings", () => ({ turnWrapUp: () => true }));
vi.mock("@/lib/projects/projectDirectory", () => ({ projectRoleOf: (id: string) => (id === "thread" ? { role: "thread" } : null) }));
vi.mock("@/lib/accountScope", () => ({ accountKey: (k: string) => k }));

import { clearWrapUp, isWrapUpTool, newestWrapUp, noteWrapUp, savedWrapUp, statusLine, wrapUpOf, wrapUpStatus, wrapUpStatusOf, wrapUpToolsFor, withoutRepeatAfterWrapUp } from "@/lib/turnWrapUp";

describe("wrapUpOf", () => {
  it("keeps a recap and at most two known actions", () => {
    expect(wrapUpOf({ recap: "  Login fixed.  Tests pass. ", actions: ["commit", "deploy", "commit", "verify", "create_pr"], blocked: true })).toEqual({
      recap: "Login fixed. Tests pass.",
      blocked: true,
      actions: ["commit", "verify"],
    });
  });

  it("keeps up to three short replies, one line each, without repeats or long ones", () => {
    const long = "x".repeat(81);
    expect(wrapUpOf({ recap: "Recon done.", replies: ["  lanjut\n bb-sweep ", "lanjut bb-sweep", "", long, 7, "lanjut bb-access", "berhenti dulu", "extra"] })?.replies).toEqual([
      "lanjut bb-sweep",
      "lanjut bb-access",
      "berhenti dulu",
    ]);
    expect(wrapUpOf({ recap: "Recon done.", replies: "lanjut" })).toEqual({ recap: "Recon done." });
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

describe("withoutRepeatAfterWrapUp", () => {
  const answer = { type: "text", content: "El canal tiene 3 shorts públicos y el último lleva 200 visitas en dos días." };
  const wrap = { type: "tool", name: "mcp__nyxs-sessions__wrap_up" };
  const thinking = { type: "reasoning" };
  const bash = { type: "tool", name: "Bash" };

  it("drops the answer written again after the wrap-up", () => {
    expect(withoutRepeatAfterWrapUp([answer, wrap, thinking, { type: "text", content: "El canal tiene 3 shorts públicos; el último, 200 visitas." }])).toEqual([answer, wrap, thinking]);
  });

  it("keeps the final message written after the wrap-up", () => {
    const progress = { type: "text", content: "Compruebo tipos y los tests relacionados del envío de mensajes." };
    const final = { type: "text", content: "Ya está corregido: cada sesión guarda su propio esfuerzo. Pasan los tipos y los tests." };
    const turn = [progress, bash, thinking, wrap, final];
    expect(withoutRepeatAfterWrapUp(turn)).toEqual(turn);
    expect(withoutRepeatAfterWrapUp([wrap, final])).toEqual([wrap, final]);
    expect(withoutRepeatAfterWrapUp([answer, wrap, final])).toEqual([answer, wrap, final]);
  });

  it("keeps the text when the agent went on working", () => {
    const late = { type: "text", content: "Listo." };
    const more = [answer, wrap, bash, late];
    expect(withoutRepeatAfterWrapUp(more)).toEqual(more);
    expect(withoutRepeatAfterWrapUp([answer, bash])).toHaveLength(2);
  });
});

describe("the status in the session's meta", () => {
  it("keeps the later one, and a new turn hides an older saved one", () => {
    const saved = { line: "Saved elsewhere", blocked: true, at: 100 };
    expect(newestWrapUp(undefined, saved)).toBe(saved);
    expect(newestWrapUp({ line: "Here", blocked: false, at: 200 }, saved)?.line).toBe("Here");
    expect(newestWrapUp({ line: "", blocked: false, at: 200 }, saved)).toBeUndefined();
    expect(newestWrapUp({ line: "Old here", blocked: false, at: 50 }, saved)).toBe(saved);
  });

  it("is what a save writes, and goes once a new turn starts", () => {
    noteWrapUp("s1", { recap: "Login fixed. Tests pass.", actions: ["commit"] }, 1000);
    expect(savedWrapUp("s1", undefined)).toEqual({ line: "Login fixed", blocked: false, at: 1000, actions: ["commit"] });
    clearWrapUp("s1", 2000);
    expect(wrapUpStatus("s1")).toBeUndefined();
    expect(savedWrapUp("s1", { line: "Login fixed", blocked: false, at: 1000 })).toBeUndefined();
    expect(savedWrapUp("s1", { line: "Later, elsewhere", blocked: false, at: 3000 })?.line).toBe("Later, elsewhere");
  });

  it("reads only a well-formed status from disk", () => {
    expect(wrapUpStatusOf({ line: "x", at: 1, blocked: true, actions: ["verify", "deploy"] })).toEqual({ line: "x", at: 1, blocked: true, actions: ["verify"] });
    expect(wrapUpStatusOf({ line: "x" })).toBeUndefined();
    expect(wrapUpStatusOf("nope")).toBeUndefined();
  });
});
