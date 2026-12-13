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
/** What Rust's capture keeps of a long output (`CaptureBuf` in shell/capture.rs): its first and
 *  last 256 KB, with a line saying how much was left out. */
function capped(out: Buffer): string {
  const keep = 256 * 1024;
  if (out.length <= 2 * keep) return out.toString("utf8");
  const omitted = out.length - 2 * keep;
  return `${out.subarray(0, keep).toString("utf8")}\n… [${omitted} bytes de salida omitidos] …\n${out.subarray(out.length - keep).toString("utf8")}`;
}

vi.mock("@/lib/gitErrors", () => ({
  runGit: async (cwd: string, args: string[]) => {
    gitRuns.push(args);
    // A remote folder's git runs on its machine, in the folder its address names.
    cwd = cwd.replace(/^ssh:\/\/[^/]+\/(?=[a-z]:)/i, "").replace(/^ssh:\/\/[^/]+/, "");
    const r = spawnSync("git", args, { cwd, maxBuffer: 1 << 30 });
    return { stdout: capped(r.stdout ?? Buffer.alloc(0)), stderr: r.stderr?.toString("utf8") ?? "", code: r.status ?? 1, timed_out: false };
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

describe("loadChanges with a diff bigger than what a git run returns", () => {
  let big = "";
  const run = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: big, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  };
  const lines = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `"${tag}-${String(i).padStart(6, "0")}": "${"v".repeat(24)}",`).join("\n") + "\n";
  const tracked = ["a/big1.json", "b/1.txt", "b/2.txt", "b/3.txt", "b/old.ts", "c/huge.json", "d/1.txt", "e/big2.json"];

  beforeAll(() => {
    big = mkdtempSync(join(tmpdir(), "nyxs-bigdiff-"));
    run("init", "-q");
    run("config", "user.name", "Test");
    run("config", "user.email", "test@example.com");
    run("config", "core.autocrlf", "false");
    for (const dir of ["a", "b", "c", "d", "e"]) mkdirSync(join(big, dir));
    for (const path of tracked) writeFileSync(join(big, path), path === "b/old.ts" ? lines(40, "old") : "start\n");
    run("add", ".");
    run("commit", "-q", "-m", "init");
    // About 400 KB of patch each: one fits in a git run, two don't.
    writeFileSync(join(big, "a/big1.json"), `start\n${lines(9000, "one")}`);
    writeFileSync(join(big, "e/big2.json"), `start\n${lines(9000, "two")}`);
    // About 2 MB: too big for any run.
    writeFileSync(join(big, "c/huge.json"), `start\n${lines(45000, "huge")}`);
    for (const path of ["b/1.txt", "b/2.txt", "b/3.txt", "d/1.txt"]) writeFileSync(join(big, path), `start\n${path} changed\n`);
    // A rename with one line changed: its patch is that line, not the whole file as new.
    rmSync(join(big, "b/old.ts"));
    writeFileSync(join(big, "b/renamed.ts"), lines(40, "old").replace('"old-000003"', '"new-000003"'));
    run("add", "-A");
  });

  afterAll(() => {
    if (big) rmSync(big, { recursive: true, force: true });
  });

  it("shows each file's patch, and calls too big only the file whose own patch is", async () => {
    gitRuns.length = 0;
    const files = await loadChanges(big, false, "HEAD");
    const byPath = new Map(files.map((f) => [f.path, f]));
    const added = (path: string) => byPath.get(path)?.hunks.flatMap((h) => h.rows).filter((r) => r.type === "add").length;
    for (const path of ["b/1.txt", "b/2.txt", "b/3.txt", "d/1.txt"]) {
      expect(byPath.get(path)?.missing, path).toBe(false);
      expect(added(path), path).toBe(1);
    }
    expect(byPath.get("a/big1.json")?.missing).toBe(false);
    expect(added("a/big1.json")).toBe(9000);
    expect(byPath.get("e/big2.json")?.missing).toBe(false);
    expect(added("e/big2.json")).toBe(9000);
    expect(byPath.get("b/renamed.ts")?.missing).toBe(false);
    expect(added("b/renamed.ts")).toBe(1);
    expect(byPath.get("c/huge.json")?.missing).toBe(true);
    expect(byPath.get("c/huge.json")?.hunks).toEqual([]);
    // The two reads of the view, then a few more for what was cut: not one per file.
    expect(gitRuns.length).toBeLessThanOrEqual(8);
  });
});
