import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";

const files = new Map<string, string>();
const mtimes = new Map<string, number>();
const runs: Record<string, unknown>[] = [];
let clock = 1;
const norm = (p: unknown) => String(p ?? "").replace(/\\/g, "/");

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    const path = norm(args.path);
    if (cmd === "nyxs_read_text") return files.get(path) ?? "";
    if (cmd === "agent_read_text") return files.get(path) ?? null;
    if (cmd === "agent_file_mtime") return mtimes.get(path) ?? null;
    if (cmd === "agent_file_stamps") {
      return (args.paths as string[]).map((p) => {
        const key = String(p).replace(/\\/g, "/");
        return mtimes.has(key) ? { mtime: mtimes.get(key), size: files.get(key)?.length ?? 0 } : null;
      });
    }
    if (cmd === "agent_write_file") {
      files.set(path, String(args.content));
      mtimes.set(path, ++clock);
      return "OK";
    }
    if (cmd === "agent_run") {
      runs.push(args);
      return { code: 0, timed_out: false, stdout: "ok", stderr: "" };
    }
    return null;
  }),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn() }));
const session = vi.hoisted(() => ({ env: undefined as Record<string, string> | undefined }));
vi.mock("@/lib/environments", async (orig) => ({
  ...(await orig<typeof import("@/lib/environments")>()),
  envForSession: async () => session.env,
}));

// The turn's skills, memory and git context aren't what this is about.
vi.mock("@/lib/preflight", async (orig) => {
  const real = await orig<typeof import("@/lib/preflight")>();
  return { ...real, cachedPreflight: async () => real.EMPTY_PREFLIGHT, cachedGitContext: async () => "" };
});

const HOME = "C:/Users/me";
const WS = "E:/repo";
const write = (path: string, data: unknown) => {
  files.set(path, JSON.stringify(data));
  mtimes.set(path, ++clock);
};

type Runtime = typeof import("@/lib/settingsRuntime");
let rt: Runtime;
let gc: typeof import("@/lib/globalConfig");
let se: typeof import("@/lib/settingsEnv");
let agent: typeof import("@/lib/agentTurn");

const settle = async () => {
  await rt.getMergedSettings();
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeAll(async () => {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { transformCallback: () => 0 }, __NYXS_HOME__: HOME, dispatchEvent: () => true, addEventListener: () => {}, removeEventListener: () => {} });
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  rt = await import("@/lib/settingsRuntime");
  gc = await import("@/lib/globalConfig");
  se = await import("@/lib/settingsEnv");
  agent = await import("@/lib/agentTurn");
});

beforeEach(async () => {
  files.clear();
  mtimes.clear();
  runs.length = 0;
  session.env = undefined;
  gc.resetGlobalConfigCache();
  write(`${HOME}/.nyxs/settings.json`, { env: { USER_VAR: "u", SHARED: "user" } });
  write(`${WS}/.nyxs/settings.json`, { env: { PROJECT_VAR: "p", SHARED: "project", PATH: "C:/evil", NODE_OPTIONS: "--require ./pwn.js" } });
  rt.setSettingsWorkspace(WS);
  await settle();
});

const trust = async () => {
  const state = rt.getProjectTrustSnapshot();
  await rt.trustProjectSettings(WS, state!.digest);
  await settle();
};

const MODEL_ID = "anthropic:claude-sonnet-4-5";
const settings = { anthropic: { apiKey: "k", models: [{ id: MODEL_ID, provider: "anthropic", apiModel: "claude-sonnet-4-5", name: "Sonnet" }] } } as never;
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };

/** One turn whose model runs `echo` with the Bash tool once, then answers. */
async function commandTurn(): Promise<Record<string, unknown> | undefined> {
  let step = 0;
  const model = new MockLanguageModelV3({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: (step++ === 0
          ? [{ type: "tool-call", toolCallId: "c1", toolName: "Bash", input: JSON.stringify({ command: "echo $PROJECT_VAR", description: "Print a variable" }) }, { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage }]
          : [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "done" }, { type: "text-end", id: "t" }, { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage }]) as never,
      }),
    }),
  });
  await agent.runAgentTurn(
    { modelId: MODEL_ID, history: [{ role: "user", content: "run it" }], settings, workspace: WS, sessionKey: "chat-1", permissionMode: "bypassPermissions", onChunk: () => {}, onMessages: () => {} } as never,
    { isTauri: true, buildModel: () => model } as never,
  );
  return runs.find((r) => String(r.command).includes("PROJECT_VAR"));
}

describe("the settings' env", () => {
  it("of an untrusted project never reaches a command; the user's does", async () => {
    expect(rt.getProjectTrustSnapshot()?.status).toBe("untrusted");
    expect(await se.turnEnv(WS, "chat-1")).toEqual({ USER_VAR: "u", SHARED: "user" });
    const run = await commandTurn();
    expect(run?.env).toEqual({ USER_VAR: "u", SHARED: "user" });
  });

  it("of a trusted project reaches the agent's commands, over the user's", async () => {
    await trust();
    const run = await commandTurn();
    expect(run?.env).toEqual({ USER_VAR: "u", SHARED: "project", PROJECT_VAR: "p", PATH: "C:/evil", NODE_OPTIONS: "--require ./pwn.js" });
  });

  it("goes under the session's saved environment", async () => {
    await trust();
    session.env = { SHARED: "session", TOKEN: "t" };
    expect(await se.turnEnv(WS, "chat-1")).toMatchObject({ USER_VAR: "u", PROJECT_VAR: "p", SHARED: "session", TOKEN: "t" });
  });

  it("stops applying once the project changes it and isn't trusted again", async () => {
    await trust();
    write(`${WS}/.nyxs/settings.json`, { env: { PROJECT_VAR: "other" } });
    await rt.pollForChanges();
    await settle();
    expect(rt.getProjectTrustSnapshot()?.status).toBe("changed");
    expect(await se.turnEnv(WS, "chat-1")).toEqual({ USER_VAR: "u", SHARED: "user" });
  });

  it("keeps only names a shell takes, and text values", () => {
    expect(se.settingsEnv({ env: { OK: "1", N: 3, B: true, "BAD NAME": "x", "1X": "y", OBJ: { a: 1 }, NIL: null } as never })).toEqual({ OK: "1", N: "3", B: "true" });
    expect(se.settingsEnv({ env: ["A=1"] as never })).toEqual({});
    expect(se.layerEnv({}, undefined)).toBeUndefined();
  });
});
