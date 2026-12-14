// What the Git bar shows, read in a few git runs, against the same read one question at a time:
// real git in temporary repositories.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DiffMode } from "@/lib/gitBase";

const runs: string[][] = [];
/** A new file's lines; a folder (a repository inside this one) has none. */
function linesOf(path: string): number {
  try {
    const text = readFileSync(path, "utf8");
    return text.split("\n").length - (text.endsWith("\n") || !text ? 1 : 0);
  } catch {
    return 0;
  }
}
vi.mock("@/lib/gitErrors", () => ({
  runGit: (cwd: string, args: string[]) =>
    new Promise((done) => {
      runs.push(args);
      const child = spawn("git", args, { cwd });
      const [out, err]: Buffer[][] = [[], []];
      child.stdout.on("data", (d: Buffer) => out.push(d));
      child.stderr.on("data", (d: Buffer) => err.push(d));
      child.on("close", (code) => done({ stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8"), code: code ?? 1, timed_out: false }));
    }),
}));
vi.mock("@/lib/ipc", () => ({
  invoke: async (_cmd: string, { workspace, args }: { workspace: string; args: string[] }) => {
    const { runGit } = await import("@/lib/gitErrors");
    const paths = (await runGit(workspace, args)).stdout.split("\0").filter(Boolean);
    return { files: paths.length, lines: paths.reduce((n, p) => n + linesOf(join(workspace, p)), 0), more: false };
  },
}));

const { runGit } = await import("@/lib/gitErrors");
const { DIFF_FLAGS, PLAIN_PATHS, resolveDiffBase } = await import("@/lib/gitBase");
const { loadGitState } = await import("@/lib/gitState");

/** How the bar read its state until 2026-12-13, one question per git run. */
async function before(cwd: string, mode: DiffMode) {
  const git = (_: string, args: string[]) => runGit(cwd, ["--no-optional-locks", ...args], 15_000);
  const head = await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
  let branch = head.stdout.trim();
  const hasHead = head.code === 0;
  if (!hasHead) {
    const sym = await git(cwd, ["symbolic-ref", "--short", "HEAD"]);
    if (sym.code !== 0) return null;
    branch = sym.stdout.trim();
  }
  const { base: diffBase, baseRef } = await resolveDiffBase(cwd, mode, hasHead);
  const remoteBase = baseRef?.startsWith("origin/") ? baseRef : null;
  const pushedCommit = async () => {
    const push = await git(cwd, ["rev-parse", "--verify", "--quiet", "@{push}"]);
    return push.code === 0 ? push : git(cwd, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`]);
  };
  const [numstat, pending, untracked, ahead, pushed] = await Promise.all([
    git(cwd, [...PLAIN_PATHS, "diff", "--numstat", ...DIFF_FLAGS, diffBase]),
    hasHead ? git(cwd, ["diff", "--quiet", "--ignore-cr-at-eol", "HEAD"]) : git(cwd, ["status", "--porcelain"]),
    git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]),
    remoteBase ? git(cwd, ["rev-list", "--count", `${remoteBase}..HEAD`]) : null,
    hasHead ? pushedCommit() : null,
  ]);
  const totals = { added: 0, removed: 0 };
  for (const line of numstat.stdout.split("\n")) {
    const [a, r] = line.split("\t");
    totals.added += Number(a) || 0;
    totals.removed += Number(r) || 0;
  }
  const newFiles = untracked.code === 0 ? untracked.stdout.split("\0").filter(Boolean) : [];
  totals.added += newFiles.reduce((n, p) => n + linesOf(join(cwd, p)), 0);
  return {
    branch,
    defaultBranch: baseRef ? baseRef.replace(/^origin\//, "") : null,
    added: totals.added,
    removed: totals.removed,
    dirty: newFiles.length > 0 || (hasHead ? pending.code === 1 : pending.code === 0 && pending.stdout.trim() !== ""),
    ahead: ahead?.code === 0 ? Number(ahead.stdout.trim()) || 0 : 0,
    pushed: pushed?.code === 0 ? pushed.stdout.trim() : "",
  };
}

let root = "";
const at = (...p: string[]) => join(root, ...p);
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync("git", ["-c", "protocol.file.allow=always", ...args], { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
const init = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "commit.gpgsign", "false");
  git(dir, "config", "core.autocrlf", "false");
  return dir;
};
const commit = (dir: string, name: string, text = `${name}\n`) => {
  writeFileSync(join(dir, name), text);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", name);
};
let n = 0;
/** A repository with a commit on main, pushed to its own `origin`. */
const cloned = () => {
  const bare = at(`origin${++n}.git`);
  spawnSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  const dir = init(at(`repo${n}`));
  commit(dir, "a.txt", "1\n2\n3\n");
  git(dir, "remote", "add", "origin", bare);
  git(dir, "push", "-q", "-u", "origin", "main");
  git(dir, "remote", "set-head", "origin", "main");
  return dir;
};

/** Both ways of reading it. What was remembered is used by the next call in the same folder. */
async function same(dir: string, modes: DiffMode[] = ["branch"]) {
  const [state] = await Promise.all(modes.map(async (mode) => {
    const [expected, got] = await Promise.all([before(dir, mode), loadGitState(dir, mode)]);
    expect(got, mode).toEqual(expected);
    return expected;
  }));
  return state!;
}
const BOTH: DiffMode[] = ["branch", "uncommitted"];

beforeAll(() => { root = mkdtempSync(join(tmpdir(), "nyxs-gitstate-")); });
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

describe.concurrent("loadGitState gives what one git run per question gave", () => {
  it("where there is no repository, no commit or no branch", { timeout: 120_000 }, async () => {
    mkdirSync(at("plain"));
    expect(await loadGitState(at("plain"), "branch")).toBeNull();
    expect(await before(at("plain"), "branch")).toBeNull();

    const empty = init(at("empty"));
    expect((await same(empty, BOTH)).dirty).toBe(false);
    writeFileSync(join(empty, "a.txt"), "1\n2\n");
    expect(await same(empty, BOTH)).toMatchObject({ branch: "main", added: 2, dirty: true });
    git(empty, "add", ".");
    await same(empty, BOTH);

    const detached = cloned();
    commit(detached, "b.txt");
    git(detached, "checkout", "-q", "--detach");
    expect(await same(detached, BOTH)).toMatchObject({ branch: "HEAD", ahead: 1 });
    // A branch with no commits in a repository that has some.
    git(detached, "checkout", "-q", "--orphan", "fresh");
    await same(detached, BOTH);
  });

  it("without a remote, also when a tag is called like the branch", { timeout: 120_000 }, async () => {
    const dir = init(at("local"));
    commit(dir, "a.txt");
    git(dir, "checkout", "-q", "-b", "work");
    commit(dir, "b.txt");
    expect(await same(dir)).toMatchObject({ defaultBranch: "main", added: 1, ahead: 0, pushed: "" });
    git(dir, "tag", "work");
    await same(dir);
    git(dir, "tag", "main");
    await same(dir);
    git(dir, "branch", "-D", "main");
    git(dir, "tag", "-d", "main");
    expect((await same(dir)).defaultBranch).toBeNull();
  });

  it("with a branch not pushed, pushed, pushed under another name and to a fork", { timeout: 120_000 }, async () => {
    const dir = cloned();
    git(dir, "checkout", "-q", "-b", "fix/año-nuevo");
    commit(dir, "b.txt");
    expect(await same(dir)).toMatchObject({ ahead: 1, pushed: "" });
    git(dir, "push", "-q", "origin", "HEAD");
    const first = git(dir, "rev-parse", "HEAD");
    expect((await same(dir)).pushed).toBe(first);
    commit(dir, "c.txt");
    expect(await same(dir)).toMatchObject({ ahead: 2, pushed: first });

    git(dir, "checkout", "-q", "-b", "mine");
    git(dir, "push", "-q", "-u", "origin", "mine:theirs");
    git(dir, "config", "push.default", "upstream");
    expect((await same(dir)).pushed).toBe(git(dir, "rev-parse", "HEAD"));

    spawnSync("git", ["init", "-q", "--bare", at("fork.git")]);
    git(dir, "remote", "add", "fork", at("fork.git"));
    git(dir, "checkout", "-q", "-b", "forked");
    git(dir, "config", "push.default", "current");
    git(dir, "config", "remote.pushDefault", "fork");
    git(dir, "push", "-q", "fork", "forked");
    expect((await same(dir)).pushed).toBe(git(dir, "rev-parse", "HEAD"));
    // Its remote branch is gone.
    git(dir, "update-ref", "-d", "refs/remotes/fork/forked");
    expect((await same(dir)).pushed).toBe("");
  });

  it("behind, ahead and apart from the default branch, whatever that one is", { timeout: 120_000 }, async () => {
    const dir = cloned();
    const other = at("other");
    git(root, "clone", "-q", git(dir, "remote", "get-url", "origin"), other);
    for (const [k, v] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git(other, "config", k, v);
    commit(other, "theirs.txt");
    git(other, "push", "-q");
    git(dir, "fetch", "-q");
    expect(await same(dir, BOTH)).toMatchObject({ ahead: 0, added: 0 });
    commit(dir, "ours.txt");
    expect(await same(dir, BOTH)).toMatchObject({ ahead: 1, added: 1 });

    git(other, "push", "-q", "origin", "main:develop");
    git(dir, "fetch", "-q");
    git(dir, "remote", "set-head", "origin", "develop");
    expect((await same(dir, BOTH)).defaultBranch).toBe("develop");
    // The remote's default branch was renamed, and what origin/HEAD says is gone.
    git(dir, "update-ref", "-d", "refs/remotes/origin/develop");
    await same(dir, BOTH);
    git(dir, "symbolic-ref", "-d", "refs/remotes/origin/HEAD");
    expect((await same(dir, BOTH)).defaultBranch).toBe("main");
    // A local branch called like the remote's.
    git(dir, "branch", "origin/main", "HEAD");
    await same(dir, BOTH);
    // Nothing in common with the default branch.
    git(dir, "branch", "-D", "origin/main");
    git(dir, "checkout", "-q", "--orphan", "apart");
    git(dir, "commit", "-q", "-m", "apart");
    await same(dir, BOTH);
  });

  it.each(["main", "work"])("with every kind of change in the files, on %s", { timeout: 120_000 }, async (branch) => {
    const sub = init(at(`module ${branch}`));
    commit(sub, "s.txt");
    const dir = cloned();
    mkdirSync(join(dir, "con espacios"));
    writeFileSync(join(dir, "eol.txt"), "a\nb\n");
    writeFileSync(join(dir, "con espacios", "año.txt"), "uno\ndos\n");
    writeFileSync(join(dir, "image.bin"), Buffer.from([0, 1, 2]));
    git(dir, "submodule", "add", "-q", sub, "module");
    commit(dir, "old.txt", "x\n".repeat(30));
    if (branch !== "main") {
      git(dir, "checkout", "-q", "-b", branch);
      commit(dir, "work.txt");
    }
    expect((await same(dir, BOTH)).dirty).toBe(false);
    writeFileSync(join(dir, "eol.txt"), "a\r\nb\r\n");
    expect((await same(dir, BOTH)).dirty, "line endings").toBe(false);
    writeFileSync(join(dir, "image.bin"), Buffer.from([0, 9]));
    expect((await same(dir, BOTH)).dirty, "binary").toBe(true);
    git(dir, "checkout", "-q", ".");
    // In the index for Windows, whose files have no such mode, and on disk for the others.
    git(dir, "update-index", "--chmod=+x", "eol.txt");
    chmodSync(join(dir, "eol.txt"), 0o755);
    expect((await same(dir, BOTH)).dirty, "mode").toBe(true);
    git(dir, "reset", "-q", "--hard");
    git(dir, "mv", "old.txt", "new.txt");
    appendFileSync(join(dir, "new.txt"), "y\n");
    writeFileSync(join(dir, "con espacios", "año.txt"), "uno\ntres\ncuatro\n");
    writeFileSync(join(dir, "con espacios", "nuevo ñ.txt"), "1\n2\n3");
    await same(dir, BOTH);
    git(dir, "reset", "-q", "--hard");
    git(dir, "clean", "-fdq");
    writeFileSync(join(dir, "module", "s.txt"), "changed inside\n");
    expect((await same(dir, BOTH)).dirty, "submodule").toBe(true);
    git(join(dir, "module"), "checkout", "-q", ".");
    writeFileSync(join(dir, "only new.txt"), "1\n");
    expect(await same(dir, BOTH)).toMatchObject({ dirty: true });
  });

  it("in a worktree and in a folder inside the repository", { timeout: 120_000 }, async () => {
    const dir = cloned();
    mkdirSync(join(dir, "inside"));
    commit(dir, "inside/b.txt");
    const tree = at("árbol de trabajo");
    git(dir, "worktree", "add", "-q", "-b", "tree", tree);
    commit(tree, "t.txt");
    writeFileSync(join(tree, "n.txt"), "1\n");
    writeFileSync(join(dir, "n.txt"), "1\n2\n");
    writeFileSync(join(dir, "inside", "m.txt"), "1\n");
    expect((await same(tree)).branch).toBe("tree");
    expect((await same(dir)).branch).toBe("main");
    await same(join(dir, "inside"));
  });

  it("right after something changed outside the app", { timeout: 120_000 }, async () => {
    const dir = cloned();
    git(dir, "checkout", "-q", "-b", "work");
    commit(dir, "b.txt");
    await same(dir);
    const elsewhere = [
      () => commit(dir, "c.txt"),
      () => git(dir, "commit", "-q", "--amend", "-m", "c, again"),
      () => git(dir, "push", "-q", "-u", "origin", "work"),
      () => git(dir, "reset", "-q", "--hard", "HEAD~1"),
      () => git(dir, "push", "-q", "-f"),
      () => { git(dir, "checkout", "-q", "main"); commit(dir, "d.txt"); git(dir, "push", "-q"); },
      () => git(dir, "checkout", "-q", "work"),
      () => git(dir, "rebase", "-q", "main"),
      () => git(dir, "branch", "-m", "renamed"),
      () => git(dir, "merge", "-q", "--no-ff", "-m", "m", "main"),
      () => git(dir, "pack-refs", "--all"),
      () => git(dir, "update-ref", "refs/remotes/origin/main", "main~1"),
      () => git(dir, "remote", "remove", "origin"),
    ];
    for (const [i, change] of elsewhere.entries()) {
      change();
      const [expected, got] = await Promise.all([before(dir, "branch"), loadGitState(dir, "branch")]);
      expect(got, `change ${i}`).toEqual(expected);
    }
  });
});

describe("the git runs of a refresh", () => {
  const count = async (dir: string, mode: DiffMode) => {
    await loadGitState(dir, mode);
    runs.length = 0;
    await loadGitState(dir, mode);
    expect(runs.every((r) => r[0] === "--no-optional-locks")).toBe(true);
    return runs.length;
  };

  it("are three, or four with commits of its own", { timeout: 120_000 }, async () => {
    const dir = cloned();
    expect(await count(dir, "branch")).toBe(3);
    git(dir, "checkout", "-q", "-b", "work");
    commit(dir, "b.txt");
    git(dir, "push", "-q", "-u", "origin", "work");
    expect(await count(dir, "branch")).toBe(4);
    expect(await count(dir, "uncommitted")).toBe(3);
    // Never more than one question per run took.
    const empty = init(at("no commits"));
    git(dir, "checkout", "-q", "--detach");
    for (const repo of [dir, empty, at("not one")]) {
      mkdirSync(repo, { recursive: true });
      const now = await count(repo, "branch");
      runs.length = 0;
      await before(repo, "branch");
      expect(now, repo).toBeLessThanOrEqual(runs.length);
    }
  });
});
