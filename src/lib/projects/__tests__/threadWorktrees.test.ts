import { describe, expect, it } from "vitest";
import { removeDeletedSessionsWorktrees } from "../threadWorktrees";

const wt = (path: string) => ({ path, branch: `Nyxs/${path}` });

describe("removing deleted sessions' worktrees", () => {
  it("removes each worktree once and keeps the ones git refuses", async () => {
    const calls: [string, string][] = [];
    const kept = await removeDeletedSessionsWorktrees(
      [
        { workspace: "C:\\p", worktree: wt("a") },
        { workspace: "C:\\p", worktree: wt("dirty") },
        { workspace: "C:\\p", worktree: wt("a") },
        { workspace: "C:\\p" },
        { worktree: wt("no-workspace") },
        { workspace: "C:\\p", worktree: wt("b") },
      ],
      async (ws, path) => {
        calls.push([ws, path]);
        if (path === "dirty") throw new Error("contains modified or untracked files");
      },
    );
    expect(calls).toEqual([["C:\\p", "a"], ["C:\\p", "dirty"], ["C:\\p", "b"]]);
    expect(kept).toEqual(["dirty"]);
  });

  it("keeps nothing when there is nothing to remove", async () => {
    expect(await removeDeletedSessionsWorktrees([{ workspace: "C:\\p" }], async () => { throw new Error("never called"); })).toEqual([]);
  });
});
