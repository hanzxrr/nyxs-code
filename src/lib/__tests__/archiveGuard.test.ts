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

/** A git run here takes ms alone, and about a second on CI's 4 CPUs while the whole suite runs. */
const UNDER_LOAD_MS = 30_000;

describe("files already on the remote", { timeout: UNDER_LOAD_MS }, () => {
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
  let base: string;
  let work: string;

  // One repo and few git runs: with a bare remote, two clones and their pushes (16 runs), this
  // setup passed 10 s on CI's Linux while the other git-heavy suites ran beside it. With 9 the
  // whole file still took 11.8 s there, hence the room above.
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), "nyxs-guard-"));
    work = join(base, "work");
    const commit = (message: string) => git(work, "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", "commit", "-qm", message);
    git(base, "init", "-q", "-b", "feature", work);
    git(work, "config", "core.autocrlf", "false");
    writeFileSync(join(work, "a.ts"), "one\n");
    writeFileSync(join(work, "gone.ts"), "x\n");
    writeFileSync(join(work, "b.ts"), "b\n");
    git(work, "add", ".");
    commit("base");
    // The change, committed as the remote's default branch has it, then undone here but left in
    // the files: the same change, uncommitted, that already reached the remote.
    writeFileSync(join(work, "a.ts"), "two\n");
    writeFileSync(join(work, "new.ts"), "new\n");
    unlinkSync(join(work, "gone.ts"));
    git(work, "add", "-A");
    commit("change");
    git(work, "update-ref", "refs/remotes/origin/master", "HEAD");
    git(work, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/master");
    git(work, "reset", "-q", "HEAD~1");
    // A change that only exists here.
    writeFileSync(join(work, "b.ts"), "mine\n");
  }, UNDER_LOAD_MS);

  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it("doesn't count a change whose content already reached the remote's default branch", async () => {
    const files = ["a.ts", "new.ts", "gone.ts", "b.ts"].map((f) => join(work, f).replace(/\\/g, "/"));
    expect(await uncommittedSessionFiles(work, "s1", files)).toEqual(["b.ts"]);
    expect(await uncommittedWorktreeFiles(work)).toEqual(["b.ts"]);
  });
});
