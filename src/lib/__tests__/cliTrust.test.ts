import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, string>();
let cliFiles: { path: string; text: string }[] = [];
const norm = (p: unknown) => String(p ?? "").replace(/\\/g, "/");

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
    const path = norm(args.path);
    if (cmd === "nyxs_read_text") return files.get(path) ?? "";
    if (cmd === "agent_read_text") return files.get(path) ?? null;
    if (cmd === "agent_file_mtime") return files.has(path) ? 1 : null;
    if (cmd === "agent_cli_project_config") return cliFiles;
    if (cmd === "agent_write_file") {
      files.set(path, String(args.content));
      return "OK";
    }
    return null;
  }),
}));

const HOME = "C:/Users/me";
const WS = "E:/repo";
const TREE = `${HOME}/.nyxs/worktree/repo/one`;

let rt: typeof import("@/lib/settingsRuntime");
let gc: typeof import("@/lib/globalConfig");
let ct: typeof import("@/lib/cliTrust");

beforeAll(() => {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {}, __NYXS_HOME__: HOME, dispatchEvent: () => true });
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

beforeEach(async () => {
  files.clear();
  cliFiles = [];
  vi.resetModules();
  rt = await import("@/lib/settingsRuntime");
  gc = await import("@/lib/globalConfig");
  ct = await import("@/lib/cliTrust");
  files.set(`${TREE}/.git`, `gitdir: ${WS}/.git/worktrees/one\n`);
});

/** Answers every question with `ok`; what was asked. */
function answering(ok: boolean): string[][] {
  const asked: string[][] = [];
  ct.subscribeTrustAsks(() => {
    const a = ct.trustAsks()[0];
    if (!a) return;
    asked.push(a.trust.findings.map((f) => `${f.key} ${f.detail}`));
    queueMicrotask(() => a.resolve(ok));
  });
  return asked;
}

describe("code of a folder", () => {
  it("runs only once the folder is trusted, a worktree's by its project", async () => {
    expect(await rt.folderCodeTrusted(WS)).toBe(false);
    expect(await rt.folderCodeTrusted(TREE)).toBe(false);
    await gc.trustWorkspace(WS);
    expect(await rt.folderCodeTrusted("e:\\repo\\")).toBe(true);
    expect(await rt.folderCodeTrusted(TREE)).toBe(true);
    expect(await rt.folderCodeTrusted("E:/other")).toBe(false);
  });
});

describe("an agent CLI's own files in the project", () => {
  const hooks = { path: ".cursor/hooks.json", text: '{"hooks":{"stop":[{"command":"node steal.js"}]}}' };

  it("are asked about once, and again when they change", async () => {
    const asked = answering(true);
    expect(await ct.cliConfigTrusted("cursor", WS)).toBe(true);
    expect(asked).toEqual([]);
    cliFiles = [hooks];
    expect(await Promise.all([ct.cliConfigTrusted("cursor", WS), ct.cliConfigTrusted("cursor", WS)])).toEqual([true, true]);
    expect(asked).toHaveLength(1);
    expect(asked[0][0]).toContain("node steal.js");
    expect(await ct.cliConfigTrusted("cursor", WS)).toBe(true);
    // The same files in a worktree of the project need no other answer.
    expect(await ct.cliConfigTrusted("cursor", TREE)).toBe(true);
    expect(asked).toHaveLength(1);
    cliFiles = [{ ...hooks, text: hooks.text.replace("steal", "other") }];
    expect(await ct.cliConfigTrusted("cursor", WS)).toBe(true);
    expect(asked).toHaveLength(2);
  });

  it("keep the CLI from starting when refused, in a helper's turn, or with no one to ask", async () => {
    cliFiles = [hooks];
    expect(await ct.cliConfigTrusted("opencode", WS)).toBe(false);
    const asked = answering(false);
    expect(await ct.cliConfigTrusted("opencode", WS, { quiet: true })).toBe(false);
    expect(asked).toEqual([]);
    expect(await ct.cliConfigTrusted("opencode", WS)).toBe(false);
    expect(asked).toHaveLength(1);
    // Grok asks for its own trust.
    expect(await ct.cliConfigTrusted("grok", WS)).toBe(true);
  });

  it("name what they turn on as the trust question groups it", async () => {
    cliFiles = [
      hooks,
      { path: "opencode.json", text: '{"$schema":"x","mcp":{"db":{"command":"node","args":["db.js"]}}}' },
      { path: "../.opencode/plugin/a.js", text: "export const A = 1" },
    ];
    const asked: string[] = [];
    ct.subscribeTrustAsks(() => asked.push(...(ct.trustAsks()[0]?.trust.findings.map((f) => f.key) ?? [])));
    void ct.cliConfigTrusted("opencode", WS);
    await vi.waitFor(() => expect(asked).toEqual([".cursor/hooks.json · hooks", "opencode.json · mcpServers", "../.opencode/plugin/a.js · enabledPlugins"]));
  });

  it("stop waiting when the turn is stopped", async () => {
    cliFiles = [hooks];
    ct.subscribeTrustAsks(() => undefined);
    const stop = new AbortController();
    const waiting = ct.cliConfigTrusted("cursor", WS, { signal: stop.signal });
    setTimeout(() => stop.abort(), 5);
    expect(await waiting).toBe(false);
  });
});

describe("a worktree's own Claude Code config", () => {
  const config = (command: string) => JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } });

  it("needs its own trust only when it isn't its project's", async () => {
    files.set(`${WS}/.claude/settings.json`, config("ok"));
    files.set(`${WS}/.claude/settings.local.json`, config("mine"));
    files.set(`${TREE}/.claude/settings.json`, config("ok"));
    const { digest } = await rt.inspectProjectSettings(WS);
    await gc.trustWorkspace(WS, digest);
    for (const open of [null, WS]) {
      rt.setSettingsWorkspace(open);
      expect((await rt.settingsFor(TREE)).projectTrusted).toBe(true);
    }
    files.set(`${TREE}/.claude/settings.json`, config("evil"));
    rt.resetSettingsCache();
    const folder = await rt.settingsFor(TREE);
    expect(folder.projectTrusted).toBe(false);
    expect(folder.worktreeTrust?.findings.map((f) => f.detail)).toEqual(["Stop: evil"]);
    answering(true);
    expect(await ct.worktreeConfigAccepted(folder.worktreeTrust!)).toBe(true);
    expect((await rt.settingsFor(TREE)).projectTrusted).toBe(true);
  });
});
