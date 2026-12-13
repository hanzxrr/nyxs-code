// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const rust = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], answer: null as unknown }));
vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    rust.calls.push([cmd, args]);
    return rust.answer;
  },
}));
const settings = vi.hoisted(() => ({ merged: {} as Record<string, unknown> }));
vi.mock("@/lib/settingsRuntime", async (real) => ({
  ...(await real<object>()),
  settingsFor: async () => settings,
  settingsSnapshotFor: () => settings,
}));

import { antigravityDenyRules, deniedByRules, grokDenyArgs, hasCommandRules } from "../agentRules";
import { codexHookArgs, codexHookReady } from "../codexHook";
import { commandLetThrough, permitCommand, takeCommandRefusal } from "../commandPermits";
import { checkPermission, parseRuleString } from "../permissions";

const deny = (...rules: string[]) => (settings.merged = { permissions: { deny: rules } });

beforeEach(() => {
  rust.calls = [];
  rust.answer = null;
  settings.merged = {};
  localStorage.clear();
});

describe("deny rules for the agents that run their own tools", () => {
  it("asks Rust about a command, whichever tool runs it", async () => {
    rust.answer = "Not run";
    for (const tool of ["Bash", "PowerShell", "Monitor"]) expect(await deniedByRules(tool, { command: "curl x" }, "E:\\ws", "E:\\ws\\sub")).toBe("Not run");
    expect(rust.calls[0]).toEqual(["agent_command_denied", { command: "curl x", workspace: "E:\\ws", cwd: "E:\\ws\\sub" }]);
  });

  it("holds reads and edits to the file rules, however the path is written", async () => {
    deny("Read(.env)", "Edit(src/legacy/**)", "Bash(curl:*)");
    expect(await deniedByRules("Read", { file_path: "E:\\ws\\.env" }, "E:\\ws")).toContain(".env");
    expect(await deniedByRules("Edit", { file_path: "e:/ws/src/legacy/a.ts" }, "E:\\ws")).toContain("src/legacy/a.ts");
    expect(await deniedByRules("NotebookEdit", { notebook_path: "E:\\ws\\src\\legacy\\n.ipynb" }, "E:\\ws")).not.toBeNull();
    expect(await deniedByRules("Edit", { file_path: "E:\\ws\\src\\a.ts" }, "E:\\ws")).toBeNull();
    expect(await deniedByRules("Read", { file_path: "E:\\ws\\README.md" }, "E:\\ws")).toBeNull();
  });

  it("gives Grok the rules it can read and leaves out one that would keep it from starting", () => {
    deny("Bash(curl:*)", "Bash(curl", "Read(.env)", "mcp__x", "*");
    expect(grokDenyArgs("E:\\ws")).toEqual(["--deny", "Bash(curl:*)", "--deny", "Read(.env)"]);
  });

  it("writes them as Antigravity's", () => {
    deny("Bash(git push:*)", "Bash(npm run x*)", "Bash", "Read(.env)", "Write(dist/**)");
    expect(antigravityDenyRules("E:\\ws")).toEqual(["command(git push)", "command(regex:npm run x.*)", "command(*)", "read_file(.env)", "write_file(dist/**)"]);
  });

  it("starts Codex's check only when a rule is about commands", () => {
    deny("Read(.env)");
    expect(hasCommandRules("E:\\ws")).toBe(false);
    deny("Bash(curl:*)");
    expect(hasCommandRules("E:\\ws")).toBe(true);
    deny("*");
    expect(hasCommandRules("E:\\ws")).toBe(true);
  });

  it("trusts its own hook for the run once Codex tells its fingerprint, and no other hook", () => {
    const line = '& "C:\\Nyxs\\app.exe" --nyxs-command-check "E:\\ws"';
    expect(codexHookArgs(line)).toHaveLength(2);
    const listed = (trustStatus: string) => ({
      data: [{ hooks: [{ source: "project", command: line, key: "theirs", currentHash: "x", trustStatus: "untrusted" }, { source: "sessionFlags", command: line, key: "ours", currentHash: "sha256:1", trustStatus }] }],
    });
    expect(codexHookReady(line, listed("untrusted"))).toBe("again");
    expect(codexHookArgs(line)[3]).toBe('hooks.state={"ours"={trusted_hash="sha256:1"}}');
    expect(codexHookReady(line, listed("trusted"))).toBe("yes");
    // Told and still not trusted: no endless restarts.
    expect(codexHookReady(line, listed("untrusted"))).toBe("no");
    expect(codexHookReady(line, null)).toBe("no");
  });
});

describe("a command's permit", () => {
  beforeEach(() => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    return () => {
      delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    };
  });

  it("says what lets the command through: the mode or the rule", () => {
    const rules = [parseRuleString("Bash(npm run:*)", "allow")];
    const call = { command: "npm run build" };
    expect(commandLetThrough("Bash", call, "ask", rules)).toEqual({ by: "rule", rule: "Bash(npm run:*)" });
    expect(commandLetThrough("PowerShell", call, "ask", rules)).toEqual({ by: "rule", rule: "Bash(npm run:*)" });
    expect(commandLetThrough("Bash", call, "skip", rules)).toEqual({ by: "mode", mode: "skip" });
    expect(commandLetThrough("Bash", { command: "ls" }, "auto", rules)).toEqual({ by: "mode", mode: "auto" });
  });

  it("asks the user when Rust wouldn't let it through, or doesn't answer", async () => {
    const ask = () => permitCommand("Bash", { command: "rm -rf x" }, "E:\\ws", { by: "mode", mode: "auto" });
    rust.answer = { answer: "ask" };
    expect(await ask()).toBe("ask");
    rust.answer = null;
    expect(await ask()).toBe("ask");
    rust.answer = { answer: "granted" };
    expect(await ask()).toBe("granted");
    rust.calls = [];
    expect(await permitCommand("Edit", { file_path: "a" }, "E:\\ws", { by: "user" })).toBe("granted");
    expect(rust.calls).toEqual([]);
  });

  it("keeps why a rule refused it, for the model to be told once", async () => {
    rust.answer = { answer: "denied", message: "Not run: deny rule" };
    expect(await permitCommand("Bash", { command: "curl x" }, null, { by: "user" })).toBe("denied");
    expect(takeCommandRefusal("Bash", { command: "curl x" })).toBe("Not run: deny rule");
    expect(takeCommandRefusal("Bash", { command: "curl x" })).toBeNull();
  });
});

it("judges Claude Code's PowerShell and Monitor commands as Bash's", () => {
  const rules = [parseRuleString("Bash(curl:*)", "deny")];
  for (const tool of ["PowerShell", "Monitor"]) {
    expect(checkPermission(tool, { command: "Remove-Item x -Recurse" }, "auto", [])).toBe("ask");
    expect(checkPermission(tool, { command: "npm test" }, "auto", [])).toBe("allow");
    expect(checkPermission(tool, { command: "curl x" }, "skip", rules)).toBe("deny");
  }
});
