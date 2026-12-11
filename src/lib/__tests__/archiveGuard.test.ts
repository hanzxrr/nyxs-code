import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// git itself, as the app runs it through the agent_git command.
vi.mock("@/lib/gitErrors", () => ({
  runGit: async (cwd: string, args: string[]) => {
    try {
      return { code: 0, stdout: execFileSync("git", args, { cwd, encoding: "utf8" }), stderr: "" };
    } catch (e) {
      const err = e as { status?: number; stdout?: string; stderr?: string };
      return { code: err.status ?? 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
    }
  },
}));
vi.mock("@/lib/sessionStorage", () => ({ sessionTrackedFiles: async () => [] }));

const { parseLsTreeZ, parsePorcelainZ, uncommittedSessionFiles, uncommittedWorktreeFiles } = await import("@/lib/archiveGuard");

describe("parsePorcelainZ", () => {
  it("reads modified, added, untracked and renamed files", () => {
    const out = " M src/a.ts\0A  src/new.ts\0?? notes.md\0R  src/b2.ts\0src/b.ts\0";
    expect(parsePorcelainZ(out)).toEqual(["src/a.ts", "src/new.ts", "notes.md", "src/b2.ts"]);
  });

  it("keeps names with spaces and returns nothing for a clean tree", () => {
    expect(parsePorcelainZ(" M docs/my notes.md\0")).toEqual(["docs/my notes.md"]);
    expect(parsePorcelainZ("")).toEqual([]);
  });
});

describe("parseLsTreeZ", () => {
  it("maps each blob's path to its hash", () => {
    const out = ["100644 blob aaa\tsrc/a.ts", "100644 blob bbb\tdocs/my notes.md", "040000 tree ccc\tsrc", ""].join("\u0000");
    expect([...parseLsTreeZ(out)]).toEqual([["src/a.ts", "aaa"], ["docs/my notes.md", "bbb"]]);
  });
});

describe("files already on the remote", () => {
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
  let base: string;
  let work: string;

  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), "nyxs-guard-"));
    const remote = join(base, "remote.git");
    const other = join(base, "other");
    work = join(base, "work");
    git(base, "init", "-q", "--bare", "-b", "master", remote);
    git(base, "clone", "-q", remote, other);
    for (const dir of [other]) {
      git(dir, "config", "user.email", "t@t");
      git(dir, "config", "user.name", "t");
      git(dir, "config", "core.autocrlf", "false");
    }
    writeFileSync(join(other, "a.ts"), "one\n");
    writeFileSync(join(other, "gone.ts"), "x\n");
    writeFileSync(join(other, "b.ts"), "b\n");
    git(other, "add", ".");
    git(other, "commit", "-qm", "base");
    git(other, "push", "-q", "origin", "master");
    git(base, "clone", "-q", remote, work);
    git(work, "config", "core.autocrlf", "false");
    git(work, "checkout", "-qb", "feature");
    // The same change made here, left uncommitted, and pushed to master from the other folder.
    for (const dir of [other, work]) {
      writeFileSync(join(dir, "a.ts"), "two\n");
      writeFileSync(join(dir, "new.ts"), "new\n");
      unlinkSync(join(dir, "gone.ts"));
    }
    git(other, "add", "-A");
    git(other, "commit", "-qm", "change");
    git(other, "push", "-q", "origin", "master");
    git(work, "fetch", "-q");
    // A change that only exists here.
    writeFileSync(join(work, "b.ts"), "mine\n");
  });

  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it("doesn't count a change whose content already reached the remote's default branch", async () => {
    const files = ["a.ts", "new.ts", "gone.ts", "b.ts"].map((f) => join(work, f).replace(/\\/g, "/"));
    expect(await uncommittedSessionFiles(work, "s1", files)).toEqual(["b.ts"]);
    expect(await uncommittedWorktreeFiles(work)).toEqual(["b.ts"]);
  });
});
