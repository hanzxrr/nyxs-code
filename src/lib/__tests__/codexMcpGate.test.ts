// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelInfo } from "@/lib/models";
import type { PermissionMode } from "@/components/ui/claude-style-chat-input";

// Codex runs the MCP tools Nyxs hosts without asking: its turn lends the chat's permission check
// to them, so a connector's tool that only reads goes through, and one that sends asks first.

type Json = Record<string, unknown>;
type ProcessEvent = { kind: "stdout"; line: string } | { kind: "stderr"; line: string } | { kind: "exit"; code: number | null };

const fake = vi.hoisted(() => ({
  sent: [] as Json[],
  channel: null as { onmessage: (e: ProcessEvent) => void } | null,
  onRpc: (_msg: Json) => {},
}));

vi.mock("@tauri-apps/api/core", () => {
  class Channel<T> {
    onmessage: (message: T) => void = () => {};
  }
  return {
    Channel,
    invoke: async (cmd: string, args: Json) => {
      if (cmd === "agent_cli_start") {
        fake.channel = args.onEvent as { onmessage: (e: ProcessEvent) => void };
        return "C:/work";
      }
      if (cmd === "agent_cli_send") {
        const msg = JSON.parse(args.line as string) as Json;
        fake.sent.push(msg);
        queueMicrotask(() => fake.onRpc(msg));
        return undefined;
      }
      if (cmd === "agent_cli_kill") return true;
      if (cmd === "mcp_bridge_start") return { port: 47823, token: "abc" };
      return undefined;
    },
  };
});

const { streamCodexCli } = await import("@/lib/codexCli");
const { hostedMcpHandler } = await import("@/lib/browserMcp");
const { gatedTurnFor } = await import("@/lib/chatMcp");
const { checkPermission } = await import("@/lib/permissions");
const { clearMcpToolsCache, saveMcpServers } = await import("@/lib/mcp");

const emit = (obj: Json) => fake.channel!.onmessage({ kind: "stdout", line: JSON.stringify(obj) });
const answer = (id: unknown, result: Json) => emit({ id, result });
const note = (method: string, params: Json) => emit({ method, params: { threadId: "th1", turnId: "tu1", ...params } });

const codexModel: ModelInfo = { id: "codex-cli:gpt-6.1-sol", apiModel: "gpt-6.1-sol", name: "GPT-6.1-Sol", description: "", provider: "codex-cli" };
const CHAT = "chat-codex";
const SERVER = "The_New_Pipeline";

/** The New Pipeline's server: one tool that reads, one that writes a draft, one that sends. */
function fakePipeline() {
  const called: string[] = [];
  const res = (id: unknown, result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200, headers: { "content-type": "application/json" } });
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (body.method === "initialize") return res(body.id, { protocolVersion: "2025-06-18", capabilities: { tools: {} } });
    if (body.id === undefined) return new Response(null, { status: 202 });
    if (body.method === "tools/list") {
      const schema = { type: "object", properties: {} };
      return res(body.id, {
        tools: [
          { name: "list_recent_emails", description: "Reads the inbox", inputSchema: schema, annotations: { readOnlyHint: true } },
          { name: "create_email_draft", description: "Saves a draft", inputSchema: schema, annotations: { readOnlyHint: false, destructiveHint: false } },
          { name: "send_email", description: "Sends an email", inputSchema: schema, annotations: { readOnlyHint: false, destructiveHint: true } },
        ],
      });
    }
    called.push(String(body.params.name));
    return res(body.id, { content: [{ type: "text", text: `${body.params.name} done` }] });
  });
  return { fetchImpl, called };
}

/** The app's gate (usePermissionPrompts): the chat's mode decides, and "ask" goes to the user. */
function chatGate(mode: PermissionMode, userAllows: boolean) {
  const asked: string[] = [];
  const gate = vi.fn(async (name: string, input: unknown) => {
    const decision = checkPermission(name, input, mode, []);
    if (decision !== "ask") return decision === "allow";
    asked.push(name);
    return userAllows;
  });
  return { gate, asked };
}

/** A Codex turn that calls `tools` on the connector the way Codex does, through the bridge. */
async function codexTurnCalling(tools: string[], gate: ReturnType<typeof chatGate>["gate"], permissionMode: PermissionMode) {
  const handler = hostedMcpHandler(SERVER)!;
  const results: Json[] = [];
  fake.onRpc = (msg) => {
    if (msg.method === "initialize") answer(msg.id, { userAgent: "codex" });
    else if (msg.method === "account/read") answer(msg.id, { account: { type: "chatgpt" }, requiresOpenaiAuth: true });
    else if (msg.method === "thread/start") answer(msg.id, { thread: { id: "th1" } });
    else if (msg.method === "turn/start") {
      answer(msg.id, { turn: { id: "tu1", status: "inProgress", items: [] } });
      void (async () => {
        await handler({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, CHAT);
        for (const [i, name] of tools.entries()) {
          results.push((await handler({ jsonrpc: "2.0", id: 10 + i, method: "tools/call", params: { name, arguments: {} } }, CHAT)) as Json);
        }
        note("turn/completed", { turn: { id: "tu1", status: "completed", items: [] } });
      })();
    }
  };
  await streamCodexCli({ model: codexModel, history: [{ role: "user", content: "check my email" }], workspace: "C:/work", chatKey: CHAT, planMode: permissionMode === "plan", permissionMode, effort: "medium", gate, onChunk: () => {} });
  return results;
}

const textOf = (r: Json) => ((r.result as Json).content as { text: string }[])[0].text;

beforeEach(() => {
  fake.sent.length = 0;
  fake.onRpc = () => {};
  clearMcpToolsCache();
  localStorage.clear();
  saveMcpServers([{ id: "tnp", name: "The New Pipeline", url: "https://tnp.example/api/mcp", enabled: true }]);
});
afterEach(() => vi.unstubAllGlobals());

describe("Codex's calls to the user's connectors", () => {
  it("are given to Codex with room to wait for the user's answer", async () => {
    const server = fakePipeline();
    vi.stubGlobal("fetch", server.fetchImpl);
    await codexTurnCalling([], chatGate("auto", true).gate, "auto");
    const config = ((fake.sent.find((m) => m.method === "thread/start")!.params as Json).config as Json).mcp_servers as Json;
    expect(config[SERVER]).toMatchObject({ url: `http://127.0.0.1:47823/mcp/${SERVER}/${CHAT}`, tool_timeout_sec: 3600 });
  });

  it("go through without asking when the tool only reads", async () => {
    const server = fakePipeline();
    vi.stubGlobal("fetch", server.fetchImpl);
    const { gate, asked } = chatGate("acceptEdits", false);
    const [read] = await codexTurnCalling(["list_recent_emails"], gate, "acceptEdits");
    expect(gate).toHaveBeenCalledWith(`mcp__${SERVER}__list_recent_emails`, {});
    expect(asked).toEqual([]);
    expect(textOf(read)).toBe("list_recent_emails done");
    expect(server.called).toEqual(["list_recent_emails"]);
  });

  it("ask before a tool that sends, even in auto mode, and run nothing when the user says no", async () => {
    const server = fakePipeline();
    vi.stubGlobal("fetch", server.fetchImpl);
    const { gate, asked } = chatGate("auto", false);
    const [draft, send] = await codexTurnCalling(["create_email_draft", "send_email"], gate, "auto");
    // Auto mode lets a draft through; sending always asks.
    expect(asked).toEqual([`mcp__${SERVER}__send_email`]);
    expect(textOf(draft)).toBe("create_email_draft done");
    expect(send.result).toMatchObject({ isError: true });
    expect(textOf(send)).toContain("Permission denied");
    expect(server.called).toEqual(["create_email_draft"]);
  });

  it("send once the user allows it", async () => {
    const server = fakePipeline();
    vi.stubGlobal("fetch", server.fetchImpl);
    const { gate, asked } = chatGate("acceptEdits", true);
    const [send] = await codexTurnCalling(["send_email"], gate, "acceptEdits");
    expect(asked).toEqual([`mcp__${SERVER}__send_email`]);
    expect(textOf(send)).toBe("send_email done");
  });

  it("are refused in plan mode unless they only read", async () => {
    const server = fakePipeline();
    vi.stubGlobal("fetch", server.fetchImpl);
    const { gate, asked } = chatGate("plan", true);
    const [read, draft] = await codexTurnCalling(["list_recent_emails", "create_email_draft"], gate, "plan");
    expect(asked).toEqual([]);
    expect(textOf(read)).toBe("list_recent_emails done");
    expect(textOf(draft)).toContain("Permission denied");
    expect(server.called).toEqual(["list_recent_emails"]);
  });

  it("answer Codex's own approval: a hosted server's call is accepted (Nyxs checks it), another's goes to the chat's check", async () => {
    const server = fakePipeline();
    vi.stubGlobal("fetch", server.fetchImpl);
    const { gate, asked } = chatGate("acceptEdits", false);
    const approval = (id: number, serverName: string, tool: string) =>
      emit({ id, method: "mcpServer/elicitation/request", params: { threadId: "th1", turnId: "tu1", serverName, mode: "form", message: `Allow the ${serverName} MCP server to run tool "${tool}"?`, requestedSchema: { type: "object", properties: {} }, _meta: { codex_approval_kind: "mcp_tool_call", tool_params: { to: "a@b.c" } } } });
    fake.onRpc = (msg) => {
      if (msg.method === "initialize") answer(msg.id, { userAgent: "codex" });
      else if (msg.method === "account/read") answer(msg.id, { account: { type: "chatgpt" }, requiresOpenaiAuth: true });
      else if (msg.method === "thread/start") answer(msg.id, { thread: { id: "th1" } });
      else if (msg.method === "turn/start") {
        answer(msg.id, { turn: { id: "tu1", status: "inProgress", items: [] } });
        approval(80, SERVER, "send_email");
        approval(81, "user-own", "delete_all");
        emit({ id: 82, method: "mcpServer/elicitation/request", params: { threadId: "th1", serverName: "user-own", mode: "form", message: "Your name?", requestedSchema: { type: "object", properties: { name: { type: "string" } } } } });
        setTimeout(() => note("turn/completed", { turn: { id: "tu1", status: "completed", items: [] } }), 20);
      }
    };
    await streamCodexCli({ model: codexModel, history: [{ role: "user", content: "mail" }], workspace: "C:/work", chatKey: CHAT, planMode: false, permissionMode: "acceptEdits", effort: "medium", gate, onChunk: () => {} });
    expect(fake.sent.find((m) => m.id === 80)).toMatchObject({ result: { action: "accept" } });
    expect(asked).toEqual(["mcp__user-own__delete_all"]);
    expect(gate).toHaveBeenCalledWith("mcp__user-own__delete_all", { to: "a@b.c" });
    expect(fake.sent.find((m) => m.id === 81)).toMatchObject({ result: { action: "decline" } });
    expect(fake.sent.find((m) => m.id === 82)).toMatchObject({ result: { action: "decline" } });
  });

  it("stop being checked for the chat once the turn is over", async () => {
    const server = fakePipeline();
    vi.stubGlobal("fetch", server.fetchImpl);
    await codexTurnCalling([], chatGate("auto", true).gate, "auto");
    expect(gatedTurnFor({}, CHAT)).toBeUndefined();
  });
});
