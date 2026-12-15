import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const gitRuns: string[][] = [];

/** A git run that doesn't block the others, as Rust's: the diff's list and patch run together. */
function gitRun(cwd: string, args: string[]): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  gitRuns.push(args);
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => err.push(b));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString("utf8"), code: code ?? 1 }));
  });
}

/** What `git_patch.rs` gives of a diff: all of it but the files whose part is over 768 KB. */
async function patchOf(cwd: string, args: string[]): Promise<string> {
  return (await gitRun(cwd, args)).stdout
    .toString("utf8")
    .split(/^(?=diff --git )/m)
    .filter((part) => Buffer.byteLength(part) <= 768 * 1024)
    .join("");
}

/** The longest list of files Rust gives whole, 8 MB there. */
let maxList = Infinity;
async function listOf(cwd: string, args: string[]): Promise<{ text: string; cut: boolean; totals?: { added: number; removed: number } }> {
  const out = (await gitRun(cwd, args)).stdout.toString("utf8");
  // Rust sums a numstat's lines as it reads them, also those it doesn't keep.
  const totals = !args.includes("--numstat")
    ? undefined
    : out.split("\n").reduce(
        (t, line) => {
          const [a, r, path] = line.split("\t");
          return path === undefined ? t : { added: t.added + (Number(a) || 0), removed: t.removed + (Number(r) || 0) };
        },
        { added: 0, removed: 0 },
      );
  if (out.length <= maxList) return { text: out, cut: false, totals };
  const kept = out.slice(0, maxList);
  return { text: kept.slice(0, Math.max(kept.lastIndexOf("\n"), kept.lastIndexOf("\0")) + 1), cut: true, totals };
}

// Real git in a temporary repo; only the bridge to Rust is replaced.
vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: { workspace: string; path: string; paths: string[]; texts: number; cwd: string; args: string[] }) => {
    if (cmd === "agent_git_patch") return patchOf(args.cwd, args.args);
    if (cmd === "agent_git_list") return listOf(args.cwd, args.args);
    if (cmd === "agent_new_file_text") return readFileSync(join(args.workspace, args.path), "utf8");
    const read = (p: string, withText: boolean) => {
      const bytes = readFileSync(join(args.workspace, p));
      const [text, long] = [bytes.toString("utf8"), bytes.length > 512 * 1024];
      const lines = text.split("\n").length - (text.endsWith("\n") || !text ? 1 : 0);
      return { lines, binary: false, long, stamp: String(bytes.length), ...(withText && !long ? { text } : {}) };
    };
    if (cmd === "agent_new_files") return { files: args.paths.map((p, i) => read(p, i < args.texts)), more: false };
    if (cmd !== "agent_new_lines") return null;
    const paths = (await listOf(args.workspace, args.args)).text.split("\0").filter(Boolean);
    return { files: paths.length, lines: paths.reduce((n, p) => n + read(p, false).lines, 0), more: false };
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
    // A remote folder's git runs on its machine, in the folder its address names.
    cwd = cwd.replace(/^ssh:\/\/[^/]+\/(?=[a-z]:)/i, "").replace(/^ssh:\/\/[^/]+/, "");
    const r = await gitRun(cwd, args);
    return { stdout: capped(r.stdout), stderr: r.stderr, code: r.code, timed_out: false };
  },
}));

const { loadChanges } = await import("../load");
const { countNewFiles, readNewFiles } = await import("@/lib/gitNewFiles");
const { EMPTY_TREE } = await import("@/lib/gitBase");

/** The same folder as a remote one, whose diff is read through the cut output of `agent_git`. */
const asRemote = (dir: string) => `ssh://box/${dir.replace(/\\/g, "/").replace(/^\//, "")}`;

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
    const files = (await loadChanges(repo, false, "HEAD")).files;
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
    expect(gitRuns).toEqual([]);
    expect(await countNewFiles(repo, 5000)).toMatchObject({ files: 3, lines: 3 });
    expect(gitRuns).toHaveLength(1);
    gitRuns.length = 0;

    const remote = asRemote(repo);
    const there = await readNewFiles(remote, paths);
    expect(gitRuns).toHaveLength(3);
    expect(there.map((f) => f?.lines)).toEqual(here.map((f) => f?.lines));
    expect(there.map((f) => f?.text?.trimEnd())).toEqual(here.map((f) => f?.text?.trimEnd()));
    expect(await countNewFiles(remote, 5000)).toEqual({ files: 3, lines: 3 });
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

  it.each(["here", "in a remote folder"])("shows each file's patch, and calls too big only the file whose own patch is, %s", async (where) => {
    const remote = where !== "here";
    gitRuns.length = 0;
    const files = (await loadChanges(remote ? asRemote(big) : big, false, "HEAD")).files;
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
    // The new files and the two reads of the view; in a remote folder, then a few more for what
    // was cut: not one per file.
    if (remote) expect(gitRuns.length).toBeLessThanOrEqual(8);
    else expect(gitRuns).toHaveLength(3);
  });
});

describe("loadChanges with many new files", { timeout: 60_000 }, () => {
  let dir = "";
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it.each([50, 51, 500])("counts and shows every one of %i, and calls too large only the one that is", async (count) => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "nyxs-newfiles-"));
    spawnSync("git", ["init", "-q"], { cwd: dir });
    mkdirSync(join(dir, "carpeta nueva", "ñ"), { recursive: true });
    for (let i = 1; i < count; i++) writeFileSync(join(dir, "carpeta nueva", i % 2 ? "ñ" : ".", `${String(i).padStart(3, "0")}.txt`), `${i}\n2`);
    writeFileSync(join(dir, "zz long.txt"), "a line of it\n".repeat(50_000));
    const { files } = await loadChanges(dir, false, EMPTY_TREE);
    expect(files).toHaveLength(count);
    expect(files.filter((f) => f.missing).map((f) => f.path)).toEqual(["zz long.txt"]);
    expect(files.filter((f) => f.later !== undefined)).toHaveLength(Math.max(0, count - 51));
    expect(files.filter((f) => f.hunks.length)).toHaveLength(Math.min(50, count - 1));
    // The same number in the Git bar.
    const total = 50_000 + (count - 1) * 2;
    expect(files.reduce((n, f) => n + f.added, 0)).toBe(total);
    expect(await countNewFiles(dir, 5000)).toMatchObject({ files: count, lines: total });
  });
});

describe("loadChanges with thousands of files", { timeout: 60_000 }, () => {
  let many = "";
  const count = 6000;
  const path = (i: number) => `a folder with quite a long name ${i % 50}/and one more inside it/file number ${i}.txt`;
  beforeAll(() => {
    many = mkdtempSync(join(tmpdir(), "nyxs-manyfiles-"));
    const run = (...args: string[]) => {
      const r = spawnSync("git", args, { cwd: many, encoding: "utf8" });
      if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    };
    run("init", "-q");
    // Written straight into the index: the files themselves are gone, so each is a deleted one.
    const blob = spawnSync("git", ["hash-object", "-w", "--stdin"], { cwd: many, input: "1\n2\n", encoding: "utf8" }).stdout.trim();
    const index = Array.from({ length: count }, (_, i) => `100644 ${blob}\t${path(i)}\n`).join("");
    spawnSync("git", ["update-index", "--index-info"], { cwd: many, input: index });
    run("-c", "user.name=T", "-c", "user.email=t@e.c", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "init");
    // Packed, as a cloned repo's are: git opens a loose object's file again for each file that
    // uses it, and 6000 opens of the same one took 14 s per diff on Windows.
    run("repack", "-adq");
    writeFileSync(join(many, "new.txt"), "1\n2\n3\n");
  });
  afterAll(() => {
    maxList = Infinity;
    if (many) rmSync(many, { recursive: true, force: true });
  });

  it("lists them all", async () => {
    const { files, totals } = await loadChanges(many, false, "HEAD");
    expect(files).toHaveLength(count + 1);
    expect(files.every((f) => !f.missing)).toBe(true);
    expect(totals).toBeUndefined();
  });

  it("keeps the count right, and the names whole, past what it can list", async () => {
    maxList = 100_000;
    gitRuns.length = 0;
    const { files, totals } = await loadChanges(many, false, "HEAD");
    // The list counted them all: no other diff of every file to sum them.
    expect(gitRuns.filter((args) => args.includes("--shortstat"))).toEqual([]);
    expect(files.length).toBeGreaterThan(500);
    expect(files.length).toBeLessThan(count);
    const all = new Set(Array.from({ length: count }, (_, i) => path(i)));
    expect(files.filter((f) => !all.has(f.path)).map((f) => f.path)).toEqual(["new.txt"]);
    expect(totals).toEqual({ added: 3, removed: count * 2 });
  });
});

describe("loadChanges here and in a remote folder", () => {
  let dir = "";
  const run = (cwd: string, ...args: string[]) => {
    const r = spawnSync("git", ["-c", "protocol.file.allow=always", ...args], { cwd, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  };
  const init = (cwd: string) => {
    mkdirSync(cwd, { recursive: true });
    run(cwd, "init", "-q", "-b", "main");
    run(cwd, "config", "user.name", "Test");
    run(cwd, "config", "user.email", "test@example.com");
    run(cwd, "config", "core.autocrlf", "false");
    run(cwd, "config", "core.quotepath", "true");
  };
  const put = (path: string, text: string | Buffer) => {
    mkdirSync(join(dir, "work", path, ".."), { recursive: true });
    writeFileSync(join(dir, "work", path), text);
  };
  const body = (tag: string) => Array.from({ length: 30 }, (_, i) => `${tag} ${i}\n`).join("");

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "nyxs-samediff-"));
    const sub = join(dir, "sub");
    init(sub);
    run(sub, "commit", "-q", "--allow-empty", "-m", "one");
    const work = join(dir, "work");
    init(work);
    put("changed.txt", body("line"));
    put("con espacios/año nuevo.txt", body("ñ"));
    put("crlf.txt", "a\r\nb\r\nc\r\n");
    put("to crlf.txt", "a\nb\n");
    put("spaces.txt", "a b\nc\n");
    put("gone.txt", body("gone"));
    put("empty gone.txt", "");
    put("old name.txt", body("renamed"));
    put("src/deep/moved.ts", body("moved"));
    put("src/edited.ts", body("edited"));
    put("image.bin", Buffer.from([0, 1, 2, 3]));
    put("latin1.txt", Buffer.from("caf\xe9\n", "latin1"));
    put("open.txt", "no newline");
    put("looks like a patch.txt", "diff --git a/x b/x\n@@ -1 +1 @@\nBinary files differ\n");
    run(work, "submodule", "add", "-q", sub, "module");
    run(work, "add", "-A");
    run(work, "commit", "-q", "-m", "init");

    put("changed.txt", body("line").replace("line 3\n", "new 3\n").replace("line 20\n", ""));
    put("con espacios/año nuevo.txt", `${body("ñ")}ü\n`);
    put("crlf.txt", "a\r\nB\r\nc\r\n");
    put("to crlf.txt", "a\r\nb\r\n");
    put("spaces.txt", "a  b\nc\n");
    for (const path of ["gone.txt", "empty gone.txt", "old name.txt", "src/deep/moved.ts", "src/edited.ts"]) rmSync(join(work, path));
    put("new name.txt", body("renamed"));
    put("src/other/moved.ts", body("moved"));
    put("src/edited again.ts", body("edited").replace("edited 5\n", "changed 5\n"));
    put("image.bin", Buffer.from([0, 9, 9]));
    put("latin1.txt", Buffer.from("caf\xe9 \xe8\n", "latin1"));
    put("open.txt", "no newline\nstill none");
    put("looks like a patch.txt", "diff --git a/y b/y\n@@ -2 +2 @@\nBinary files differ\n");
    put("staged empty.txt", "");
    run(join(work, "module"), "-c", "user.name=T", "-c", "user.email=t@e.c", "commit", "-q", "--allow-empty", "-m", "two");
    // Staged, so git finds the renames; then something not staged and a file it doesn't know.
    run(work, "add", "-A");
    put("changed.txt", body("line").replace("line 8\n", "again 8\n"));
    put("untracked ñ.txt", "nuevo\n");
  });

  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ["the last commit", false, "HEAD"],
    ["the last commit without whitespace", true, "HEAD"],
    ["nothing, as before the first commit", false, EMPTY_TREE],
    ["a commit that isn't there", false, "nonsense"],
  ])("gives the same against %s", async (_name, hideWhitespace, base) => {
    const work = join(dir, "work");
    const here = (await loadChanges(work, hideWhitespace, base)).files;
    expect(here).toEqual((await loadChanges(asRemote(work), hideWhitespace, base)).files);
    if (base === "nonsense") return expect(here.map((f) => f.path)).toEqual(["untracked ñ.txt"]);
    expect(here.filter((f) => f.missing)).toEqual([]);
    expect(here.map((f) => f.path)).toEqual(expect.arrayContaining(["module", "image.bin", "new name.txt", "src/other/moved.ts", "src/edited again.ts", "untracked ñ.txt", "con espacios/año nuevo.txt"]));
    expect(here.find((f) => f.path === "image.bin")?.binary).toBe(true);
    if (base === "HEAD") {
      expect(here.find((f) => f.path === "src/edited again.ts")).toMatchObject({ added: 1, removed: 1 });
      expect(here.find((f) => f.path === "module")?.hunks[0]?.rows).toHaveLength(2);
      expect(here.some((f) => f.path === "old name.txt")).toBe(false);
    }
  });

  it("gives the same in the middle of a merge with conflicts", async () => {
    const work = join(dir, "conflict");
    init(work);
    const commit = (text: string) => {
      writeFileSync(join(work, "a.txt"), text);
      run(work, "add", ".");
      run(work, "commit", "-q", "-m", "x");
    };
    commit("one\n");
    run(work, "checkout", "-q", "-b", "other");
    commit("two\n");
    run(work, "checkout", "-q", "main");
    commit("three\n");
    expect(() => run(work, "merge", "other")).toThrow();
    const here = (await loadChanges(work, false, "HEAD")).files;
    expect(here).toEqual((await loadChanges(asRemote(work), false, "HEAD")).files);
    expect(here.map((f) => f.path)).toEqual(["a.txt"]);
  });
});
