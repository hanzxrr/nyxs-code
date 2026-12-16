import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ToolSet } from "ai";
import {
  MCP_TIMEOUTS,
  MCP_TOOLS_TTL_MS,
  mcpToolsVersion,
  subscribeMcpStatuses,
  applyMcpIdleStop,
  clearMcpToolsCache,
  forgetMcpTools,
  configToServer,
  convertMcpResult,
  formatMcpOutput,
  getMcpStatuses,
  isStdioServer,
  loadMcpTools,
  mcpServerTarget,
  mcpToolModelOutput,
  parseCommandLine,
  parseEnvLines,
  type InvokeImpl,
  type McpServer,
} from "@/lib/mcp";
import { remoteMcp } from "./fixtures/remoteMcp";

interface InvokeCall {
  cmd: string;
  args?: Record<string, unknown>;
}

function fakeInvoke(handler: (cmd: string, args: Record<string, unknown>) => unknown) {
  const calls: InvokeCall[] = [];
  const impl: InvokeImpl = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
    calls.push({ cmd, args });
    return (await handler(cmd, args ?? {})) as T;
  };
  return { impl, calls };
}

const TOOL_LIST = { tools: [{ name: "read_file", description: "Read a file", inputSchema: { type: "object", properties: {} } }] };

function stdioHandler(overrides: Partial<Record<string, (args: Record<string, unknown>) => unknown>> = {}) {
  return (cmd: string, args: Record<string, unknown>) => {
    if (cmd === "mcp_stdio_start") return { id: args.id, state: "ready" };
    if (cmd === "mcp_stdio_stop") return true;
    const method = String(args.method);
    const override = overrides[method];
    if (override) return override(args);
    if (method === "tools/list") return TOOL_LIST;
    if (method === "tools/call") return { content: [{ type: "text", text: "file body" }] };
    throw new Error(`unexpected ${method}`);
  };
}

/** A remote server whose list is `list()`, and that fails while `down()`. */
function fakeHttpServer(opts: { list?: () => unknown; down?: () => boolean } = {}) {
  return remoteMcp((method) => {
    if (opts.down?.()) throw new Error("HTTP 502 Bad Gateway");
    return method === "tools/list" ? (opts.list?.() ?? TOOL_LIST) : undefined;
  });
}

function stdioServer(id: string, extra: Partial<McpServer> = {}): McpServer {
  return { id, name: "fs", url: "", transport: "stdio", command: "npx", args: ["-y", "server-fs", "/tmp"], enabled: true, ...extra };
}

function httpServer(id: string): McpServer {
  return { id, name: "remote", url: "https://mcp.example.test/mcp", enabled: true };
}

async function runTool(tools: ToolSet, name: string, input: unknown): Promise<unknown> {
  const tool = tools[name] as { execute: (input: unknown, options: unknown) => Promise<unknown> };
  return tool.execute(input, { toolCallId: "call-1", messages: [] });
}

beforeEach(() => {
  clearMcpToolsCache();
});

describe("configToServer", () => {
  it("keeps stdio servers instead of dropping them", () => {
    const server = configToServer("user", "filesystem", { command: "npx", args: ["-y", "pkg", 3], env: { A: "1" } });
    expect(server).toMatchObject({
      id: "file:user:filesystem",
      transport: "stdio",
      command: "npx",
      args: ["-y", "pkg", "3"],
      env: { A: "1" },
      source: "user",
      enabled: true,
    });
    expect(isStdioServer(server!)).toBe(true);
    expect(mcpServerTarget(server!)).toBe("npx -y pkg 3");
  });

  it("treats explicit type stdio as stdio and url configs as http", () => {
    expect(configToServer("project", "a", { type: "stdio", command: "node", url: "x" })?.transport).toBe("stdio");
    expect(configToServer("project", "b", { type: "stdio" })).toBeNull();
    const http = configToServer("project", "c", { url: "https://x.test/mcp", enabled: false });
    expect(http).toMatchObject({ transport: "http", url: "https://x.test/mcp", enabled: false });
    expect(isStdioServer(http!)).toBe(false);
  });

  it("treats legacy stored servers with a url as http", () => {
    expect(isStdioServer(httpServer("legacy"))).toBe(false);
  });
});

describe("loadMcpTools routing", () => {
  it("sends stdio servers to their host", async () => {
    const { impl, calls } = fakeInvoke(stdioHandler());
    const server = stdioServer("route-stdio", { env: { TOKEN: "t" } });
    const { tools, errors } = await loadMcpTools([server], { invokeImpl: impl });

    expect(errors).toEqual([]);
    expect(Object.keys(tools)).toEqual(["mcp__fs__read_file"]);
    expect(calls[0]).toEqual({
      cmd: "mcp_stdio_start",
      args: {
        id: "route-stdio",
        config: { command: "npx", args: ["-y", "server-fs", "/tmp"], env: { TOKEN: "t" }, cwd: null, privateEnv: false },
        timeoutMs: MCP_TIMEOUTS.initialize,
        idleMs: 0,
      },
    });
    expect(calls[1]).toMatchObject({ cmd: "mcp_stdio_request", args: { id: "route-stdio", method: "tools/list" } });

    const out = await runTool(tools, "mcp__fs__read_file", { path: "a.txt" });
    expect(out).toBe("file body");
    expect(calls[2]).toMatchObject({
      cmd: "mcp_stdio_request",
      args: { id: "route-stdio", method: "tools/call", params: { name: "read_file", arguments: { path: "a.txt" } }, timeoutMs: MCP_TIMEOUTS.call },
    });
    expect(getMcpStatuses()["route-stdio"]).toMatchObject({ state: "connected", toolCount: 1 });
  });

  it("names an http server to Rust, which adds its keys, with those a settings file has", async () => {
    const { invokeImpl, calls } = fakeHttpServer();
    const server = { ...httpServer("route-http"), oauth: true, headers: { "X-Api-Key": "k" } };
    const { tools, errors } = await loadMcpTools([server], { invokeImpl });
    expect(errors).toEqual([]);
    expect(Object.keys(tools)).toEqual(["mcp__remote__read_file"]);
    expect(calls.map((c) => c.method)).toEqual(["initialize", "tools/list"]);
    expect(calls[1].server).toEqual({ id: "route-http", url: server.url, headers: { "X-Api-Key": "k" }, oauth: true, privateHeaders: false });
  });

  it("restarts a stdio server that is no longer running and retries once", async () => {
    let failures = 0;
    const { impl, calls } = fakeInvoke(
      stdioHandler({
        "tools/list": () => {
          if (failures++ === 0) return Promise.reject("NOT_RUNNING: el servidor MCP terminó (código 1)");
          return TOOL_LIST;
        },
      }),
    );
    const { tools, errors } = await loadMcpTools([stdioServer("restart-stdio")], { invokeImpl: impl });
    expect(errors).toEqual([]);
    expect(Object.keys(tools)).toHaveLength(1);
    expect(calls.map((c) => c.cmd)).toEqual(["mcp_stdio_start", "mcp_stdio_request", "mcp_stdio_start", "mcp_stdio_request"]);
  });

  it("starts a stdio server that stops when unused with its time, and keeps others running", async () => {
    const { impl, calls } = fakeInvoke(stdioHandler());
    await loadMcpTools([stdioServer("idle-stdio", { idleStopMinutes: 10 })], { invokeImpl: impl });
    expect(calls[0]).toMatchObject({ cmd: "mcp_stdio_start", args: { id: "idle-stdio", idleMs: 600_000 } });
    await applyMcpIdleStop(stdioServer("idle-stdio", { idleStopMinutes: 0 }), { invokeImpl: impl });
    expect(calls.at(-1)).toEqual({ cmd: "mcp_stdio_set_idle", args: { id: "idle-stdio", idleMs: 0 } });
  });

  it("does not retry a call that crashed the server and reports a clean error", async () => {
    const { impl, calls } = fakeInvoke(
      stdioHandler({ "tools/call": () => Promise.reject("EXITED: el servidor MCP terminó (código 3)\nboom") }),
    );
    const { tools } = await loadMcpTools([stdioServer("crash-stdio")], { invokeImpl: impl });
    await expect(runTool(tools, "mcp__fs__read_file", {})).rejects.toThrow(/^el servidor MCP terminó \(código 3\)\nboom$/);
    expect(calls.filter((c) => c.cmd === "mcp_stdio_start")).toHaveLength(1);
  });

  it("records start failures in the status store for the connectors UI", async () => {
    const { impl } = fakeInvoke((cmd) => {
      if (cmd === "mcp_stdio_start") return Promise.reject("No se pudo lanzar «npx»: not found");
      return null;
    });
    const { tools, errors } = await loadMcpTools([stdioServer("broken-stdio")], { invokeImpl: impl });
    expect(tools).toEqual({});
    expect(errors).toEqual(["fs: No se pudo lanzar «npx»: not found"]);
    expect(getMcpStatuses()["broken-stdio"]).toMatchObject({ state: "error", error: "No se pudo lanzar «npx»: not found" });
  });
});

describe("HTTP client", () => {
  it("says why a server didn't answer, as Rust tells it", async () => {
    const { invokeImpl } = remoteMcp(() => Promise.reject('MCP request "initialize" timed out after 50 ms'));
    const { errors } = await loadMcpTools([httpServer("timeout-http")], { invokeImpl });
    expect(errors).toEqual(['remote: MCP request "initialize" timed out after 50 ms']);
    expect(getMcpStatuses()["timeout-http"]?.state).toBe("error");
  });
});

describe("tool results", () => {
  const withImage = {
    content: [
      { type: "text", text: "screenshot taken" },
      { type: "image", data: "aGVsbG8=", mimeType: "image/png" },
      { type: "resource", resource: { uri: "file:///a.txt", text: "inner" } },
      { type: "audio", data: "AAAA", mimeType: "audio/wav" },
    ],
  };

  it("keeps images as image parts when the model can see them", () => {
    const out = formatMcpOutput(convertMcpResult(withImage), true);
    expect(mcpToolModelOutput(out)).toEqual({
      type: "content",
      value: [
        { type: "text", text: "screenshot taken\n[resource file:///a.txt]\ninner\n[audio content: audio/wav, 0 KB]" },
        { type: "image-data", data: "aGVsbG8=", mediaType: "image/png" },
      ],
    });
  });

  it("describes images in text when the model cannot see them", () => {
    const out = formatMcpOutput(convertMcpResult(withImage), false);
    expect(typeof out).toBe("string");
    expect(out).toContain("[image: image/png, 0 KB — the current model can't view images]");
    expect(mcpToolModelOutput(out)).toEqual({ type: "text", value: out });
  });

  it("marks tool errors and handles empty or structured results", () => {
    expect(formatMcpOutput(convertMcpResult({ content: [{ type: "text", text: "bad" }], isError: true }), true)).toBe(
      "Tool reported an error:\nbad",
    );
    expect(formatMcpOutput(convertMcpResult({ content: [] }), true)).toBe("(empty result)");
    expect(formatMcpOutput(convertMcpResult({ structuredContent: { ok: 1 } }), true)).toBe('{\n  "ok": 1\n}');
  });

  it("returns image parts from a stdio tool call", async () => {
    const { impl } = fakeInvoke(stdioHandler({ "tools/call": () => withImage }));
    const { tools } = await loadMcpTools([stdioServer("image-stdio")], { invokeImpl: impl, toolImages: true });
    const output = await runTool(tools, "mcp__fs__read_file", {});
    const modelOutput = mcpToolModelOutput(output);
    expect(modelOutput.type).toBe("content");
    expect(modelOutput.value).toContainEqual({ type: "image-data", data: "aGVsbG8=", mediaType: "image/png" });
  });
});

describe("command parsing", () => {
  it("splits a command line respecting quotes and Windows paths", () => {
    expect(parseCommandLine('npx -y @modelcontextprotocol/server-filesystem "C:\\My Projects" \'two words\'')).toEqual([
      "npx",
      "-y",
      "@modelcontextprotocol/server-filesystem",
      "C:\\My Projects",
      "two words",
    ]);
    expect(parseCommandLine('  node  server.js ""  ')).toEqual(["node", "server.js", ""]);
  });

  it("parses KEY=value env lines and rejects malformed ones", () => {
    expect(parseEnvLines("A=1\n\n# note\nB = two=2\r\n")).toEqual({ A: "1", B: "two=2" });
    expect(parseEnvLines("")).toEqual({});
    expect(parseEnvLines("NOVALUE")).toBeNull();
  });
});

describe("tool cache", () => {
  it("keeps a server's tools across turns until the server says they changed", async () => {
    const { impl, calls } = fakeInvoke(stdioHandler());
    const server = stdioServer("cache-stdio");
    await loadMcpTools([server], { invokeImpl: impl });
    await loadMcpTools([server], { invokeImpl: impl });
    expect(calls.filter((c) => c.cmd === "mcp_stdio_start")).toHaveLength(1);
    forgetMcpTools("cache-stdio");
    await loadMcpTools([server], { invokeImpl: impl });
    expect(calls.filter((c) => c.cmd === "mcp_stdio_start")).toHaveLength(2);
  });

  it("shares one connection between turns that start together", async () => {
    const { impl, calls } = fakeInvoke(stdioHandler());
    const server = stdioServer("shared-stdio");
    await Promise.all([loadMcpTools([server], { invokeImpl: impl }), loadMcpTools([server], { invokeImpl: impl })]);
    expect(calls.filter((c) => c.cmd === "mcp_stdio_start")).toHaveLength(1);
  });

  it("lets a turn go on without a slow server, whose tools come with the next one", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { impl } = fakeInvoke(stdioHandler({ "tools/list": () => gate.then(() => TOOL_LIST) }));
    const server = stdioServer("slow-stdio");
    const first = await loadMcpTools([server], { invokeImpl: impl }, { waitMs: 10 });
    expect(Object.keys(first.tools)).toEqual([]);
    expect(first.errors[0]).toMatch(/still connecting/);
    release();
    await new Promise((r) => setTimeout(r, 0));
    const next = await loadMcpTools([server], { invokeImpl: impl }, { waitMs: 10 });
    expect(Object.keys(next.tools)).toEqual(["mcp__fs__read_file"]);
    expect(next.errors).toEqual([]);
  });

  it("doesn't try a failed server again on every turn", async () => {
    const { impl, calls } = fakeInvoke(stdioHandler({ "tools/list": () => Promise.reject("boom") }));
    const server = stdioServer("down-stdio");
    const first = await loadMcpTools([server], { invokeImpl: impl });
    const again = await loadMcpTools([server], { invokeImpl: impl });
    expect(again.errors).toEqual(first.errors);
    expect(calls.filter((c) => c.cmd === "mcp_stdio_start")).toHaveLength(1);
  });

  it("reads a server's tools again after it announces a change", async () => {
    const { invokeImpl, calls } = fakeHttpServer();
    const server = httpServer("changed-http");
    await loadMcpTools([server], { invokeImpl });
    // What the `mcp-tools-changed` event does (listenForToolChanges).
    forgetMcpTools("changed-http");
    await loadMcpTools([server], { invokeImpl });
    expect(calls.filter((c) => c.method === "initialize")).toHaveLength(2);
  });
});

describe("tool lists that go stale", () => {
  const TWO_TOOLS = {
    tools: [...TOOL_LIST.tools, { name: "read_email", description: "Read an email", inputSchema: { type: "object", properties: {} } }],
  };
  // Only the clock is faked: the fake servers' promises and timeouts run as usual.
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const initializes = (calls: { method: string }[]) => calls.filter((c) => c.method === "initialize").length;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads an HTTP server's list again in the background once it's stale, and the next turn gets the new tools", async () => {
    let list: unknown = TOOL_LIST;
    const { invokeImpl, calls } = fakeHttpServer({ list: () => list });
    const server = httpServer("stale-http");
    const deps = { invokeImpl };
    await loadMcpTools([server], deps);
    const version = mcpToolsVersion("stale-http");

    // The server deploys a tool without announcing it (listChanged: false).
    list = TWO_TOOLS;
    later(MCP_TOOLS_TTL_MS - 1_000);
    expect(Object.keys((await loadMcpTools([server], deps)).tools)).toEqual(["mcp__remote__read_file"]);
    expect(initializes(calls)).toBe(1);

    later(2_000);
    // The stale list is served at once, so the turn doesn't wait for the server.
    const stale = await loadMcpTools([server], deps);
    expect(Object.keys(stale.tools)).toEqual(["mcp__remote__read_file"]);
    await settle();
    const fresh = await loadMcpTools([server], deps);
    expect(Object.keys(fresh.tools)).toEqual(["mcp__remote__read_file", "mcp__remote__read_email"]);
    expect(fresh.errors).toEqual([]);
    expect(initializes(calls)).toBe(2);
    expect(mcpToolsVersion("stale-http")).toBe(version + 1);
    expect(getMcpStatuses()["stale-http"]).toMatchObject({ state: "connected", toolCount: 2 });
  });

  it("keeps the same tools, with no status change or new version, when a stale list comes back the same", async () => {
    const { invokeImpl, calls } = fakeHttpServer();
    const server = httpServer("same-http");
    const deps = { invokeImpl };
    const first = await loadMcpTools([server], deps);
    const version = mcpToolsVersion("same-http");
    let changes = 0;
    const stop = subscribeMcpStatuses(() => changes++);

    later(MCP_TOOLS_TTL_MS + 1);
    await loadMcpTools([server], deps);
    await settle();
    const again = await loadMcpTools([server], deps);
    await settle();
    stop();

    expect(initializes(calls)).toBe(2);
    expect(again.tools.mcp__remote__read_file).toBe(first.tools.mcp__remote__read_file);
    expect(mcpToolsVersion("same-http")).toBe(version);
    expect(changes).toBe(0);
    // Read again just now: the next turns don't read it again until another TTL goes by.
    await loadMcpTools([server], deps);
    expect(initializes(calls)).toBe(2);
  });

  it("waits only briefly for a failed server tried again, and keeps its error while it hangs", async () => {
    let hang = false;
    let release = () => {};
    const { impl } = fakeInvoke(
      stdioHandler({
        "tools/list": () => (hang ? new Promise((resolve) => (release = () => resolve(TOOL_LIST))) : Promise.reject("boom")),
      }),
    );
    const server = stdioServer("hung-stdio");
    const first = await loadMcpTools([server], { invokeImpl: impl }, { waitMs: 10_000 });
    expect(first.errors[0]).toMatch(/boom/);

    hang = true;
    later(60_000);
    const started = performance.now();
    const retried = await loadMcpTools([server], { invokeImpl: impl }, { waitMs: 10_000 });
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(retried.errors).toEqual(first.errors);
    release();
    await settle();
    expect(Object.keys((await loadMcpTools([server], { invokeImpl: impl }, { waitMs: 10_000 })).tools)).toEqual(["mcp__fs__read_file"]);
  });

  it("keeps the tools that worked when the server can't be reached for a refresh", async () => {
    let down = false;
    const { invokeImpl, calls } = fakeHttpServer({ down: () => down });
    const server = httpServer("flaky-http");
    const deps = { invokeImpl };
    await loadMcpTools([server], deps);

    down = true;
    later(MCP_TOOLS_TTL_MS + 1);
    await loadMcpTools([server], deps);
    await settle();
    const after = await loadMcpTools([server], deps);
    expect(Object.keys(after.tools)).toEqual(["mcp__remote__read_file"]);
    expect(after.errors).toEqual([]);
    expect(getMcpStatuses()["flaky-http"]?.state).toBe("connected");
    expect(initializes(calls)).toBe(2);
  });

  it("leaves stdio servers alone, which report a change themselves and may be asleep", async () => {
    const { impl, calls } = fakeInvoke(stdioHandler());
    const server = stdioServer("stale-stdio", { idleStopMinutes: 10 });
    await loadMcpTools([server], { invokeImpl: impl });
    later(MCP_TOOLS_TTL_MS * 3);
    await loadMcpTools([server], { invokeImpl: impl });
    await settle();
    expect(calls.filter((c) => c.cmd === "mcp_stdio_start")).toHaveLength(1);
  });

  it("doesn't count a list read again after a forget as a change when it's the same", async () => {
    const { invokeImpl } = fakeHttpServer();
    const server = httpServer("forget-http");
    const deps = { invokeImpl };
    await loadMcpTools([server], deps);
    const version = mcpToolsVersion("forget-http");
    forgetMcpTools("forget-http");
    await loadMcpTools([server], deps);
    await settle();
    expect(mcpToolsVersion("forget-http")).toBe(version);
  });
});
