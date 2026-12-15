import { describe, it, expect } from "vitest";
import type { ModelMessage } from "ai";
import { closeOrphanToolCalls, runsToolCalls, TOOL_CALL_NOT_RUN } from "@/lib/orphanToolCalls";

const call = (id: string, toolName = "Write", extra: Record<string, unknown> = {}) => ({ type: "tool-call", toolCallId: id, toolName, input: {}, ...extra });
const result = (id: string, toolName = "Write") => ({ type: "tool-result", toolCallId: id, toolName, output: { type: "text", value: "ok" } });
const assistant = (...content: unknown[]) => ({ role: "assistant", content }) as ModelMessage;
const toolMsg = (...content: unknown[]) => ({ role: "tool", content }) as ModelMessage;
const notRun = (id: string, toolName = "Write") => ({ type: "tool-result", toolCallId: id, toolName, output: { type: "error-text", value: TOOL_CALL_NOT_RUN } });

describe("closeOrphanToolCalls", () => {
  it("returns the same array when every call has its result", () => {
    const msgs = [{ role: "user", content: "hi" } as ModelMessage, assistant(call("a")), toolMsg(result("a")), assistant({ type: "text", text: "done" })];
    expect(closeOrphanToolCalls(msgs)).toBe(msgs);
  });

  it("answers a cut call right after its message, saying it never ran", () => {
    const msgs = [assistant(call("r", "Read")), toolMsg(result("r", "Read")), assistant({ type: "text", text: "Writing." }, call("w"))];
    expect(closeOrphanToolCalls(msgs)).toEqual([...msgs, toolMsg(notRun("w"))]);
  });

  it("joins the step's other results when only some calls of it were answered", () => {
    const msgs = [assistant(call("a", "Read"), call("b")), toolMsg(result("a", "Read")), { role: "user", content: "next" } as ModelMessage];
    expect(closeOrphanToolCalls(msgs)).toEqual([assistant(call("a", "Read"), call("b")), toolMsg(result("a", "Read"), notRun("b")), msgs[2]]);
  });

  it("drops results whose call isn't there, and a tool message left empty", () => {
    const msgs = [{ role: "user", content: "hi" } as ModelMessage, toolMsg(result("ghost")), assistant({ type: "text", text: "ok" })];
    expect(closeOrphanToolCalls(msgs)).toEqual([msgs[0], msgs[2]]);
  });

  it("leaves calls the provider ran itself alone", () => {
    const msgs = [assistant(call("s", "web_search", { providerExecuted: true }))];
    expect(closeOrphanToolCalls(msgs)).toBe(msgs);
  });
});

describe("runsToolCalls", () => {
  it("is true only for the finish reasons after which the SDK runs a step's calls", () => {
    expect(runsToolCalls("tool-calls")).toBe(true);
    expect(runsToolCalls("stop")).toBe(true);
    for (const r of ["length", "content-filter", "error", "other", undefined]) expect(runsToolCalls(r)).toBe(false);
  });
});
