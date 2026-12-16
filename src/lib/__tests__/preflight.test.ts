// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

/** Every subscription preflight holds, by folder, with the callback the watcher would call. */
type Change = { paths: string[] | null };
const subs = vi.hoisted(() => new Map<string, { cb: (change?: Change) => void; off: () => void }>());
vi.mock("../fsWatch", () => ({
  subscribeSourceChange: (workspace: string, cb: (change?: Change) => void) => {
    const off = vi.fn(() => subs.delete(workspace));
    subs.set(workspace, { cb, off });
    return off;
  },
  subscribeGitChange: () => () => {},
  changeMayTouch: (change: Change | undefined, test: (p: string) => boolean) => !change?.paths || change.paths.some(test),
}));
const loadProjectMemory = vi.hoisted(() => vi.fn(async (workspace: string) => `memory of ${workspace}`));
vi.mock("../skills", () => ({
  loadSkills: async () => [],
  loadProjectMemory,
  loadProjectMemoryBundle: async () => ({ text: "", files: [] }),
  loadClaudeMemory: async () => "",
}));
vi.mock("../agentFiles", () => ({ loadAgentFiles: async () => [] }));
vi.mock("../plugins/pluginLoader", () => ({ loadPluginComponents: async () => null }));
vi.mock("../gitErrors", () => ({ runGit: vi.fn(), classifyGitFailure: vi.fn(), untrustedRepoContext: vi.fn() }));
vi.mock("../recovery", () => ({ staleBranchFinding: () => null, formatRecoveryHint: () => "" }));

(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
const { cachedNyxsMemory, isProjectConfigPath } = await import("../preflight");

describe("preflight cache invalidation", () => {
  it("keeps watching the project on screen while a chat in the background asks for another", async () => {
    await cachedNyxsMemory("D:/app");
    await cachedNyxsMemory("E:/other");
    expect([...subs.keys()]).toEqual(["D:/app", "E:/other"]);

    // A change in the first project still drops its cache.
    await cachedNyxsMemory("D:/app");
    expect(loadProjectMemory).toHaveBeenCalledTimes(2);
    subs.get("D:/app")!.cb();
    await cachedNyxsMemory("D:/app");
    expect(loadProjectMemory).toHaveBeenCalledTimes(3);
  });

  it("stops watching the oldest projects, and forgets what it cached for them", async () => {
    for (const ws of ["F:/a", "F:/b", "F:/c", "F:/d"]) await cachedNyxsMemory(ws);
    // D:/app was used last of the first two, so E:/other goes first.
    expect(subs.has("E:/other")).toBe(false);
    expect(subs.size).toBe(4);
    const before = loadProjectMemory.mock.calls.length;
    await cachedNyxsMemory("E:/other");
    expect(loadProjectMemory.mock.calls.length).toBe(before + 1);
  });
});

describe("what drops the project's skills, agents and instructions", () => {
  it("is a change to them, not to the project's code", async () => {
    await cachedNyxsMemory("G:/p");
    const calls = () => loadProjectMemory.mock.calls.filter((c) => c[0] === "G:/p").length;
    subs.get("G:/p")!.cb({ paths: ["G:/p/src/app.ts", "G:/p/README.md"] });
    await cachedNyxsMemory("G:/p");
    expect(calls()).toBe(1);
    subs.get("G:/p")!.cb({ paths: ["G:/p/NYXS.md"] });
    await cachedNyxsMemory("G:/p");
    expect(calls()).toBe(2);
  });

  it("knows their paths", () => {
    for (const p of ["G:/p/NYXS.md", "G:/p/CLAUDE.md", "G:/p/AGENTS.md", "G:/p/NYXS.local.md", "G:/p/.nyxs/skills/x/SKILL.md", "G:/p/.claude/agents/a.md", "G:/p/.nyxs/rules/r.md"]) {
      expect(isProjectConfigPath(p)).toBe(true);
    }
    for (const p of ["G:/p/src/app.ts", "G:/p/docs/NYXS.mdx", "G:/p/my.nyxs/x"]) expect(isProjectConfigPath(p)).toBe(false);
  });
});
