import { describe, expect, it, vi } from "vitest";
import { checkGate, type PermissionGate } from "@/tools/gate";
import { withWorktreeScope, worktreeRefusal, writesMainCopy, type WorktreeScope } from "@/lib/worktreeScope";

const MAIN = "C:\\work\\app";
const TREE = "C:\\Users\\me\\.nyxs\\worktree\\app\\session-calm-heron";
const made: WorktreeScope = { main: MAIN, worktree: TREE, pending: false };

describe("a session's worktree", () => {
  it("refuses writes to the main copy and says where they go instead", () => {
    const why = worktreeRefusal("Edit", { file_path: "C:/work/app/src/a.ts" }, made, MAIN);
    expect(why).toContain(`${TREE}\\src\\a.ts`);
    expect(worktreeRefusal("Write", { file_path: "src/a.ts" }, made, TREE)).toBeNull();
    expect(worktreeRefusal("Write", { file_path: `${TREE}\\src\\a.ts` }, made, MAIN)).toBeNull();
    // Reading and writing elsewhere aren't its business.
    expect(worktreeRefusal("Read", { file_path: "C:/work/app/src/a.ts" }, made, MAIN)).toBeNull();
    expect(worktreeRefusal("Write", { file_path: "C:/other/x.ts" }, made, MAIN)).toBeNull();
  });

  it("refuses commands that may write in the main copy, not ones that only read", () => {
    expect(writesMainCopy("Bash", { command: "npm install" }, made, MAIN)).toBe(true);
    expect(writesMainCopy("Bash", { command: "git status" }, made, MAIN)).toBe(false);
    expect(writesMainCopy("Bash", { command: "npm install", cwd: TREE }, made, MAIN)).toBe(false);
    expect(worktreeRefusal("Bash", { command: "npm install" }, made, MAIN)).toContain(`"cwd": "${TREE}"`);
  });

  it("keeps a worktree Settings put inside the project apart from the main copy", () => {
    const inside: WorktreeScope = { main: MAIN, worktree: `${MAIN}\\.worktrees\\s1`, pending: false };
    expect(writesMainCopy("Write", { file_path: "C:/work/app/.worktrees/s1/a.ts" }, inside, MAIN)).toBe(false);
    expect(writesMainCopy("Write", { file_path: "C:/work/app/a.ts" }, inside, MAIN)).toBe(true);
  });

  it("makes a pending worktree on the first write, then refuses that write with the new place", async () => {
    let scope: WorktreeScope = { ...made, pending: true };
    const create = vi.fn(async () => (scope = made));
    const inner = vi.fn(async () => true) as unknown as PermissionGate;
    const gate = withWorktreeScope(inner, { scope: () => scope, create, turnDir: MAIN });

    expect(await checkGate(gate, "Read", { file_path: "src/a.ts" })).toBeNull();
    expect(await checkGate(gate, "Bash", { command: "ls" })).toBeNull();
    expect(create).not.toHaveBeenCalled();

    const refused = await checkGate(gate, "Edit", { file_path: "src/a.ts" });
    expect(create).toHaveBeenCalledTimes(1);
    expect(refused).toContain(`${TREE}\\src\\a.ts`);
    expect(await checkGate(gate, "Edit", { file_path: `${TREE}\\src\\a.ts` })).toBeNull();
  });

  it("says so when the worktree couldn't be made, and changes nothing", async () => {
    const gate = withWorktreeScope((async () => true) as PermissionGate, {
      scope: () => ({ ...made, pending: true }),
      create: async () => {
        throw new Error("git isn't installed");
      },
      turnDir: MAIN,
    });
    expect(await checkGate(gate, "Write", { file_path: "a.ts" })).toContain("git isn't installed");
  });
});
