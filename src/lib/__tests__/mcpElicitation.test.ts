import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolSet } from "ai";
import { clearMcpToolsCache, loadMcpTools, type McpServer } from "@/lib/mcp";
import { askMcpApproval, withMcpApproval } from "@/lib/mcpElicitation";
import { LANG_KEY } from "@/lib/i18n";
import { remoteMcp } from "./fixtures/remoteMcp";

const APPROVAL = {
  resultType: "input_required",
  requestState: "state-1",
  inputRequests: {
    approval_choice: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "**Read** the thread *Invoice March* from billing@example.com",
        requestedSchema: {
          type: "object",
          required: ["approval_choice"],
          properties: {
            approval_choice: { type: "string", title: "Allow Nyxs to read this email?", enum: ["ALLOW_ONCE", "DENY_ONCE"], enumNames: ["Allow once", "Don't allow"] },
          },
        },
      },
    },
  },
};

/** Gmail's remote server as its elicitation guide describes it. What each request says in its
 *  headers and `_meta` is Rust's part (src-tauri/src/connectors/mcp.rs). */
const fakeWorkspaceServer = () =>
  remoteMcp((method, params) => {
    if (method === "initialize") return undefined;
    if (method === "tools/list") return { tools: [{ name: "get_thread", inputSchema: { type: "object", properties: {} } }] };
    const responses = params.inputResponses as Record<string, { action: string; content?: { approval_choice: string } }> | undefined;
    if (!responses) return APPROVAL;
    const answer = responses.approval_choice;
    if (answer.action === "accept" && answer.content?.approval_choice === "ALLOW_ONCE") {
      return { resultType: "complete", content: [{ type: "text", text: "thread body" }] };
    }
    return { resultType: "complete", isError: true, content: [{ type: "text", text: "Action canceled. The user declined the confirmation request." }] };
  });

const gmail: McpServer = { id: "g1", name: "Gmail", url: "https://gmailmcp.googleapis.com/mcp/v1", enabled: true };

async function run(tools: ToolSet, input: unknown = { thread_id: "t1" }): Promise<string> {
  const tool = tools["mcp__Gmail__get_thread"] as { execute: (input: unknown, options: unknown) => Promise<unknown> };
  return JSON.stringify(await tool.execute(input, { toolCallId: "c1", messages: [] }));
}

beforeEach(() => clearMcpToolsCache());

describe("confirmations a Google Workspace MCP server asks for", () => {
  it("asks for its confirmations in the app's language", async () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => (key === LANG_KEY ? "es-ES" : null) });
    try {
      const { invokeImpl, calls } = fakeWorkspaceServer();
      await loadMcpTools([gmail], { invokeImpl });
      expect(calls.find((c) => c.method === "tools/list")!.language).toBe("es-ES");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("asks in the chat's question card and repeats the call with the answer", async () => {
    const { invokeImpl, calls } = fakeWorkspaceServer();
    const { tools } = await loadMcpTools([gmail], { invokeImpl });
    const askUser = vi.fn(async (questions: { question: string; options: { label: string }[] }[]) => {
      expect(questions[0].question).toContain("Invoice March");
      expect(questions[0].options.map((o) => o.label)).toEqual(["Allow once", "Don't allow"]);
      return [{ question: questions[0].question, answer: "Allow once" }];
    });
    const out = await run(withMcpApproval(tools, askMcpApproval(askUser)));
    expect(out).toContain("thread body");
    const retry = calls.filter((c) => c.method === "tools/call")[1];
    expect(retry.params.requestState).toBe("state-1");
    expect(retry.params.name).toBe("get_thread");
    expect(retry.params.arguments).toEqual({ thread_id: "t1" });
    expect(retry.params.inputResponses).toEqual({ approval_choice: { action: "accept", content: { approval_choice: "ALLOW_ONCE" } } });
  });

  it("declines when the user dismisses it, and cancels when there's no chat to ask in", async () => {
    const declined = fakeWorkspaceServer();
    const loaded = await loadMcpTools([gmail], declined);
    const out = await run(withMcpApproval(loaded.tools, askMcpApproval(async () => null)));
    expect(out).toContain("declined");
    expect(declined.calls.filter((c) => c.method === "tools/call")[1].params.inputResponses).toEqual({ approval_choice: { action: "decline" } });

    clearMcpToolsCache();
    const unattended = fakeWorkspaceServer();
    const plain = await loadMcpTools([gmail], unattended);
    await run(plain.tools);
    expect(unattended.calls.filter((c) => c.method === "tools/call")[1].params.inputResponses).toEqual({ approval_choice: { action: "cancel" } });
  });
});
