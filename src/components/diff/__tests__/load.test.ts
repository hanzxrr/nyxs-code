import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const gitRuns: string[][] = [];

// Real git in a temporary repo; only the bridge to Rust is replaced.
vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: { workspace: string; paths: string[]; withText: boolean }) => {
    if (cmd !== "agent_new_files") return null;
    return args.paths.map((p) => {
      const text = readFileSync(join(args.workspace, p), "utf8");
      const lines = text.split("\n").length - (text.endsWith("\n") || !text ? 1 : 0);
      return { lines, binary: false, ...(args.withText ? { text } : {}) };
    });
  }),
}));
vi.mock("@/lib/gitErrors", () => ({
  runGit: async (cwd: string, args: string[]) => {
    gitRuns.push(args);
    // A remote folder's git runs on its machine, in the folder its address names.
    cwd = cwd.replace(/^ssh:\/\/[^/]+\/(?=[a-z]:)/i, "").replace(/^ssh:\/\/[^/]+/, "");
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", code: r.status ?? 1, timed_out: false };
  },
}));

const { loadChanges } = await import("../load");
const { newFileLines, readNewFiles } = await import("@/lib/gitNewFiles");

let repo = "";
const git = (...args: string[]) => {
  const r = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
};

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "nyxs-diff-"));
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "core.autocrlf", "false");
  // Git's default, set here so a machine that turned it off doesn't hide the bug.
  git("config", "core.quotepath", "true");
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "docs", "guía.md"), "uno\n");
  writeFileSync(join(repo, "plain.txt"), "a\n");
  git("add", ".");
  git("commit", "-q", "-m", "init");
  writeFileSync(join(repo, "docs", "guía.md"), "uno\ndos\n");
  writeFileSync(join(repo, "plain.txt"), "a\nb\n");
  mkdirSync(join(repo, "notas"));
  writeFileSync(join(repo, "notas", "año.txt"), "hola\n");
});

afterAll(() => {
  if (repo) rmSync(repo, { recursive: true, force: true });
});

describe("loadChanges", () => {
  it("shows the diff of files with accents and ñ in their path", async () => {
    const files = await loadChanges(repo, false, "HEAD");
    const byPath = new Map(files.map((f) => [f.path, f]));
    const guide = byPath.get("docs/guía.md");
    expect(guide, [...byPath.keys()].join(", ")).toBeTruthy();
    expect(guide!.missing).toBe(false);
    expect(guide!.added).toBe(1);
    expect(guide!.hunks.flatMap((h) => h.rows).filter((r) => r.type === "add").map((r) => r.text)).toEqual(["dos"]);
    expect(byPath.get("plain.txt")?.hunks).toHaveLength(1);
    const added = byPath.get("notas/año.txt");
    expect(added?.added).toBe(1);
    expect(added?.missing).toBe(false);
    expect(added?.hunks).toEqual([
      { oldStart: 0, oldCount: 0, newStart: 1, newCount: 1, rows: [{ type: "add", text: "hola", newLn: 1 }] },
    ]);
  });

  it("doesn't start a git for each new file, except in a remote folder, with the same result", async () => {
    writeFileSync(join(repo, "notas", "b.txt"), "1\n2");
    writeFileSync(join(repo, "notas", "empty.txt"), "");
    const paths = ["notas/año.txt", "notas/b.txt", "notas/empty.txt"];
    gitRuns.length = 0;
    const here = await readNewFiles(repo, paths);
    expect(await newFileLines(repo, paths)).toBe(3);
    expect(gitRuns).toEqual([]);

    const remote = `ssh://box/${repo.replace(/\\/g, "/").replace(/^\//, "")}`;
    const there = await readNewFiles(remote, paths);
    expect(gitRuns).toHaveLength(3);
    expect(there.map((f) => f?.lines)).toEqual(here.map((f) => f?.lines));
    expect(there.map((f) => f?.text?.trimEnd())).toEqual(here.map((f) => f?.text?.trimEnd()));
    expect(await newFileLines(remote, paths)).toBe(3);
  });
});
