import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolSet } from "ai";
import { addSessionTools, CREATE_SESSION_TOOL } from "@/tools/Sessions/tool";
import { reportMessage, setSessionBridge, type CreateOutcome, type SessionBridge } from "@/lib/sessionBridge";
import { resolveEffort, resolveSessionModel, sessionModelCandidates } from "@/lib/sessionModels";
import type { ModelInfo } from "@/lib/models";
import type { ToolContext } from "@/tools/context";
import { handleSessionsMcp } from "@/lib/browserMcp";
import { CLI_SESSIONS_PROMPT, SESSION_TOOLS } from "@/lib/sessionTools";

const created: CreateOutcome = { id: "brave-otter", model: "Claude Opus 4.5", effort: "high" };

function bridge(over: Partial<SessionBridge> = {}): SessionBridge {
  return {
    list: () => [],
    read: async () => null,
    send: async () => "sent",
    create: async () => created,
    rename: async () => true,
    archive: async () => true,
    ...over,
  };
}

async function run(name: string, input: Record<string, unknown>, sessionKey = "parent-chat") {
  const tools: ToolSet = {};
  addSessionTools(tools, { sessionKey, gate: undefined } as unknown as ToolContext);
  const t = tools[name] as unknown as { execute: (i: unknown, o: unknown) => Promise<string> };
  return t.execute(input, { toolCallId: "1", messages: [] });
}

afterEach(() => setSessionBridge(null));

describe("what an agent writes for another session, in the user's language", () => {
  const spanishChat = (extra: { role: string; content: string; fromSession?: boolean }[] = []) =>
    async () => ({ title: "x", messages: [{ role: "user", content: "crea una sesión nueva para revisar los tests" }, { role: "assistant", content: "Vale." }, ...extra] });
  const english = "Review the failing tests in the project and tell me what is broken and why it fails.";
  const spanish = "Revisa los tests que fallan en el proyecto y dime qué está roto y por qué falla.";
  const outcome = (p: Promise<string>) => p.then((text) => ({ text, failed: false }), (e: Error) => ({ text: e.message, failed: true }));

  it("sends back a first message in another language than the user's, and lets it go when the agent insists", async () => {
    const create = vi.fn(async (): Promise<CreateOutcome> => created);
    setSessionBridge(bridge({ create, read: spanishChat() }));
    const first = await outcome(run(CREATE_SESSION_TOOL, { title: "Tests", message: english }));
    expect(create).not.toHaveBeenCalled();
    expect(first.text).toContain("Write it in Spanish");
    // Called again unchanged: the user asked for that language.
    await run(CREATE_SESSION_TOOL, { title: "Tests", message: english });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("lets one in the user's language go, and doesn't count messages other sessions delivered", async () => {
    const create = vi.fn(async (): Promise<CreateOutcome> => created);
    setSessionBridge(bridge({ create, read: spanishChat([{ role: "user", content: english, fromSession: true }]) }));
    await run(CREATE_SESSION_TOOL, { title: "Revisar tests", message: spanish });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("checks a message to another session too", async () => {
    const send = vi.fn(async () => "sent" as const);
    setSessionBridge(bridge({ send, read: spanishChat() }));
    const res = (await handleSessionsMcp(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "send_to_session", arguments: { session_id: "other", message: english } } },
      "parent-chat",
    )) as { result: { isError?: boolean; content: { text: string }[] } };
    expect(send).not.toHaveBeenCalled();
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain("Write it in Spanish");
  });
});

describe("CreateSession", () => {
  it("creates a session under the calling one, on its model and effort unless told otherwise", async () => {
    const create = vi.fn(async (): Promise<CreateOutcome> => created);
    setSessionBridge(bridge({ create }));
    const out = await run(CREATE_SESSION_TOOL, { title: " Saludo inicial ", message: "Di hola" });
    expect(create).toHaveBeenCalledWith("parent-chat", { title: "Saludo inicial", message: "Di hola", model: undefined, effort: undefined, reportBack: true });
    expect(out).toContain("brave-otter");
    expect(out).toContain("Claude Opus 4.5, high effort");
    expect(out).toContain("arrive here");
  });

  it("doesn't tell the agent to stop: it goes on with the rest of its work, and ends with one line only when none is left", async () => {
    setSessionBridge(bridge());
    const out = await run(CREATE_SESSION_TOOL, { title: "Saludo", message: "Di hola" });
    expect(out).not.toMatch(/end your turn now/i);
    expect(out).toContain("Don't wait for it");
    expect(out).toContain("carry on with the rest of your work");
    const def = SESSION_TOOLS.find((d) => d.mcpName === "create_session")!;
    for (const text of [def.description, CLI_SESSIONS_PROMPT]) {
      expect(text).toContain("carry on with it");
      expect(text).toContain("only when nothing is left, end your turn");
      expect(text).not.toMatch(/until it does|instead of waiting/);
    }
  });

  it("passes on the model and effort the user asked for", async () => {
    const create = vi.fn(async (): Promise<CreateOutcome> => created);
    setSessionBridge(bridge({ create }));
    await run(CREATE_SESSION_TOOL, { title: "x", message: "y", model: "opus", effort: "max" });
    expect(create).toHaveBeenCalledWith("parent-chat", expect.objectContaining({ model: "opus", effort: "max" }));
  });

  it("fails, so the chat shows no session card, when it can't create one", async () => {
    setSessionBridge(bridge({ create: async () => "no-project" }));
    await expect(run(CREATE_SESSION_TOOL, { title: "x", message: "y" })).rejects.toThrow(/project/);
    setSessionBridge(bridge({ create: async () => "unsupported" }));
    await expect(run(CREATE_SESSION_TOOL, { title: "x", message: "y" })).rejects.toThrow(/can't run/);
    setSessionBridge(bridge({ create: async () => ({ unknownModel: ["GPT-5 (openai:gpt-5)"] }) }));
    await expect(run(CREATE_SESSION_TOOL, { title: "x", message: "y", model: "gemini" })).rejects.toThrow("GPT-5 (openai:gpt-5)");
  });

  it("is served to Claude Code as the nyxs-sessions MCP server, for the chat it runs in", async () => {
    const create = vi.fn(async (): Promise<CreateOutcome> => created);
    setSessionBridge(bridge({ create }));
    const list = (await handleSessionsMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((x) => x.name)).toContain("create_session");
    const res = (await handleSessionsMcp(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "create_session", arguments: { title: "Saludo", message: "Hola", model: "haiku 5.5", effort: "bajo" } } },
      "claude-chat",
    )) as { result: { content: { text: string }[]; isError?: boolean } };
    expect(res.result.isError).toBeFalsy();
    expect(create).toHaveBeenCalledWith("claude-chat", expect.objectContaining({ model: "haiku 5.5", effort: "bajo" }));
  });
});

describe("this session's own id", () => {
  const call = (name: string, args: Record<string, unknown>) =>
    handleSessionsMcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: args } }, "async-orbiting-globe") as Promise<{
      result: { content: { text: string }[]; isError?: boolean };
    }>;

  it("renames the calling session when no session_id is passed", async () => {
    const rename = vi.fn(async () => true);
    setSessionBridge(bridge({ rename }));
    const res = await call("rename_session", { title: "Deploy y release 0.3.13" });
    expect(res.result.isError).toBeFalsy();
    expect(rename).toHaveBeenCalledWith("async-orbiting-globe", "Deploy y release 0.3.13");
  });

  it("gives it in list_sessions' first line", async () => {
    setSessionBridge(bridge());
    const res = await call("list_sessions", {});
    expect(res.result.content[0].text).toMatch(/^This session: async-orbiting-globe\n/);
  });
});

describe("resolveSessionModel", () => {
  const m = (id: string, name: string, provider = "anthropic"): ModelInfo =>
    ({ id, apiModel: id.split(":")[1], name, description: "", provider }) as ModelInfo;
  const models = [m("anthropic:claude-opus-4-5", "Claude Opus 4.5"), m("anthropic:claude-sonnet-4-5", "Claude Sonnet 4.5"), m("openai:gpt-5", "GPT-5", "openai")];

  it("finds a model by id, by name or by part of its name", () => {
    expect(resolveSessionModel("openai:gpt-5", models)?.id).toBe("openai:gpt-5");
    expect(resolveSessionModel("gpt 5", models)?.id).toBe("openai:gpt-5");
    expect(resolveSessionModel("sonnet", models)?.id).toBe("anthropic:claude-sonnet-4-5");
    expect(resolveSessionModel("gemini", models)).toBeUndefined();
  });

  it("matches another catalog's id to the same model under another provider", () => {
    const cc = [m("claude-code:haiku", "Haiku 5.5", "claude-code"), m("claude-code:opus", "Opus 5.5", "claude-code")];
    expect(resolveSessionModel("anthropic:claude-haiku-5-5", cc)?.id).toBe("claude-code:haiku");
    expect(resolveSessionModel("haiku 5.5", cc)?.id).toBe("claude-code:haiku");
  });

  it("doesn't pick between two providers that have the same model", () => {
    const both = [m("qwen:deepseek-v4.1-flash", "deepseek-v4.1-flash", "qwen"), m("custom:deepseek-v4.1-flash", "deepseek-v4.1-flash", "custom")];
    expect(resolveSessionModel("DeepSeek V4.1 Flash", both)).toBeUndefined();
    expect(resolveSessionModel("custom:deepseek-v4.1-flash", both)?.id).toBe("custom:deepseek-v4.1-flash");
    expect(sessionModelCandidates("DeepSeek V4.1 Flash", [...models, ...both]).map((x) => x.id)).toEqual(["qwen:deepseek-v4.1-flash", "custom:deepseek-v4.1-flash"]);
  });

  it("reads effort levels in English and Spanish", () => {
    expect(resolveEffort("high")).toBe("high");
    expect(resolveEffort("Máximo")).toBe("max");
    expect(resolveEffort("bajo")).toBe("low");
    expect(resolveEffort("turbo")).toBeUndefined();
  });
});

describe("reportMessage", () => {
  it("names the session and quotes its reply, cut when long", () => {
    const msg = reportMessage("Saludo inicial", "brave-otter", "¡Hola!");
    expect(msg).toContain('"Saludo inicial" (brave-otter)');
    expect(msg).toContain("> ¡Hola!");
    expect(reportMessage("t", "i", "x".repeat(7000))).toContain("cut");
  });
});
